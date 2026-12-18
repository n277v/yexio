const {
  Client, GatewayIntentBits, Partials, ChannelType, PermissionFlagsBits,
  ActionRowBuilder, StringSelectMenuBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder,
  SlashCommandBuilder
} = require("discord.js");

function startDiscordBot(db, supabase) {
  const token = process.env.DISCORD_BOT_TOKEN;
  if (!token) {
    console.log("Discord bot : DISCORD_BOT_TOKEN absent, démarrage ignoré.");
    return;
  }

  const client = new Client({
    intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMembers, GatewayIntentBits.GuildMessages, GatewayIntentBits.GuildVoiceStates],
    partials: [Partials.GuildMember]
  });
  // Aucun salon par défaut : évite d’envoyer les accueils dans un salon de tickets.
  const welcomeChannelId = (process.env.WELCOME_CHANNEL_ID || "").trim();
  const panelChannelId = process.env.TICKET_PANEL_CHANNEL_ID || "1578486562771959841";
  const ticketCategoryId = process.env.TICKET_CATEGORY_ID;
  const staffRoleId = process.env.TICKET_STAFF_ROLE_ID;
  const verificationChannelId = process.env.VERIFICATION_CHANNEL_ID || "1578480098145738793";
  const verifiedRoleId = process.env.VERIFIED_ROLE_ID || "1578735079939768330";
  const levelChannelId = "1579090316126851217";
  const levelMilestones = [5, 20, 50, 100, 200, 300, 450, 700, 1000];
  const parisDayKey = (date = new Date()) => {
    const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Paris", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(date);
    return parts.find(part => part.type === "year").value + "-" + parts.find(part => part.type === "month").value + "-" + parts.find(part => part.type === "day").value;
  };
  const parisMonthKey = (date = new Date()) => parisDayKey(date).slice(0, 7);

  function formatVoiceTime(totalSeconds) {
    const seconds = Math.max(0, Number(totalSeconds) || 0);
    const hours = Math.floor(seconds / 3600);
    const minutes = Math.floor((seconds % 3600) / 60);
    return hours > 0 ? hours + "h " + minutes + "m" : minutes + "m";
  }
  const dailyCommandChannelId = "1579090081598406750";
  const levelRoles = {
    5: "1578697159178457088",
    20: "1578697444882124920",
    50: "1578697519414771762",
    100: "1578697590109896795",
    300: "1578697669503615026",
    700: "1578697758255226971",
    1000: "1578697834708869252"
  };

  if (!supabase) {
    console.error("Discord statistiques : Supabase non configuré, niveaux et activité vocale désactivés.");
  }
  // Message fixe : aucune ancienne variable Render ne peut réintroduire le lien du site.
  const welcomeText = [
    "👋 **Hi {user}, and welcome to YEXIO!**",
    "",
    "We're happy to have you here! 🧡",
    "",
    "📜 **Read the rules:** <#1576270486092914858>",
    "🔎 **Find an article:** <#1576995118702002217>",
    "💬 **W2C & discussions:** <#1576994430366515251>",
    "",
    "👥 **We're now a community of {count} members!**",
    "",
    "Enjoy your stay and have fun! 🚀"
  ].join("\n");

  client.once("ready", async () => {
    console.log("Discord bot connecté :", client.user.tag);

    // Salon vocal compteur : le bot le crée une seule fois puis actualise son nom.
    const memberCountMarker = "yexio-member-count";
    async function refreshMemberCountChannel(guild) {
      try {
        let countChannel = guild.channels.cache.find(channel =>
          channel.type === ChannelType.GuildVoice && channel.topic === memberCountMarker
        );
        if (!countChannel) {
          countChannel = await guild.channels.create({
            name: "👥・Members: " + guild.memberCount,
            type: ChannelType.GuildVoice,
            topic: memberCountMarker,
            permissionOverwrites: [{
              id: guild.roles.everyone.id,
              deny: [PermissionFlagsBits.Connect]
            }],
            reason: "Compteur automatique du nombre de membres YEXIO"
          });
          console.log("Discord membres : salon vocal compteur créé.");
        } else {
          const expectedName = "👥・Members: " + guild.memberCount;
          if (countChannel.name !== expectedName) await countChannel.setName(expectedName);
        }
      } catch (error) {
        console.error("Discord membres : actualisation du compteur impossible :", error.message);
      }
    }

    for (const guild of client.guilds.cache.values()) {
      await refreshMemberCountChannel(guild);
    }
    client.on("guildMemberAdd", member => refreshMemberCountChannel(member.guild));
    client.on("guildMemberRemove", member => refreshMemberCountChannel(member.guild));
    // Classements YEXIO : messages, niveaux et activité vocale.
    const rankingChannelId = "1579090567995072543";
    const rankingMarker = "YEXIO_RANKING_BOARD_V2";
    let rankingMessage = null;
    let rankingAwaitingUserMessage = false;
    const activeVoiceSessions = new Map();
    async function flushVoiceSession(key) {
      const session = activeVoiceSessions.get(key);
      if (!session || !supabase) return;
      const now = Date.now();
      const elapsed = Math.floor((now - session.lastAt) / 1000);
      if (elapsed <= 0) return;
      const { data: current, error: readError } = await supabase
        .from("discord_monthly_voice_times")
        .select("voice_seconds")
        .eq("guild_id", session.guildId)
        .eq("user_id", session.userId)
        .eq("month_key", session.monthKey)
        .maybeSingle();
      if (readError) throw readError;
      const { error } = await supabase.from("discord_monthly_voice_times").upsert({
        guild_id: session.guildId,
        user_id: session.userId,
        month_key: session.monthKey,
        voice_seconds: Number(current?.voice_seconds || 0) + elapsed
      }, { onConflict: "guild_id,user_id,month_key" });
      if (error) throw error;
      session.lastAt += elapsed * 1000;
      const { data: dailyCurrent, error: dailyReadError } = await supabase
        .from("discord_daily_activity")
        .select("message_count,voice_seconds")
        .eq("guild_id", session.guildId)
        .eq("user_id", session.userId)
        .eq("day_key", session.dayKey)
        .maybeSingle();
      if (dailyReadError) throw dailyReadError;
      const { error: dailySaveError } = await supabase.from("discord_daily_activity").upsert({
        guild_id: session.guildId,
        user_id: session.userId,
        day_key: session.dayKey,
        message_count: Number(dailyCurrent?.message_count || 0),
        voice_seconds: Number(dailyCurrent?.voice_seconds || 0) + elapsed
      }, { onConflict: "guild_id,user_id,day_key" });
      if (dailySaveError) throw dailySaveError;
      const currentMonth = parisMonthKey();
      if (currentMonth !== session.monthKey) session.monthKey = currentMonth;
      const currentDay = parisDayKey();
      if (currentDay !== session.dayKey) {
        session.dayKey = currentDay;
        session.lastAt = now;
      }
    }

    function startVoiceSession(guildId, userId) {
      activeVoiceSessions.set(guildId + ":" + userId, {
        guildId, userId, lastAt: Date.now(), monthKey: parisMonthKey(), dayKey: parisDayKey()
      });
    }

    let rankingRefreshInFlight = false;
    async function refreshRankingBoard() {
      if (!supabase || rankingAwaitingUserMessage || rankingRefreshInFlight) return;
      rankingRefreshInFlight = true;
      try {
        const channel = await client.channels.fetch(rankingChannelId);
        if (!channel || !channel.isTextBased() || !channel.guild) {
          console.error("Discord ranking : salon introuvable ou invalide.");
          return;
        }

        if (!rankingMessage) {
          const recent = await channel.messages.fetch({ limit: 50 });
          rankingMessage = recent.find(message =>
            message.author.id === client.user.id &&
            message.embeds.some(embed => embed.footer?.text === rankingMarker)
          ) || null;
        }

        const guildId = channel.guild.id;
        const monthKey = parisMonthKey();
        const [{ data: messageRows, error: messageError }, { data: voiceRows, error: voiceError }, { data: allMessageRows, error: allMessageError }] = await Promise.all([
          supabase.from("discord_monthly_message_counts").select("user_id,message_count").eq("guild_id", guildId).eq("month_key", monthKey).order("message_count", { ascending: false }).order("user_id", { ascending: true }).limit(10),
          supabase.from("discord_monthly_voice_times").select("user_id,voice_seconds").eq("guild_id", guildId).eq("month_key", monthKey).order("voice_seconds", { ascending: false }).order("user_id", { ascending: true }).limit(10),
          supabase.from("discord_message_counts").select("user_id,message_count").eq("guild_id", guildId).order("message_count", { ascending: false })
        ]);
        if (messageError || voiceError || allMessageError) throw messageError || voiceError || allMessageError;
        const levelRows = (allMessageRows || []).map(row => ({
          user_id: row.user_id,
          level: levelMilestones.filter(milestone => Number(row.message_count) >= milestone).length,
          messages: Number(row.message_count)
        })).sort((a, b) => b.level - a.level || b.messages - a.messages).slice(0, 10);

        const lines = rows => rows.length
          ? rows.map((row, index) => {
              const name = "<@" + row.user_id + ">";
              if (Object.prototype.hasOwnProperty.call(row, "voice_seconds")) {
                return "**" + (index + 1) + ".** " + name + " — " + formatVoiceTime(row.voice_seconds);
              }
              if (Object.prototype.hasOwnProperty.call(row, "level")) {
                return "**" + (index + 1) + ".** " + name + " — Level " + row.level + " (" + row.messages + " messages)";
              }
              return "**" + (index + 1) + ".** " + name + " — " + row.message_count + " messages";
            }).join("\n")
          : "No activity recorded yet.";

        const embeds = [
          new EmbedBuilder().setColor(0x3B82F6).setTitle("💬 Top 10 — Most messages this month").setDescription(lines(messageRows)).setFooter({ text: rankingMarker }),
          new EmbedBuilder().setColor(0x8B5CF6).setTitle("🏆 Top 10 — Highest levels (lifetime)").setDescription(lines(levelRows)).setFooter({ text: rankingMarker }),
          new EmbedBuilder().setColor(0x22C55E).setTitle("🎙️ Top 10 — Voice activity this month").setDescription(lines(voiceRows)).setFooter({ text: rankingMarker })
        ];

        if (rankingMessage) {
          await rankingMessage.edit({ content: "**YEXIO RANKING** • Updates every 10 seconds", embeds });
        } else {
          rankingMessage = await channel.send({
            content: "**YEXIO RANKING** • Updates every 10 seconds",
            embeds
          });
        }
      } catch (error) {
        console.error("Discord ranking : actualisation impossible :", error);
      } finally {
        rankingRefreshInFlight = false;
      }
    }

    client.on("voiceStateUpdate", async (oldState, newState) => {
      if (!supabase) return;
      const member = newState.member || oldState.member;
      if (!member || member.user.bot) return;
      const key = member.guild.id + ":" + member.id;

      if (oldState.channelId && oldState.channelId !== newState.channelId) {
        await flushVoiceSession(key).catch(error => console.error("Discord vocal : sauvegarde impossible :", error.message));
        activeVoiceSessions.delete(key);
      }
      if (newState.channelId && oldState.channelId !== newState.channelId) {
        startVoiceSession(member.guild.id, member.id);
      }
    });

    if (supabase) {
      // Enregistre les commandes slash du serveur et publie le guide des commandes.
      try {
        const commandChannel = await client.channels.fetch(dailyCommandChannelId);
        if (!commandChannel || !commandChannel.isTextBased() || !commandChannel.guild) {
          console.error("Discord commandes : salon introuvable.");
        } else {
          const guildId = commandChannel.guild.id;
          const commands = [
            new SlashCommandBuilder().setName("level").setDescription("View your level and progress to the next level."),
            new SlashCommandBuilder().setName("rank").setDescription("View your monthly message ranking and nearby members."),
            new SlashCommandBuilder().setName("coupon").setDescription("View all available agent coupons."),
            new SlashCommandBuilder().setName("stat").setDescription("View your activity chart.").addStringOption(option =>
              option.setName("period").setDescription("Choose the period").setRequired(true)
                .addChoices(
                  { name: "Today", value: "1" },
                  { name: "Last 7 days", value: "7" },
                  { name: "Last 30 days", value: "30" }
                ))
          ];
          for (const command of commands) {
            await client.application.commands.create(command, guildId);
          }

          const guideMarker = "YEXIO_COMMANDS_GUIDE";
          const guideEmbed = new EmbedBuilder()
            .setColor(0x3B82F6)
            .setTitle("YEXIO | Member commands")
            .setDescription([
              "**/level** — Check your level, total messages and progress to the next level.",
              "",
              "**/rank** — Check your monthly message rank, your messages and voice time, plus the members directly above and below you.",
              "",
              "**/stat** — View your activity chart with messages and voice activity. Choose today, the last 7 days or the last 30 days.",
              "",
              "Use these commands in this channel only. This guide refreshes every 15 messages."
            ].join("\n"))
            .setFooter({ text: guideMarker })
            .setTimestamp();
          const recentGuideMessages = await commandChannel.messages.fetch({ limit: 50 });
          let guideMessage = recentGuideMessages.find(message =>
            message.author.id === client.user.id &&
            message.embeds.some(embed => embed.footer?.text === guideMarker)
          ) || null;
          if (guideMessage) await guideMessage.edit({ embeds: [guideEmbed] });
          else guideMessage = await commandChannel.send({ embeds: [guideEmbed] });

          let messagesSinceGuideRefresh = 0;
          client.on("messageCreate", async message => {
            if (message.channelId !== dailyCommandChannelId || message.author.bot || message.webhookId) return;
            messagesSinceGuideRefresh += 1;
            if (messagesSinceGuideRefresh >= 15) {
              messagesSinceGuideRefresh = 0;
              const refreshedGuide = EmbedBuilder.from(guideEmbed)
                .setFooter({ text: guideMarker })
                .setTimestamp();
              try {
                await guideMessage.edit({ embeds: [refreshedGuide] });
                guideMessage = await commandChannel.messages.fetch(guideMessage.id);
              } catch (error) {
                console.error("Discord commandes : actualisation du guide impossible :", error.message);
              }
            }
          });
        }
      } catch (error) {
        console.error("Discord commandes : enregistrement impossible :", error);
      }


      // Automatic haul format reminder every 2 member posts.
      try {
        const haulChannelId = "1578687915444150292";
        const haulChannel = await client.channels.fetch(haulChannelId);
        if (haulChannel && haulChannel.isTextBased()) {
          const haulMarker = "YEXIO_HAUL_FORMAT_REMINDER";
          const recentHaulMessages = await haulChannel.messages.fetch({ limit: 100 });
          const lastReminder = recentHaulMessages.find(message =>
            message.author.id === client.user.id && message.embeds.some(embed => embed.footer?.text === haulMarker)
          );
          let haulMessagesSinceReminder = 0;
          if (lastReminder) {
            for (const msg of recentHaulMessages.values()) {
              if (msg.id === lastReminder.id) break;
              if (!msg.author.bot && !msg.webhookId) haulMessagesSinceReminder += 1;
            }
          }
          const haulEmbed = new EmbedBuilder()
            .setColor(0xF59E0B)
            .setTitle("📦 Share Your Haul")
            .setDescription([
              "Want to show your latest package? Include these details:",
              "",
              "• **Items** — Photos and links of the products",
              "• **Shipping** — Carrier and shipping line used",
              "• **Weight** — Total package weight in kg",
              "• **Cost** — Total shipping price",
              "• **Delivery Time** — Number of days until arrival",
              "• **Review** — Your opinion about product quality, packaging and delivery",
              "",
              "Help other members by sharing your experience! ❤️"
            ].join("\n"))
            .setFooter({ text: haulMarker });
          client.on("messageCreate", async message => {
            if (message.channelId !== haulChannelId || message.author.bot || message.webhookId) return;
            haulMessagesSinceReminder += 1;
            if (haulMessagesSinceReminder >= 2) {
              haulMessagesSinceReminder = 0;
              try {
                await haulChannel.send({ embeds: [haulEmbed] });
              } catch (error) {
                console.error("Discord hauls : impossible d'envoyer le rappel :", error.message);
              }
            }
          });
          console.log("Discord hauls : rappel automatique activé (toutes les 2 publications).");
        } else {
          console.error("Discord hauls : salon introuvable ou invalide.");
        }
      } catch (error) {
        console.error("Discord hauls : initialisation impossible :", error.message);
      }

      // Publish or update the server rules without creating duplicates.
      try {
        const rulesChannelId = "1576270486092914858";
        const rulesChannel = await client.channels.fetch(rulesChannelId);
        if (rulesChannel && rulesChannel.isTextBased()) {
          const rulesMarker = "YEXIO_SERVER_RULES";
          const rulesEmbed = new EmbedBuilder()
            .setColor(0xA855F7)
            .setTitle("📜 YEXIO SERVER RULES")
            .setDescription([
              "👋 **Welcome to YEXIO!** Please read and follow our rules.",
              "",
              "**1. 🤝・Respect Everyone**",
              "Treat all members with respect. No insults, harassment or discrimination.",
              "",
              "**2. 🚫・No Spam**",
              "No spam, flooding, excessive mentions or repeated messages.",
              "",
              "**3. 📢・No Advertising**",
              "No unauthorized advertising or self-promotion.",
              "",
              "**4. 📌・Use the Right Channels**",
              "Please use each channel for its intended purpose.",
              "",
              "**5. 🔞・No Inappropriate Content**",
              "No NSFW, shocking or illegal content.",
              "",
              "**6. ⚠️・No Scamming**",
              "Scams, fake links and phishing attempts are strictly forbidden.",
              "",
              "**7. 🛡️・Respect the Staff**",
              "Follow staff instructions. If you have an issue, open a ticket.",
              "",
              "**8. 💬・Be Honest**",
              "Do not spread false information about sellers, products or orders.",
              "",
              "**9. 🔒・Protect Your Privacy**",
              "Never share personal information, yours or someone else's.",
              "",
              "**10. 💜・Have Fun!**",
              "Enjoy YEXIO and respect the community!",
              "",
              "━━━━━━━━━━━━━━━━━━",
              "",
              "✅ **By staying in this server, you agree to follow these rules.**"
            ].join("\n"))
            .setFooter({ text: rulesMarker });
          const recentRulesMessages = await rulesChannel.messages.fetch({ limit: 50 });
          const existingRules = recentRulesMessages.find(message =>
            message.author.id === client.user.id && message.embeds.some(embed => embed.footer?.text === rulesMarker)
          );
          if (existingRules) await existingRules.edit({ embeds: [rulesEmbed] });
          else await rulesChannel.send({ embeds: [rulesEmbed] });
          console.log("Discord règles : message publié ou actualisé.");
        } else {
          console.error("Discord règles : salon introuvable ou invalide.");
        }
      } catch (error) {
        console.error("Discord règles : publication impossible :", error.message);
      }

      // Supprime l'ancien panneau une seule fois pour laisser l'utilisateur publier son message.
      try {
        const rankingChannel = await client.channels.fetch(rankingChannelId);
        if (rankingChannel && rankingChannel.isTextBased()) {
          const recentRankingMessages = await rankingChannel.messages.fetch({ limit: 50 });
          const oldRankingPanel = recentRankingMessages.find(message =>
            message.author.id === client.user.id &&
            message.embeds.some(embed => embed.footer?.text === "YEXIO_RANKING_BOARD")
          );
          if (oldRankingPanel) {
            await oldRankingPanel.delete();
            rankingAwaitingUserMessage = true;
            console.log("Discord ranking : ancien panneau supprimé, en attente du message utilisateur.");
          }
        }
      } catch (error) {
        console.error("Discord ranking : impossible de supprimer l'ancien panneau :", error.message);
      }

      // Reprend les sessions vocales déjà actives après le démarrage du bot.
      for (const guild of client.guilds.cache.values()) {
        for (const state of guild.voiceStates.cache.values()) {
          if (state.channelId && state.member && !state.member.user.bot) {
            startVoiceSession(guild.id, state.id);
          }
        }
      }
      if (!rankingAwaitingUserMessage) refreshRankingBoard();
      client.on("messageCreate", message => {
        if (rankingAwaitingUserMessage && message.channelId === rankingChannelId && !message.author.bot) {
          rankingAwaitingUserMessage = false;
          refreshRankingBoard();
        }
      });
      setInterval(() => {
        for (const key of activeVoiceSessions.keys()) {
          flushVoiceSession(key).catch(error => console.error("Discord vocal : sauvegarde impossible :", error.message));
        }
        refreshRankingBoard();
      }, 10000);
    }

    if (verificationChannelId && verifiedRoleId) {
      try {
        const verificationChannel = await client.channels.fetch(verificationChannelId);
        if (!verificationChannel || !verificationChannel.isTextBased() || !verificationChannel.guild) {
          console.error("Discord vérification : salon introuvable ou invalide.");
        } else {
          const recentVerificationMessages = await verificationChannel.messages.fetch({ limit: 30 });
          const verificationPanelExists = recentVerificationMessages.some(message =>
            message.author.id === client.user.id &&
            message.embeds.some(embed => embed.footer?.text === "YEXIO_VERIFICATION_PANEL")
          );
          if (!verificationPanelExists) {
            const verifyButton = new ButtonBuilder()
              .setCustomId("yexio_verify_member")
              .setLabel("YES")
              .setEmoji("✅")
              .setStyle(ButtonStyle.Success);
            const verificationEmbed = new EmbedBuilder()
              .setColor(0x22C55E)
              .setTitle("Vérification")
              .setDescription("Bienvenue ! Clique sur le bouton **YES** ci-dessous pour confirmer et accéder au serveur.")
              .setFooter({ text: "YEXIO_VERIFICATION_PANEL" });
            await verificationChannel.send({
              embeds: [verificationEmbed],
              components: [new ActionRowBuilder().addComponents(verifyButton)]
            });
            console.log("Discord vérification : panneau publié.");
          }
        }
      } catch (error) {
        console.error("Discord vérification : impossible de publier le panneau :", error.message);
      }
    } else {
      console.log("Discord vérification : configure VERIFICATION_CHANNEL_ID et VERIFIED_ROLE_ID dans Render.");
    }

    if (!panelChannelId) return;
    try {
      const channel = await client.channels.fetch(panelChannelId);
      if (!channel || !channel.isTextBased() || !channel.guild) {
        console.error("Discord tickets : salon du menu introuvable ou invalide.");
        return;
      }
      const recent = await channel.messages.fetch({ limit: 30 });
      const existingPanel = recent.find(message =>
        message.author.id === client.user.id &&
        message.embeds.some(embed => embed.footer?.text === "YEXIO_TICKET_PANEL")
      );

      const menu = new StringSelectMenuBuilder()
        .setCustomId("yexio_ticket_open")
        .setPlaceholder("Choose a category")
        .addOptions(
          { label: "General Support", description: "Questions and general help", value: "support", emoji: "🎧" },
          { label: "Partnership", description: "Business and collaboration proposals", value: "collaboration", emoji: "🤝" },
          { label: "Shipping Issue", description: "Delivery or parcel problems", value: "shipping", emoji: "🚚" },
          { label: "Website Bug", description: "Report a website bug", value: "website_bug", emoji: "🐛" },
          { label: "Report a User", description: "Report a server member", value: "report", emoji: "🚨" },
          { label: "Giveaway", description: "Questions about giveaways and contests", value: "giveaway", emoji: "🎁" },
          { label: "Other", description: "Any other request", value: "other", emoji: "❓" }
        );
      const embed = new EmbedBuilder()
        .setColor(0x3B82F6)
        .setTitle("🎫 YEXIO | Ticket Support")
        .setDescription(
          "**Need help? Open a ticket!**\\n\\n" +
          "Select the category that best matches your request. A private channel will be created for you.\\n\\n" +
          "🧡 Our team will get back to you as soon as possible."
        )
        .setFooter({ text: "YEXIO_TICKET_PANEL" });
      const panelPayload = {
        embeds: [embed],
        components: [new ActionRowBuilder().addComponents(menu)]
      };
      if (existingPanel) {
        await existingPanel.edit(panelPayload);
        console.log("Discord tickets : panneau mis à jour.");
      } else {
        await channel.send(panelPayload);
      }
    } catch (error) {
      console.error("Discord tickets : impossible de publier le menu :", error.message);
    }
  });


  // Sérialise les messages d'un même membre pour éviter les compteurs perdus
  // lorsque plusieurs messages arrivent presque simultanément.
  const messageCountQueues = new Map();
  client.on("messageCreate", async message => {
    if (!supabase || !message.guild || message.author.bot || message.webhookId) return;

    const queueKey = message.guild.id + ":" + message.author.id;
    const previousTask = messageCountQueues.get(queueKey) || Promise.resolve();
    const currentTask = previousTask.catch(() => {}).then(async () => {
    try {
      const { data: current, error: readError } = await supabase
        .from("discord_message_counts")
        .select("message_count")
        .eq("guild_id", message.guild.id)
        .eq("user_id", message.author.id)
        .maybeSingle();
      if (readError) throw readError;
      const count = Number(current?.message_count || 0) + 1;
      const { error: saveError } = await supabase.from("discord_message_counts").upsert({
        guild_id: message.guild.id,
        user_id: message.author.id,
        message_count: count
      }, { onConflict: "guild_id,user_id" });
      if (saveError) throw saveError;

      const dayKey = parisDayKey();
      try {
        const { data: dailyCurrent, error: dailyReadError } = await supabase
          .from("discord_daily_activity")
          .select("message_count,voice_seconds")
          .eq("guild_id", message.guild.id)
          .eq("user_id", message.author.id)
          .eq("day_key", dayKey)
          .maybeSingle();
        if (dailyReadError) throw dailyReadError;
        const { error: dailySaveError } = await supabase.from("discord_daily_activity").upsert({
          guild_id: message.guild.id,
          user_id: message.author.id,
          day_key: dayKey,
          message_count: Number(dailyCurrent?.message_count || 0) + 1,
          voice_seconds: Number(dailyCurrent?.voice_seconds || 0)
        }, { onConflict: "guild_id,user_id,day_key" });
        if (dailySaveError) throw dailySaveError;
      } catch (dailyError) {
        console.error("Discord stats quotidiennes : sauvegarde impossible :", dailyError.message);
      }

      const monthKey = parisMonthKey();
      const { data: monthlyCurrent, error: monthlyReadError } = await supabase
        .from("discord_monthly_message_counts")
        .select("message_count")
        .eq("guild_id", message.guild.id)
        .eq("user_id", message.author.id)
        .eq("month_key", monthKey)
        .maybeSingle();
      if (monthlyReadError) throw monthlyReadError;
      const { error: monthlySaveError } = await supabase.from("discord_monthly_message_counts").upsert({
        guild_id: message.guild.id,
        user_id: message.author.id,
        month_key: monthKey,
        message_count: Number(monthlyCurrent?.message_count || 0) + 1
      }, { onConflict: "guild_id,user_id,month_key" });
      if (monthlySaveError) throw monthlySaveError;
      if (!levelMilestones.includes(count)) return;

      const level = levelMilestones.indexOf(count) + 1;
      const roleId = levelRoles[count];

      // L'annonce de niveau doit fonctionner même si le bot ne peut pas attribuer le rôle.
      if (roleId) {
        try {
          const member = await message.guild.members.fetch(message.author.id);
          if (!member.roles.cache.has(roleId)) {
            await member.roles.add(roleId, "YEXIO level milestone: " + count + " messages");
          }
        } catch (roleError) {
          console.error("Discord niveaux : impossible d'attribuer le rôle " + roleId + " :", roleError.message);
        }
      }

      try {
        const levelChannel = await client.channels.fetch(levelChannelId);
        if (levelChannel && levelChannel.isTextBased()) {
          await levelChannel.send({
            content: "<@" + message.author.id + "> Well done, you've reached level " + level + "!",
            allowedMentions: { users: [message.author.id] }
          });
        } else {
          console.error("Discord niveaux : salon level introuvable ou invalide.");
        }
      } catch (announcementError) {
        console.error("Discord niveaux : impossible d'envoyer l'annonce dans #level :", announcementError.message);
      }
      console.log("Discord niveaux : " + message.author.tag + " atteint le niveau " + level + " (" + count + " messages).");
    } catch (error) {
      console.error("Discord niveaux : erreur de comptage ou attribution :", error);
    }
    });
    messageCountQueues.set(queueKey, currentTask);
    try {
      await currentTask;
    } finally {
      if (messageCountQueues.get(queueKey) === currentTask) {
        messageCountQueues.delete(queueKey);
      }
    }
  });

  // Listener installé dès le démarrage : chaque arrivée est traitée indépendamment du bloc ready.
  client.on("guildMemberAdd", async member => {
    if (!welcomeChannelId) {
      console.error("Discord accueil : WELCOME_CHANNEL_ID est vide. Configure l'ID du salon de bienvenue dans Render > Environment.");
      return;
    }

    const message = welcomeText
      .replaceAll("{user}", "<@" + member.id + ">")
      .replaceAll("{server}", member.guild.name)
      .replaceAll("{count}", String(member.guild.memberCount));

    // Une courte nouvelle tentative absorbe les erreurs réseau/API temporaires de Discord.
    for (let attempt = 1; attempt <= 3; attempt += 1) {
      try {
        const channel = await member.guild.channels.fetch(welcomeChannelId, { force: true });
        if (!channel || channel.guildId !== member.guild.id || !channel.isTextBased() || typeof channel.send !== "function") {
          console.error("Discord accueil : salon de bienvenue introuvable ou invalide. Vérifie WELCOME_CHANNEL_ID.");
          return;
        }
        await channel.send({
          content: message,
          allowedMentions: { users: [member.id] }
        });
        console.log("Discord accueil : message envoyé pour " + member.user.tag + " dans #" + channel.name + ".");
        return;
      } catch (error) {
        console.error("Discord accueil : tentative " + attempt + "/3 échouée :", error.message);
        if (attempt < 3) await new Promise(resolve => setTimeout(resolve, attempt * 1500));
      }
    }
    console.error("Discord accueil : échec après 3 tentatives pour " + member.user.tag + ".");
  });

  client.on("interactionCreate", async interaction => {
    if (interaction.isChatInputCommand()) {
      if (interaction.commandName === "coupon") {
        await interaction.deferReply();
        try {
          const response = await fetch("https://yexio.onrender.com/api/agents");
          if (!response.ok) throw new Error("YEXIO agents API returned " + response.status);
          const agents = await response.json();
          const eligible = (Array.isArray(agents) ? agents : []).filter(agent =>
            agent && (agent.coupon_url || agent.coupon_code)
          );
          if (!eligible.length) {
            return interaction.editReply("No agent coupons are available on the YEXIO website right now.");
          }
          const lines = eligible.map(agent => {
            const name = String(agent.name || "Agent").slice(0, 80);
            const code = agent.coupon_code ? "\n🎟️ Code: `" + String(agent.coupon_code).slice(0, 80) + "`" : "";
            const couponUrl = String(agent.coupon_url || "").trim();
            const isHttpUrl = couponUrl.startsWith("https://") || couponUrl.startsWith("http://");
            const link = isHttpUrl
              ? "\n🔗 [Open registration / coupon link](" + couponUrl.replace(/[()\s]/g, "") + ")"
              : "";
            return "**" + name + "**" + code + link;
          });
          const pages = [];
          let page = "";
          for (const line of lines) {
            if ((page + "\n\n" + line).length > 3800) {
              pages.push(page);
              page = line;
            } else {
              page = page ? page + "\n\n" + line : line;
            }
          }
          if (page) pages.push(page);
          const embeds = pages.slice(0, 10).map((description, index) =>
            new EmbedBuilder()
              .setColor(0xF59E0B)
              .setTitle(index === 0 ? "🎟️ YEXIO | Agent coupons" : "🎟️ YEXIO | Agent coupons (continued)")
              .setDescription(description)
              .setFooter({ text: "Live data from the YEXIO website" })
          );
          return interaction.editReply({ embeds });
        } catch (error) {
          console.error("Discord coupons : impossible de charger les coupons YEXIO :", error);
          return interaction.editReply("Impossible to load the coupons from the YEXIO website right now. Please try again later.");
        }
      }
      if (interaction.channelId !== dailyCommandChannelId) {
        return interaction.reply({ content: "Please use commands in <#" + dailyCommandChannelId + ">.", ephemeral: true });
      }
      if (!supabase) {
        return interaction.reply({ content: "Statistics are temporarily unavailable. Please contact the staff.", ephemeral: true });
      }
      await interaction.deferReply({ ephemeral: false });
      const guildId = interaction.guildId;
      const userId = interaction.user.id;
      try {
        if (interaction.commandName === "level") {
          const { data, error } = await supabase.from("discord_message_counts")
            .select("message_count").eq("guild_id", guildId).eq("user_id", userId).maybeSingle();
          if (error) throw error;
          const messages = Number(data?.message_count || 0);
          const level = levelMilestones.filter(value => messages >= value).length;
          const nextMilestone = levelMilestones.find(value => messages < value);
          const previousMilestone = level === 0 ? 0 : levelMilestones[level - 1];
          const remaining = nextMilestone ? nextMilestone - messages : 0;
          const progress = nextMilestone ? Math.max(0, Math.min(10, Math.floor(((messages - previousMilestone) / (nextMilestone - previousMilestone)) * 10))) : 10;
          const bar = "🟦".repeat(progress) + "⬛".repeat(10 - progress);
          const description = nextMilestone
            ? "**" + remaining + " messages** left until level " + (level + 1) + ".\n" + bar + "\n" + messages + " / " + nextMilestone + " messages"
            : "🏆 You have reached the maximum level!";
          const embed = new EmbedBuilder().setColor(0x8B5CF6)
            .setTitle(interaction.user.username + " — Level " + level)
            .setDescription(description)
            .addFields({ name: "Total messages", value: String(messages), inline: true }, { name: "Current level", value: String(level), inline: true });
          return interaction.editReply({ embeds: [embed] });
        }

        if (interaction.commandName === "rank") {
          const monthKey = parisMonthKey();
          const [{ data: messageRows, error: messageError }, { data: voiceRows, error: voiceError }] = await Promise.all([
            supabase.from("discord_monthly_message_counts").select("user_id,message_count")
              .eq("guild_id", guildId).eq("month_key", monthKey).order("message_count", { ascending: false }).order("user_id", { ascending: true }).limit(1000),
            supabase.from("discord_monthly_voice_times").select("user_id,voice_seconds")
              .eq("guild_id", guildId).eq("month_key", monthKey).limit(1000)
          ]);
          if (messageError) throw messageError;
          if (voiceError) console.error("Discord rank : temps vocal indisponible :", voiceError.message);
          const voiceMap = new Map((voiceRows || []).map(row => [row.user_id, Number(row.voice_seconds || 0)]));
          const ranking = messageRows || [];
          const position = ranking.findIndex(row => row.user_id === userId);
          if (position < 0) return interaction.editReply("You are not ranked yet this month. Send a message to get started!");
          const current = ranking[position];
          const personLine = (row, rank) => "**#" + (rank + 1) + " — <@" + row.user_id + ">**\n💬 " + Number(row.message_count) + " messages • 🎙️ " + formatVoiceTime(voiceMap.get(row.user_id) || 0);
          const embed = new EmbedBuilder().setColor(0x3B82F6)
            .setTitle("📊 Your monthly rank: #" + (position + 1))
            .setDescription(personLine(current, position))
            .addFields(
              { name: "⬆️ Person above you", value: position > 0 ? personLine(ranking[position - 1], position - 1) : "You are at the top!", inline: false },
              { name: "⬇️ Person below you", value: position < ranking.length - 1 ? personLine(ranking[position + 1], position + 1) : "No one is below you yet.", inline: false }
            );
          return interaction.editReply({ embeds: [embed] });
        }

        if (interaction.commandName === "stat") {
          const days = Number(interaction.options.getString("period"));
          // Utilise midi UTC comme repère pour éviter les décalages de date liés au fuseau Europe/Paris.
          const endKey = parisDayKey();
          const endDate = new Date(endKey + "T12:00:00.000Z");
          const startDate = new Date(endDate);
          startDate.setUTCDate(startDate.getUTCDate() - (days - 1));
          const startKey = parisDayKey(startDate);
          const { data: rows, error } = await supabase.from("discord_daily_activity")
            .select("day_key,message_count,voice_seconds")
            .eq("guild_id", guildId).eq("user_id", userId)
            .gte("day_key", startKey).lte("day_key", endKey).order("day_key", { ascending: true });
          if (error) throw error;
          const byDay = new Map((rows || []).map(row => [row.day_key, row]));
          const data = [];
          for (let offset = 0; offset < days; offset += 1) {
            const date = new Date(startDate);
            date.setUTCDate(startDate.getUTCDate() + offset);
            const key = parisDayKey(date);
            const row = byDay.get(key) || {};
            data.push({ key, messages: Number(row.message_count || 0), minutes: Math.floor(Number(row.voice_seconds || 0) / 60) });
          }
          const maxMessages = Math.max(1, ...data.map(row => row.messages));
          const maxMinutes = Math.max(1, ...data.map(row => row.minutes));
          const makeBar = (value, max) => {
            const filled = Math.max(0, Math.min(10, Math.round(value / max * 10)));
            return (filled ? "🟦".repeat(filled) : "▫️") + (filled ? "⬛".repeat(10 - filled) : "");
          };
          const graph = data.map(row => {
            const day = row.key.slice(8, 10) + "/" + row.key.slice(5, 7);
            return "**" + day + "**  💬 " + makeBar(row.messages, maxMessages) + "  **" + row.messages + "**\n      🎙️ " + makeBar(row.minutes, maxMinutes).replaceAll("🟦", "🟩") + "  **" + row.minutes + " min**";
          }).join("\n");
          const totalMessages = data.reduce((sum, row) => sum + row.messages, 0);
          const totalMinutes = data.reduce((sum, row) => sum + row.minutes, 0);
          const activeDays = data.filter(row => row.messages > 0 || row.minutes > 0).length;
          const embed = new EmbedBuilder().setColor(0x3B82F6)
            .setTitle("📊 YEXIO • Activity report")
            .setDescription("**Period:** " + (days === 1 ? "Today" : "Last " + days + " days") + "\n🟦 **Messages**  •  🟩 **Voice minutes**\n\n" + (graph || "No activity recorded yet."))
            .addFields(
              { name: "💬 Total messages", value: String(totalMessages), inline: true },
              { name: "🎙️ Voice time", value: formatVoiceTime(totalMinutes * 60), inline: true },
              { name: "📅 Active days", value: activeDays + " / " + days, inline: true }
            )
            .setFooter({ text: "YEXIO activity • Daily statistics are collected from deployment onward" });
          return interaction.editReply({ embeds: [embed] });
        }
      } catch (error) {
        console.error("Discord commandes [" + interaction.commandName + "] :", {
          message: error?.message,
          code: error?.code,
          details: error?.details,
          hint: error?.hint
        });
        const detail = [error?.message, error?.code].filter(Boolean).join(" • ").slice(0, 900);
        return interaction.editReply({
          content: "⚠️ Statistics error (" + interaction.commandName + "). " +
            (detail || "Unknown database error") +
            "\\nPlease send this message to the server staff."
        });
      }
    }

    if (interaction.isButton() && interaction.customId === "yexio_verify_member") {
      if (!verifiedRoleId) {
        return interaction.reply({ content: "La vérification n'est pas encore configurée. Contacte le staff.", ephemeral: true });
      }
      try {
        const member = await interaction.guild.members.fetch(interaction.user.id);
        if (member.roles.cache.has(verifiedRoleId)) {
          return interaction.reply({ content: "Tu es déjà vérifié ! ✅", ephemeral: true });
        }
        await member.roles.add(verifiedRoleId, "Vérification via le bouton YES");
        await interaction.reply({ content: "Vérification réussie ! Tu as maintenant accès au serveur. ✅", ephemeral: true });
      } catch (error) {
        console.error("Discord vérification : attribution du rôle impossible :", error);
        const message = "Impossible de te donner le rôle. Vérifie que le rôle du bot est placé au-dessus de Verified et qu'il possède la permission Gérer les rôles.";
        if (interaction.replied || interaction.deferred) {
          await interaction.followUp({ content: message, ephemeral: true }).catch(() => {});
        } else {
          await interaction.reply({ content: message, ephemeral: true }).catch(() => {});
        }
      }
      return;
    }

    if (interaction.isStringSelectMenu() && interaction.customId === "yexio_ticket_open") {
      await interaction.deferReply({ ephemeral: true });
      const guild = interaction.guild;
      if (!guild) return interaction.editReply("Cette commande fonctionne uniquement sur le serveur.");

      const existing = guild.channels.cache.find(channel =>
        channel.type === ChannelType.GuildText &&
        channel.topic === "yexio-ticket:" + interaction.user.id
      );
      if (existing) return interaction.editReply("Tu as déjà un ticket ouvert : " + existing.toString());

      const labels = { support: "support", collaboration: "partnership", shipping: "shipping", website_bug: "website-bug", report: "report", giveaway: "giveaway", other: "other" };
      const selected = interaction.values[0];
      const safeUsername = interaction.user.username.toLowerCase().replace(/[^a-z0-9-]/g, "").slice(0, 12);
      const channelName = "ticket-" + (labels[selected] || "demande") + "-" + (safeUsername || "membre");

      try {
        const permissionOverwrites = [
          { id: guild.roles.everyone.id, deny: [PermissionFlagsBits.ViewChannel] },
          { id: interaction.user.id, allow: [
            PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages,
            PermissionFlagsBits.ReadMessageHistory, PermissionFlagsBits.AttachFiles
          ] },
          { id: client.user.id, allow: [
            PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages,
            PermissionFlagsBits.ReadMessageHistory, PermissionFlagsBits.ManageChannels
          ] }
        ];
        if (staffRoleId) permissionOverwrites.push({
          id: staffRoleId,
          allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory]
        });

        const ticket = await guild.channels.create({
          name: channelName,
          type: ChannelType.GuildText,
          topic: "yexio-ticket:" + interaction.user.id,
          parent: ticketCategoryId || undefined,
          permissionOverwrites,
          reason: "Ouverture d'un ticket par " + interaction.user.tag
        });
        const closeButton = new ButtonBuilder()
          .setCustomId("yexio_ticket_close")
          .setLabel("Fermer le ticket")
          .setEmoji("🔒")
          .setStyle(ButtonStyle.Danger);
        await ticket.send({
          content: (staffRoleId ? "<@&" + staffRoleId + "> " : "") +
            "Bonjour <@" + interaction.user.id + "> ! Décris ta demande ici, le staff va te répondre.",
          allowedMentions: {
            users: [interaction.user.id],
            roles: staffRoleId ? [staffRoleId] : []
          },
          components: [new ActionRowBuilder().addComponents(closeButton)]
        });
        await interaction.editReply("Ton ticket a été créé : " + ticket.toString());
      } catch (error) {
        console.error("Discord tickets : création impossible :", error);
        await interaction.editReply("Impossible de créer le ticket. Vérifie les permissions du bot et les identifiants des salons/rôles.");
      }
      return;
    }

    if (interaction.isButton() && interaction.customId === "yexio_ticket_close") {
      const channel = interaction.channel;
      if (!channel || !channel.topic || !channel.topic.startsWith("yexio-ticket:")) {
        return interaction.reply({ content: "Ce salon n'est pas un ticket.", ephemeral: true });
      }
      const openerId = channel.topic.slice("yexio-ticket:".length);
      const isOpener = interaction.user.id === openerId;
      const isStaff = staffRoleId && interaction.member && interaction.member.roles &&
        interaction.member.roles.cache && interaction.member.roles.cache.has(staffRoleId);
      if (!isOpener && !isStaff && !interaction.memberPermissions.has(PermissionFlagsBits.ManageChannels)) {
        return interaction.reply({ content: "Seul l'auteur du ticket ou le staff peut le fermer.", ephemeral: true });
      }
      await interaction.reply("🔒 Ticket fermé. Suppression du salon dans quelques secondes.");
      setTimeout(() => channel.delete("Ticket fermé").catch(() => {}), 4000);
    }
  });

  client.login(token).catch(error => {
    console.error("Discord bot : connexion impossible :", error.message);
  });
}

module.exports = { startDiscordBot };
