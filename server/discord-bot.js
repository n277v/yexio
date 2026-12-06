const {
  Client, GatewayIntentBits, Partials, ChannelType, PermissionFlagsBits,
  ActionRowBuilder, StringSelectMenuBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder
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
  const welcomeChannelId = process.env.WELCOME_CHANNEL_ID || "1578479364474150953";
  const panelChannelId = process.env.TICKET_PANEL_CHANNEL_ID || "1578486562771959841";
  const ticketCategoryId = process.env.TICKET_CATEGORY_ID;
  const staffRoleId = process.env.TICKET_STAFF_ROLE_ID;
  const verificationChannelId = process.env.VERIFICATION_CHANNEL_ID || "1578480098145738793";
  const verifiedRoleId = process.env.VERIFIED_ROLE_ID || "1578735079939768330";
  const levelChannelId = "1579090316126851217";
  const levelMilestones = [5, 20, 50, 100, 200, 300, 450, 700, 1000];
  const parisMonthKey = (date = new Date()) => {
    const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Paris", year: "numeric", month: "2-digit" }).formatToParts(date);
    return parts.find(part => part.type === "year").value + "-" + parts.find(part => part.type === "month").value;
  };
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
  const welcomeText = [
    "👋 **Hi {user}, and welcome to YEXIO!**",
    "",
    "We're happy to have you here! 🧡",
    "",
    "📜 **Read the rules:** <#1576270486092914858>",
    "🔎 **Find an article:** <#1576995118702002217>",
    "💬 **W2C & discussions:** <#1576994430366515251>",
    "🌐 **Visit our website:** https://yexio.onrender.com/",
    "",
    "👥 **We're now a community of {count} members!**",
    "",
    "Enjoy your stay and have fun! 🚀"
  ].join("\n");

  client.once("ready", async () => {
    console.log("Discord bot connecté :", client.user.tag);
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
      const currentMonth = parisMonthKey();
      if (currentMonth !== session.monthKey) {
        session.monthKey = currentMonth;
        session.lastAt = now;
      }
    }

    function startVoiceSession(guildId, userId) {
      activeVoiceSessions.set(guildId + ":" + userId, {
        guildId, userId, lastAt: Date.now(), monthKey: parisMonthKey()
      });
    }

    function formatVoiceTime(totalSeconds) {
      const seconds = Math.max(0, Number(totalSeconds) || 0);
      const hours = Math.floor(seconds / 3600);
      const minutes = Math.floor((seconds % 3600) / 60);
      return hours > 0 ? hours + "h " + minutes + "m" : minutes + "m";
    }

    async function refreshRankingBoard() {
      if (!supabase || rankingAwaitingUserMessage) return;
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


  client.on("messageCreate", async message => {
    if (!supabase || !message.guild || message.author.bot || message.webhookId) return;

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

  client.on("guildMemberAdd", async member => {
    if (!welcomeChannelId) return;
    try {
      const channel = await member.guild.channels.fetch(welcomeChannelId);
      if (!channel || !channel.isTextBased()) return;
      const message = welcomeText
        .replaceAll("{user}", "<@" + member.id + ">")
        .replaceAll("{server}", member.guild.name)
        .replaceAll("{count}", String(member.guild.memberCount));
      await channel.send({ content: message });
    } catch (error) {
      console.error("Discord accueil : impossible d'envoyer le message :", error.message);
    }
  });

  client.on("interactionCreate", async interaction => {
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
