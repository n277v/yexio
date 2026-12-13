
const Yexio = (() => {
  const CATS = ["Pull","Chaussure","T-shirt","Short","Pantalon","Ensemble","Casquette","Montre","Électronique","Doudoune","Veste","Accessoire","Autre"];

  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({
    "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;"
  }[c]));

  let agentsCache = [];

  async function api(url, opts = {}) {
    const r = await fetch(url, {
      ...opts,
      credentials: "same-origin",
      headers: {
        ...(opts.body instanceof FormData ? {} : {"Content-Type":"application/json"}),
        ...(opts.headers || {})
      }
    });

    const d = await r.json().catch(() => ({error:"Réponse serveur invalide."}));
    if (!r.ok) {
      const error = new Error(d.error || "Erreur serveur.");
      error.status = r.status;
      error.data = d;
      throw error;
    }
    return d;
  }

  function normalizeOutfits(data) {
    if (Array.isArray(data)) return data;
    if (Array.isArray(data?.outfits)) return data.outfits;
    return [];
  }

  async function getAgents() {
    agentsCache = await api("/api/agents");
    return agentsCache;
  }

  function selectedAgent() {
    const saved = localStorage.getItem("yexio_agent");
    return agentsCache.find(a =>
      String(a.id) === saved || a.name === saved
    ) || null;
  }

  function productLink(p) {
    const agent = selectedAgent() || agentsCache.find(a => a.name === p.agent);

    if (!p.product_url) return "";
    // ChinaGrails source links redirect to the original Weidian listing.
    // Its internal item ID must not be used as a Weidian product ID.
    if (/chinagrails\.com\/go\/source\?item=/i.test(p.product_url)) return p.product_url;
    if (!agent?.url_template) return p.product_url;

    const match = p.product_url.match(
      /(?:item\.html\?id=|\/item\/|\/product\/|weidian\.com\/item\.html\?itemID=)(\d+)/i
    ) || p.product_url.match(/(\d{6,})/);

    if (!match) return p.product_url;

    return agent.url_template.replace("{id}", match[1]);
  }

  let favoriteIdsCache = [];
  async function loadFavoriteIds() {
    try { favoriteIdsCache = await api("/api/favorites"); }
    catch { favoriteIdsCache = []; }
    return favoriteIdsCache;
  }

  function card(p) {
    const isFavorite = favoriteIdsCache.includes(Number(p.id));
    return `
      <article class="card product-card">
        <a class="product-card-link" href="produit.html?id=${encodeURIComponent(p.id)}">
          ${p.image
            ? `<img src="${esc(p.image)}" alt="${esc(p.title)}">`
            : '<div class="card-art"><span>Y</span></div>'}
          <div class="card-body">
            <div class="card-meta">${esc(p.category)}</div>
            <h3>${esc(p.title)}</h3>
            ${p.description ? `<p>${esc(p.description)}</p>` : ""}
            <div class="card-bottom">
              <small>${esc(p.seller || p.agent || "YEXIO")}</small>
              <b>${esc(p.price || "Voir la fiche")}</b>
            </div>
          </div>
        </a>
        <button type="button" class="favorite-toggle" data-favorite-id="${Number(p.id)}"
          aria-label="${isFavorite ? "Retirer des favoris" : "Ajouter aux favoris"}"
          aria-pressed="${isFavorite ? "true" : "false"}">${isFavorite ? "♥" : "♡"}</button>
      </article>`;
  }

  async function products() {
    return api("/api/products");
  }

  async function favorites() {
    const target = document.getElementById("page-list");
    if (!target) return;
    try {
      const [ids, all] = await Promise.all([loadFavoriteIds(), products()]);
      const selected = all.filter(p => ids.includes(Number(p.id)));
      target.innerHTML = selected.map(card).join("") ||
        '<p class="empty">Tu n’as pas encore ajouté de favoris.</p>';
    } catch (error) { target.textContent = error.message; }
  }

  async function sellers() {
    const target = document.getElementById("seller-list");
    if (!target) return;
    try {
      const list = await api("/api/sellers");
      target.innerHTML = list.map(seller => {
        const count = seller.product_count || 0;
        return `<article class="panel seller-card">
          ${seller.image ? `<img src="${esc(seller.image)}" alt="${esc(seller.name)}">` : ""}
          <div><h2>${esc(seller.name)} ${seller.featured ? "★" : ""}</h2>
          <p>${esc(seller.description || "")}</p>
          <a class="btn" href="catalogue.html?vendeur=${encodeURIComponent(seller.name)}">Voir ses articles</a></div>
        </article>`;
      }).join("") || '<p class="empty">Aucun vendeur présenté pour le moment.</p>';
    } catch (error) { target.textContent = error.message; }
  }

  function setupTheme() {
    if (!document.querySelector('link[rel="icon"]')) {
      const favicon = document.createElement("link");
      favicon.rel = "icon"; favicon.type = "image/svg+xml"; favicon.href = "/favicon.svg";
      document.head.appendChild(favicon);
    }
    const header = document.querySelector(".topbar");
    if (!header || document.getElementById("theme-toggle")) return;

    const oldCurrency = document.getElementById("currency-selector");
    const button = document.createElement("button");
    button.id = "theme-toggle";
    button.type = "button";
    button.className = "btn btn-secondary theme-toggle";
    button.setAttribute("aria-label", "Changer le thème du site");

    if (oldCurrency) oldCurrency.replaceWith(button);
    else {
      const actions = header.querySelector(".header-actions");
      if (actions) actions.appendChild(button);
      else header.appendChild(button);
    }

    const applyTheme = theme => {
      const selected = theme === "white" ? "white" : "blue";
      document.body.classList.toggle("theme-white", selected === "white");
      button.textContent = selected === "white" ? "☀️ Thème blanc" : "🌙 Thème bleu";
      button.dataset.theme = selected;
      localStorage.setItem("yexio_theme", selected);
    };

    applyTheme(localStorage.getItem("yexio_theme") || "blue");
    button.addEventListener("click", () => {
      applyTheme(button.dataset.theme === "white" ? "blue" : "white");
    });
  }

  // Ajoute les champs de sauvegarde si le formulaire ne les possède pas.
  function ensureProductFields(form) {
    if (!form) return;

    const fields = [
      ["price", "hidden"],
      ["weight_g", "hidden"],
      ["weight_source", "hidden"],
      ["agent", "hidden"],
      ["seller", "hidden"],
      ["sizes", "hidden"],
      ["colors", "hidden"]
    ];

    fields.forEach(([name,type]) => {
      if (!form.elements[name]) {
        const input = document.createElement("input");
        input.type = type;
        input.name = name;
        form.appendChild(input);
      }
    });
  }

  function setProductField(form, name, value) {
    if (!form || !form.elements[name]) return;
    form.elements[name].value = value ?? "";
  }

  function renderMainImagePreview(form) {
    const preview = document.getElementById("main-image-preview");
    const url = form?.elements.image?.value || "";
    if (!preview) return;
    preview.innerHTML = url
      ? `<div class="qc-manual-item"><img src="${esc(url)}" alt="Aperçu de l'image principale"></div>`
      : '<p class="muted">Aucune image principale sélectionnée.</p>';
  }


  // Choix de l'agent avec son bouton coupon.
  function setupAgentChoice() {
    const screen = document.getElementById("agent-screen");
    const label = document.getElementById("agent-label");
    const changeButton = document.getElementById("change-agent");
    const options = document.getElementById("agent-options");

    let couponButton = document.getElementById("yexio-agent-coupon");

    if (!couponButton && label) {
      couponButton = document.createElement("a");
      couponButton.id = "yexio-agent-coupon";
      couponButton.className = "btn btn-secondary";
      couponButton.textContent = "🎟️ Voir le coupon";
      couponButton.target = "_blank";
      couponButton.rel = "noopener noreferrer";
      couponButton.style.marginLeft = "10px";

      if (changeButton) {
        changeButton.insertAdjacentElement("afterend", couponButton);
      } else {
        label.insertAdjacentElement("afterend", couponButton);
      }
    }

    const updateLabel = () => {
      const agent = selectedAgent();

      if (label) {
        label.textContent = agent
          ? "Agent : " + agent.name
          : "Agent : —";
      }

      if (couponButton) {
        const coupon = agent?.coupon_url || "";

        if (/^https?:\/\//i.test(coupon)) {
          couponButton.href = coupon;
          couponButton.textContent = agent?.coupon_code
            ? "🎟️ Code : " + agent.coupon_code
            : "🎟️ Voir le coupon";
          couponButton.hidden = false;
        } else {
          couponButton.hidden = true;
          couponButton.removeAttribute("href");
        }
      }
    };

    const drawOptions = () => {
      if (!options) return;

      options.innerHTML = agentsCache.map(a => `
        <button class="btn agent-choice" type="button"
          data-agent-id="${esc(a.id)}"
          style="display:block;width:100%;margin:10px 0;">
          ${esc(a.name)}
        </button>
      `).join("") || '<p class="empty">Aucun agent disponible pour le moment.</p>';

      options.querySelectorAll("[data-agent-id]").forEach(button => {
        button.addEventListener("click", () => {
          localStorage.setItem("yexio_agent", button.dataset.agentId);
          screen?.classList.remove("show");
          updateLabel();
        });
      });
    };

    drawOptions();
    updateLabel();

    if (!selectedAgent() && screen) screen.classList.add("show");

    changeButton?.addEventListener("click", () => {
      drawOptions();
      screen?.classList.add("show");
    });

    return {drawOptions,updateLabel};
  }

  function addAccountAccess() {
    // La page d'accueil possède déjà sa fenêtre de compte dans index.html :
    // il faut brancher ses boutons au lieu de quitter la fonction.
    const existingModal = document.getElementById("account-modal");
    if (existingModal) {
      const openButton = document.getElementById("account-open");
      const closeButton = document.getElementById("account-close");
      const form = document.getElementById("account-form");
      const message = document.getElementById("account-message");
      const registerButton = document.getElementById("register-button");
      const logoutButton = document.getElementById("account-logout");

      openButton?.addEventListener("click", () => existingModal.classList.add("show"));
      closeButton?.addEventListener("click", () => existingModal.classList.remove("show"));

      if (form && message && registerButton) {
        form.onsubmit = async event => {
          event.preventDefault();
          try {
            await api("/api/user/login", {
              method: "POST",
              body: JSON.stringify({
                username: form.elements.username.value,
                password: form.elements.password.value
              })
            });
            message.textContent = "Connexion réussie !";
            await refreshExistingAccount();
          } catch (error) {
            message.textContent = error.message;
          }
        };

        registerButton.onclick = async () => {
          try {
            await api("/api/register", {
              method: "POST",
              body: JSON.stringify({
                username: form.elements.username.value,
                password: form.elements.password.value
              })
            });
            message.textContent = "Compte créé avec succès !";
            await refreshExistingAccount();
          } catch (error) {
            message.textContent = error.message;
          }
        };

        logoutButton?.addEventListener("click", async () => {
          try {
            await api("/api/user/logout", { method: "POST" });
            location.reload();
          } catch (error) {
            message.textContent = error.message;
          }
        });

        async function refreshExistingAccount() {
          try {
            const user = await api("/api/user/me");
            message.textContent = "Connecté en tant que " + user.username;
            form.elements.username.hidden = true;
            form.elements.password.hidden = true;
            form.querySelector('[type="submit"]').hidden = true;
            registerButton.hidden = true;
            if (logoutButton) logoutButton.hidden = false;
          } catch {
            // Le visiteur n'est pas connecté.
          }
        }

        refreshExistingAccount();
      }
      return;
    }

    if (document.getElementById("yexio-account-open")) return;

    const header = document.querySelector("header");
    if (!header) return;

    const button = document.createElement("button");
    button.id = "yexio-account-open";
    button.className = "btn btn-secondary";
    button.type = "button";
    button.textContent = "Créer un compte";

    const nav = header.querySelector("nav") || header;
    nav.appendChild(button);

    const modal = document.createElement("div");
    modal.id = "yexio-account-modal";
    modal.className = "agent-screen";
    modal.innerHTML = `
      <div class="panel" style="width:min(420px,92vw);margin:auto;padding:25px;">
        <button type="button" id="yexio-account-close" class="btn btn-secondary">Fermer</button>
        <h2>Ton compte YEXIO</h2>
        <p id="yexio-account-message">Connecte-toi ou crée ton compte.</p>
        <form id="yexio-account-form">
          <label>Pseudo
            <input name="username" minlength="3" maxlength="24" required autocomplete="username">
          </label>
          <label>Mot de passe
            <input name="password" type="password" minlength="8" required autocomplete="new-password">
          </label>
          <button class="btn" type="submit">Se connecter</button>
          <button class="btn btn-secondary" type="button" id="yexio-register">Créer un compte</button>
          <button class="btn btn-secondary" type="button" id="yexio-logout" hidden>Se déconnecter</button>
        </form>
      </div>`;

    document.body.appendChild(modal);

    const form = modal.querySelector("#yexio-account-form");
    const message = modal.querySelector("#yexio-account-message");

    button.onclick = () => modal.classList.add("show");
    modal.querySelector("#yexio-account-close").onclick =
      () => modal.classList.remove("show");

    form.onsubmit = async e => {
      e.preventDefault();
      try {
        await api("/api/user/login", {
          method:"POST",
          body:JSON.stringify({
            username:form.elements.username.value,
            password:form.elements.password.value
          })
        });
        message.textContent = "Connexion réussie !";
        await accountStatus();
      } catch (err) {
        message.textContent = err.message;
      }
    };

    modal.querySelector("#yexio-register").onclick = async () => {
      try {
        await api("/api/register", {
          method:"POST",
          body:JSON.stringify({
            username:form.elements.username.value,
            password:form.elements.password.value
          })
        });
        message.textContent = "Compte créé avec succès !";
        await accountStatus();
      } catch (err) {
        message.textContent = err.message;
      }
    };

    modal.querySelector("#yexio-logout").onclick = async () => {
      try {
        await api("/api/user/logout", {method:"POST"});
        message.textContent = "Déconnexion réussie.";
        form.elements.username.hidden = false;
        form.elements.password.hidden = false;
        form.querySelector('[type="submit"]').hidden = false;
        modal.querySelector("#yexio-register").hidden = false;
        modal.querySelector("#yexio-logout").hidden = true;
      } catch (err) {
        message.textContent = err.message;
      }
    };

    async function accountStatus() {
      try {
        const u = await api("/api/user/me");
        message.textContent = "Connecté en tant que " + u.username;
        form.elements.username.hidden = true;
        form.elements.password.hidden = true;
        form.querySelector('[type="submit"]').hidden = true;
        modal.querySelector("#yexio-register").hidden = true;
        modal.querySelector("#yexio-logout").hidden = false;
      } catch {
        // Visiteur non connecté.
      }
    }

    accountStatus();
  }

  async function home() {
    const popular = document.getElementById("popular-list");
    const newest = document.getElementById("new-list");

    // Les articles doivent rester visibles même si les favoris ou les agents
    // rencontrent momentanément un problème.
    const itemsPromise = products();
    await Promise.all([
      getAgents().catch(error => {
        console.warn("YEXIO : agents indisponibles sur l'accueil :", error);
        agentsCache = [];
      }),
      loadFavoriteIds()
    ]);

    try {
      const items = await itemsPromise;

      if (popular) {
        popular.innerHTML = items.slice(0,3).map(card).join("") ||
          '<p class="empty">Le catalogue arrive bientôt.</p>';
      }

      if (newest) {
        newest.innerHTML = [...items].reverse().slice(0,3).map(card).join("") ||
          '<p class="empty">Aucun article pour le moment.</p>';
      }

      const search = document.getElementById("search");
      search?.addEventListener("input", () => {
        const q = search.value.toLowerCase();
        if (popular) {
          popular.innerHTML = items.filter(p =>
            (p.title + " " + p.description + " " + p.category)
              .toLowerCase().includes(q)
          ).map(card).join("") || '<p class="empty">Aucun résultat.</p>';
        }
      });
    } catch (e) {
      if (popular) popular.innerHTML = `<p class="empty">${esc(e.message || "Impossible de charger les articles.")}</p>`;
      if (newest) newest.innerHTML = '<p class="empty">Impossible de charger les nouveautés.</p>';
      console.error("YEXIO : chargement des articles sur l'accueil :", e);
    }

    setupAgentChoice();
    addAccountAccess();
    await loadHomeOutfits();
  }

  async function loadHomeOutfits() {
    const target = document.getElementById("home-outfits");
    if (!target) return;

    try {
      const outfits = normalizeOutfits(await api("/api/outfits"));
      target.innerHTML = outfits.slice(0,3).map(outfitCard).join("") ||
        '<p class="empty">Aucune tenue publiée pour le moment.</p>';
    } catch (e) {
      console.error("Chargement galerie Outfits :", e);
      target.innerHTML = '<p class="empty">Impossible de charger la galerie.</p>';
    }
  }

  function outfitCard(outfit) {
    if (!outfit || !outfit.image) return "";

    return `
      <article class="outfit-card">
        <img
          src="${esc(outfit.image)}"
          alt="Outfit"
          loading="lazy"
        >
      </article>`;
  }

  async function list(type) {
    const target = document.getElementById("page-list");
    if (!target) return;

    try {
      if (type === "outfits") {
        const outfits = normalizeOutfits(await api("/api/outfits"));
        target.innerHTML = outfits.map(outfitCard).join("") ||
          '<p class="empty">Aucune tenue publiée pour le moment.</p>';
        return;
      }

      const [all] = await Promise.all([products(),loadFavoriteIds()]);
      const items = type === "new" ? [...all].reverse() : all;

      target.innerHTML = items.map(card).join("") ||
        '<p class="empty">Aucun article pour le moment.</p>';
    } catch (e) {
      target.textContent = e.message;
    }
  }

  // Catalogue : prend aussi en compte la catégorie passée dans l'URL.
  async function catalog() {
    const target = document.getElementById("page-list");
    const filter = document.getElementById("category-filter");
    const search = document.getElementById("catalog-search");
    if (!target) return;

    try {
      // Le catalogue produit reste prioritaire : les catégories sont facultatives.
      const all = await products();
      await loadFavoriteIds();

      let cats = CATS;
      try {
        const catsData = await api("/api/categories");
        cats = Array.isArray(catsData)
          ? catsData
          : Array.isArray(catsData?.categories)
            ? catsData.categories
            : CATS;
      } catch (categoryError) {
        console.warn("YEXIO : catégories indisponibles, catégories locales utilisées :", categoryError);
      }

      const categoryNames = cats
        .map(c => typeof c === "string" ? c : c?.name || c?.category || "")
        .filter(Boolean);

      // Récupère la catégorie cliquée depuis la page d'accueil.
      const params = new URLSearchParams(window.location.search);
      const requestedCategory = params.get("category") || "";
      const requestedSeller = params.get("vendeur") || "";

      if (filter) {
        filter.innerHTML =
          '<option value="">Toutes les catégories</option>' +
          categoryNames.map(c =>
            `<option value="${esc(c)}">${esc(c)}</option>`
          ).join("");

        // Sélectionne la catégorie demandée, sans tenir compte des majuscules.
        const matchingCategory = categoryNames.find(c =>
          c.toLowerCase() === requestedCategory.trim().toLowerCase()
        );

        if (matchingCategory) {
          filter.value = matchingCategory;
        }
      }

      const draw = () => {
        const q = (search?.value || "").trim().toLowerCase();
        const c = filter?.value || "";

        const arr = all.filter(p => {
          const searchable = [
            p.title,
            p.description,
            p.category,
            p.agent
          ].join(" ").toLowerCase();

          const sameCategory = !c ||
            String(p.category || "").toLowerCase() === c.toLowerCase();
          const sameSeller = !requestedSeller ||
            String(p.seller || "").toLowerCase() === requestedSeller.toLowerCase();

          return sameCategory && sameSeller && (!q || searchable.includes(q));
        });

        target.innerHTML = arr.map(card).join("") ||
          '<p class="empty">Aucun article dans cette catégorie.</p>';
      };

      if (filter) filter.onchange = draw;
      if (search) search.oninput = draw;

      if (requestedSeller) {
        const heading = document.querySelector(".page h1");
        if (heading) heading.textContent = "Articles de " + requestedSeller;
      }

      draw();

      // Permet de revenir à toutes les catégories via le menu.
      if (filter && requestedCategory && !filter.value) {
        filter.value = "";
      }
    } catch (e) {
      target.textContent = e.message;
    }
  }

  async function product() {
    const id = new URLSearchParams(location.search).get("id");
    const root = document.getElementById("product-detail");
    if (!root) return;

    try {
      const [p] = await Promise.all([
        api("/api/products/" + encodeURIComponent(id)),
        getAgents()
      ]);

      const link = productLink(p);

      root.innerHTML = `
        <div class="product-detail">
          ${p.image
            ? `<img class="product-main-image" src="${esc(p.image)}" alt="${esc(p.title)}">`
            : '<div class="card-art"><span>Y</span></div>'}
          <div>
            <p class="eyebrow">${esc(p.category)}</p>
            <h1>${esc(p.title)}</h1>
            <h2>${esc(p.price || "Prix non renseigné")}</h2>
            <p>${esc(p.description)}</p>
            ${p.weight_g ? `<p><b>Poids :</b> ${esc(p.weight_g)} g${p.weight_source === "estimated" ? " (estimé)" : ""}</p>` : ""}
            <p><b>Agent sélectionné :</b> ${esc(selectedAgent()?.name || p.agent || "—")}</p>
            ${p.seller ? `<p class="product-seller"><b>Vendeur :</b> <a href="catalogue.html?vendeur=${encodeURIComponent(p.seller)}">${esc(p.seller)}</a> <span class="muted">· Voir tous ses articles</span></p>` : ""}
            ${link ? `<a class="btn" href="${esc(link)}" target="_blank" rel="noopener">Ouvrir le lien d'achat ↗</a>` : ""}
            <p class="muted">Pour voir le lien chez ton agent, rends-toi sur le <a href="https://discord.gg/KSgs4JxFdA" target="_blank" rel="noopener noreferrer">serveur Discord YEXIO</a>.</p>
            <button class="btn btn-secondary" type="button" id="share-product">Partager cet article ↗</button>
            <p id="share-product-message" class="muted" aria-live="polite"></p>
          </div>
        </div>

        <section class="section">
          <h2>Photos QC</h2>
          <div class="qc-grid">
            ${(p.qc_images || []).map(u =>
              `<img src="${esc(u)}" alt="Photo QC" loading="lazy">`
            ).join("") ||
              '<p class="muted">Pas encore de QC.</p>'}
          </div>
        </section>

        <section class="section">
          <h2>Avis des visiteurs</h2>
          <div class="review-list">
            ${(p.reviews || []).map(r => `
              <article class="panel">
                <b>${esc(r.author)}</b> · ${"★".repeat(Number(r.rating) || 0)}
                <p>${esc(r.comment)}</p>
              </article>`).join("") ||
              '<p class="muted">Pas encore d’avis validé.</p>'}
          </div>
        </section>

        <section class="section">
          <h2>Donner ton avis</h2>
          <div class="panel" id="account-panel">
            <p id="account-status">Connecte-toi ou crée un compte pour publier un avis.</p>
            <form id="account-form">
              <label>Pseudo (3 à 24 caractères)
                <input name="username" minlength="3" maxlength="24" required autocomplete="username">
              </label>
              <label>Mot de passe (8 caractères minimum)
                <input name="password" type="password" minlength="8" required autocomplete="current-password">
              </label>
              <button class="btn" type="submit">Se connecter</button>
              <button class="btn btn-secondary" type="button" id="register-button">Créer un compte</button>
              <button class="btn btn-secondary" type="button" id="user-logout" hidden>Se déconnecter</button>
              <p id="account-message" aria-live="polite"></p>
            </form>
          </div>

          <form id="review-form" class="panel" hidden>
            <label>Note
              <select name="rating">
                <option value="5">5 étoiles</option>
                <option value="4">4 étoiles</option>
                <option value="3">3 étoiles</option>
                <option value="2">2 étoiles</option>
                <option value="1">1 étoile</option>
              </select>
            </label>
            <label>Commentaire
              <textarea name="comment" minlength="3" maxlength="1000" required></textarea>
            </label>
            <p class="muted">Les avis sont vérifiés avant leur publication. Les photos ne sont pas acceptées.</p>
            <button class="btn">Envoyer l’avis</button>
            <p id="review-message" aria-live="polite"></p>
          </form>
        </section>`;

      const shareButton = document.getElementById("share-product");
      shareButton?.addEventListener("click", async () => {
        const shareUrl = location.origin + "/partage/" + encodeURIComponent(id);
        const shareData = {title: p.title + " — YEXIO", text: p.description || "Découvre cet article sur YEXIO.", url: shareUrl};
        const message = document.getElementById("share-product-message");
        try {
          if (navigator.share) await navigator.share(shareData);
          else if (navigator.clipboard?.writeText) {
            await navigator.clipboard.writeText(shareUrl);
            if (message) message.textContent = "Lien de partage copié !";
          } else {
            window.prompt("Copie ce lien :", shareUrl);
          }
        } catch (error) {
          if (error?.name !== "AbortError" && message) message.textContent = "Impossible de partager : " + error.message;
        }
      });

      const accountForm = document.getElementById("account-form");
      const accountMessage = document.getElementById("account-message");
      const reviewForm = document.getElementById("review-form");
      const accountStatus = document.getElementById("account-status");

      async function refreshAccount() {
        try {
          const u = await api("/api/user/me");
          accountStatus.textContent = "Connecté en tant que " + u.username;
          reviewForm.hidden = false;
          accountForm.elements.username.hidden = true;
          accountForm.elements.password.hidden = true;
          accountForm.querySelector('[type="submit"]').hidden = true;
          document.getElementById("register-button").hidden = true;
          document.getElementById("user-logout").hidden = false;
        } catch {
          reviewForm.hidden = true;
        }
      }

      accountForm.onsubmit = async e => {
        e.preventDefault();
        try {
          await api("/api/user/login", {
            method:"POST",
            body:JSON.stringify({
              username:accountForm.elements.username.value,
              password:accountForm.elements.password.value
            })
          });
          accountMessage.textContent = "Connexion réussie.";
          await refreshAccount();
        } catch (err) {
          accountMessage.textContent = err.message;
        }
      };

      document.getElementById("register-button").onclick = async () => {
        try {
          await api("/api/register", {
            method:"POST",
            body:JSON.stringify({
              username:accountForm.elements.username.value,
              password:accountForm.elements.password.value
            })
          });
          accountMessage.textContent = "Compte créé !";
          await refreshAccount();
        } catch (err) {
          accountMessage.textContent = err.message;
        }
      };

      document.getElementById("user-logout").onclick = async () => {
        try {
          await api("/api/user/logout",{method:"POST"});
          location.reload();
        } catch (err) {
          accountMessage.textContent = err.message;
        }
      };

      await refreshAccount();

      reviewForm.onsubmit = async e => {
        e.preventDefault();
        const b = Object.fromEntries(new FormData(e.target).entries());
        b.product_id = id;

        try {
          const d = await api("/api/reviews",{
            method:"POST",
            body:JSON.stringify(b)
          });
          document.getElementById("review-message").textContent = d.message;
          e.target.reset();
        } catch (err) {
          document.getElementById("review-message").textContent = err.message;
        }
      };
    } catch (e) {
      root.innerHTML = `<p class="empty">${esc(e.message)}</p>`;
    }
  }

  function extractPhotoUrls(data) {
    const found = new Set();
    const seen = new Set();

    function visit(value, depth = 0) {
      if (!value || depth > 7) return;
      if (typeof value === "string") {
        if (/^https?:\/\/.+\.(jpg|jpeg|png|webp)(\?.*)?$/i.test(value)) {
          found.add(value);
        }
        return;
      }
      if (typeof value !== "object" || seen.has(value)) return;
      seen.add(value);

      if (Array.isArray(value)) {
        value.forEach(v => visit(v,depth + 1));
        return;
      }

      for (const [key,v] of Object.entries(value)) {
        if (typeof v === "string" &&
          /image|photo|picture|img|url/i.test(key) &&
          /^https?:\/\//i.test(v)) {
          found.add(v);
        } else {
          visit(v,depth + 1);
        }
      }
    }

    visit(data);
    return [...found];
  }

  // La route /api/lookup renvoie les prix et le poids.
  function extractLookupInfo(data) {
    const toNumber = value => {
      if (value === null || value === undefined || value === "") return null;
      const n = Number(String(value).replace(",", "."));
      return Number.isFinite(n) && n > 0 ? n : null;
    };

    let price = toNumber(data?.price);
    let weight = toNumber(data?.weight_g);

    if (price === null || weight === null) {
      function visit(value, depth = 0) {
        if (!value || typeof value !== "object" || depth > 6) return;

        if (Array.isArray(value)) {
          value.forEach(v => visit(v, depth + 1));
          return;
        }

        for (const [key,v] of Object.entries(value)) {
          const k = key.toLowerCase();
          const n = toNumber(v);

          if (n !== null && price === null && /price|yuan|cny/.test(k)) {
            price = n;
          }

          if (n !== null && weight === null && /weight|gram|grams|weight_g/.test(k)) {
            weight = n;
          }

          if (v && typeof v === "object") visit(v, depth + 1);
        }
      }

      visit(data?.raw || data);
    }

    return {
      price,
      weight,
      weight_source: data?.weight_source || ""
    };
  }

  async function findQC() {
    const button = document.getElementById("find-qc");
    const form = document.getElementById("product-form");
    const message = document.getElementById("qc-message");
    const grid = document.getElementById("qc-photo-grid");
    const info = document.getElementById("qc-info");
    const priceOutput = document.getElementById("qc-price");
    const weightOutput = document.getElementById("qc-weight");

    if (!button || !form) return;

    ensureProductFields(form);

    const url = form.elements.product_url?.value.trim();
    if (!url || !/^https:\/\/(www\.)?weidian\.com\//i.test(url)) {
      if (message) message.textContent = "Entre d'abord un lien Weidian valide en HTTPS.";
      return;
    }

    button.disabled = true;
    button.textContent = "Recherche en cours…";
    if (message) message.textContent = "Recherche des photos QC et des informations…";
    if (grid) grid.innerHTML = "";
    if (info) info.hidden = true;

    try {
      const [qcResult,lookupResult] = await Promise.allSettled([
        api("/api/qc?url=" + encodeURIComponent(url)),
        api("/api/lookup?url=" + encodeURIComponent(url))
      ]);

      let photos = [];
      let details = {price:null,weight:null,weight_source:""};
      const errors = [];

      if (qcResult.status === "fulfilled") {
        photos = extractPhotoUrls(qcResult.value);
      } else {
        errors.push("Photos QC : " + qcResult.reason.message);
      }

      if (lookupResult.status === "fulfilled") {
        details = extractLookupInfo(lookupResult.value);

        if (details.price !== null) {
          setProductField(form, "price", String(details.price) + " €");
        }

        if (details.weight !== null) {
          setProductField(form, "weight_g", details.weight);
          setProductField(form, "weight_source", details.weight_source);
        }
      } else {
        errors.push("Prix/poids : " + lookupResult.reason.message);
      }

      if (priceOutput) {
        priceOutput.textContent = details.price !== null
          ? details.price + " €"
          : "Non renseigné";
      }

      if (weightOutput) {
        weightOutput.textContent = details.weight !== null
          ? details.weight + " g" +
            (details.weight_source === "estimated" ? " (estimé)" : "")
          : "Non renseigné";
      }

      if (info) info.hidden = false;

      if (grid && photos.length) {
        grid.innerHTML = photos.map((photo,index) => `
          <button type="button" class="qc-photo-option" data-qc-photo="${esc(photo)}">
            <img src="${esc(photo)}" alt="Photo QC ${index + 1}" loading="lazy">
            <span>Choisir cette photo</span>
          </button>
        `).join("");

        grid.querySelectorAll("[data-qc-photo]").forEach(photoButton => {
          photoButton.addEventListener("click", () => {
            const selectedUrl = photoButton.dataset.qcPhoto;
            form.elements.image.value = selectedUrl;
            renderMainImagePreview(form);

            if (form.elements.qc_images) {
              const urls = [...grid.querySelectorAll("[data-qc-photo]")]
                .map(el => el.dataset.qcPhoto);
              form.elements.qc_images.value = urls.join("\n");
            }

            grid.querySelectorAll(".qc-photo-option").forEach(el =>
              el.classList.remove("selected")
            );
            photoButton.classList.add("selected");

            const selection = document.getElementById("qc-selection-message");
            if (selection) selection.textContent = "Photo principale sélectionnée.";
          });
        });
      }

      if (message) {
        if (photos.length) {
          message.textContent = errors.length
            ? "Photos trouvées. Certaines informations n'ont pas pu être récupérées : " + errors.join(" ")
            : photos.length + " photo(s) QC trouvée(s). Choisis celle qui servira d'image principale.";
        } else {
          message.textContent = "Aucune photo QC trouvée. " +
            (errors.length ? errors.join(" ") : "Tu peux continuer sans photo.");
        }
      }
    } catch (err) {
      if (message) message.textContent = err.message;
    } finally {
      button.disabled = false;
      button.textContent = "Rechercher les photos QC";
    }
  }

  async function admin() {
    const login = document.getElementById("login-form");
    const editor = document.getElementById("admin-editor");
    const msg = document.getElementById("admin-message");
    const say = t => { if (msg) msg.textContent = t; };

    async function show() {
      await api("/api/admin/check");
      if (login) login.hidden = true;
      if (editor) editor.hidden = false;

      await Promise.all([
        loadAgents(),
        loadSellers(),
        loadProducts(),
        loadReviews(),
        loadOutfits(),
        loadFaq()
      ]);
    }

    async function loadAgents() {
      const agents = await getAgents();
      const list = document.getElementById("agent-list");
      if (!list) return;

      list.innerHTML = agents.map(a => `
        <li>
          <b>${esc(a.name)}</b>
          <small>${esc(a.url_template || "Aucun modèle")}</small>
          ${a.coupon_code ? `<small>Code promo : ${esc(a.coupon_code)}</small>` : ""}
          ${a.coupon_url ? `<small><a href="${esc(a.coupon_url)}" target="_blank" rel="noopener noreferrer">Lien d’inscription</a></small>` : ""}
          <button type="button" data-agent-delete="${esc(a.id)}">Supprimer</button>
        </li>
      `).join("") || "Aucun agent.";

      list.querySelectorAll("[data-agent-delete]").forEach(button => {
        button.onclick = async () => {
          if (!confirm("Supprimer cet agent ?")) return;
          try {
            await api("/api/agents/" + encodeURIComponent(button.dataset.agentDelete), {
              method:"DELETE"
            });
            await loadAgents();
            say("Agent supprimé.");
          } catch (e) {
            say(e.message);
          }
        };
      });
    }

    async function loadSellers() {
      const target = document.getElementById("admin-sellers");
      if (!target) return;
      const all = await api("/api/sellers");
      target.innerHTML = all.map(item => `
        <li>
          <b>${esc(item.name)}</b> ${item.featured ? "★ Mis en avant" : ""}
          <small>Ordre : ${Number(item.position) || 0}</small>
          <button type="button" data-seller-edit="${item.id}">Modifier</button>
          <button type="button" data-seller-delete="${item.id}">Supprimer</button>
        </li>`).join("") || "Aucun vendeur enregistré.";
      target.querySelectorAll("[data-seller-edit]").forEach(button => {
        button.onclick = () => {
          const item = all.find(x => String(x.id) === button.dataset.sellerEdit);
          const form = document.getElementById("seller-form");
          if (!item || !form) return;
          form.elements.id.value = item.id;
          form.elements.name.value = item.name || "";
          form.elements.image.value = item.image || "";
          form.elements.description.value = item.description || "";
          form.elements.position.value = item.position || 0;
          form.elements.featured.checked = Number(item.featured) === 1 || item.featured === true;
          document.getElementById("seller-submit").textContent = "Enregistrer les modifications";
          document.getElementById("seller-cancel").hidden = false;
          form.scrollIntoView({behavior:"smooth",block:"center"});
        };
      });
      target.querySelectorAll("[data-seller-delete]").forEach(button => {
        button.onclick = async () => {
          if (!confirm("Supprimer ce vendeur ? Les articles restent dans le catalogue.")) return;
          try {
            await api("/api/admin/sellers/" + button.dataset.sellerDelete, {method:"DELETE"});
            await loadSellers();
            say("Vendeur supprimé.");
          } catch (error) { say(error.message); }
        };
      });
    }

    async function loadProducts() {
      const all = await products();
      const target = document.getElementById("admin-products");
      if (!target) return;

      target.innerHTML = all.map(p => `
        <li>
          ${esc(p.title)} — ${esc(p.category)}
          ${p.price ? " — " + esc(p.price) : ""}
          ${p.weight_g ? " — " + esc(p.weight_g) + " g" : ""}
          <button type="button" data-edit="${p.id}">Modifier</button>
          <button type="button" data-delete="${p.id}">Supprimer</button>
        </li>
      `).join("") || "Aucun article.";

      target.querySelectorAll("[data-delete]").forEach(button => {
        button.onclick = async () => {
          if (!confirm("Supprimer cet article ?")) return;
          try {
            await api("/api/products/" + button.dataset.delete,{method:"DELETE"});
            await loadProducts();
            say("Article supprimé.");
          } catch (e) {
            say(e.message);
          }
        };
      });

      target.querySelectorAll("[data-edit]").forEach(button => {
        button.onclick = async () => {
          try {
            const p = await api("/api/products/" + button.dataset.edit);
            const form = document.getElementById("product-form");
            if (!form) return;

            ensureProductFields(form);

            [
              "title",
              "category",
              "product_url",
              "image",
              "description",
              "price",
              "weight_g",
              "weight_source",
              "agent",
              "seller",
              "sizes",
              "colors"
            ].forEach(key => {
              if (form.elements[key]) {
                setProductField(form, key, p[key] ?? "");
              }
            });

            if (form.elements.id) form.elements.id.value = p.id;
            renderMainImagePreview(form);

            if (form.elements.qc_images) {
              form.elements.qc_images.value = (p.qc_images || []).join("\n");
            }

            const priceOutput = document.getElementById("qc-price");
            const weightOutput = document.getElementById("qc-weight");
            const info = document.getElementById("qc-info");

            if (priceOutput) priceOutput.textContent = p.price || "Non renseigné";
            if (weightOutput) {
              weightOutput.textContent = p.weight_g
                ? p.weight_g + " g" + (p.weight_source === "estimated" ? " (estimé)" : "")
                : "Non renseigné";
            }
            if (info) info.hidden = false;

            const selection = document.getElementById("qc-selection-message");
            if (selection) selection.textContent = p.image
              ? "Image principale actuelle chargée."
              : "Aucune image principale sélectionnée.";

            window.scrollTo({top:0,behavior:"smooth"});
          } catch (e) {
            say(e.message);
          }
        };
      });
    }

    async function loadReviews() {
      const all = await api("/api/admin/reviews");
      const target = document.getElementById("admin-reviews");
      if (!target) return;

      target.innerHTML = all.map(r => `
        <li>
          ${esc(r.author)} · ${r.rating}/5 — ${esc(r.comment)} [${esc(r.status)}]
          ${r.status === "pending" ? `
            <button data-review="${r.id}" data-status="approved">Valider</button>
            <button data-review="${r.id}" data-status="rejected">Refuser</button>` : ""}
        </li>
      `).join("") || "Aucun avis.";

      target.querySelectorAll("[data-review]").forEach(button => {
        button.onclick = async () => {
          try {
            await api("/api/admin/reviews/" + button.dataset.review,{
              method:"PATCH",
              body:JSON.stringify({status:button.dataset.status})
            });
            await loadReviews();
          } catch (e) {
            say(e.message);
          }
        };
      });
    }

    async function loadFaq() {
      const target = document.getElementById("admin-faq-list");
      if (!target) return;
      const all = await api("/api/admin/faq");
      target.innerHTML = all.map(item => `
        <li class="admin-faq-item">
          <div><b>${esc(item.question)}</b><p>${esc(item.answer)}</p>
          <small>${item.active ? "Publiée" : "Masquée"} · ordre ${item.position}</small></div>
          <div class="form-actions">
            <button type="button" data-faq-edit="${item.id}">Modifier</button>
            <button type="button" data-faq-toggle="${item.id}" data-active="${item.active ? "1" : "0"}">${item.active ? "Masquer" : "Publier"}</button>
            <button type="button" data-faq-delete="${item.id}">Supprimer</button>
          </div>
        </li>
      `).join("") || "Aucune question pour le moment.";

      target.querySelectorAll("[data-faq-edit]").forEach(button => {
        button.onclick = () => {
          const item = all.find(x => String(x.id) === button.dataset.faqEdit);
          if (!item) return;
          const form = document.getElementById("faq-form");
          form.elements.id.value = item.id;
          form.elements.question.value = item.question;
          form.elements.answer.value = item.answer;
          form.elements.position.value = item.position || 0;
          document.getElementById("faq-submit").textContent = "Enregistrer les modifications";
          document.getElementById("faq-cancel").hidden = false;
          form.scrollIntoView({behavior:"smooth",block:"center"});
        };
      });
      target.querySelectorAll("[data-faq-toggle]").forEach(button => {
        button.onclick = async () => {
          const item = all.find(x => String(x.id) === button.dataset.faqToggle);
          if (!item) return;
          try {
            await api("/api/admin/faq/" + item.id,{method:"PUT",body:JSON.stringify({...item,active:!item.active})});
            await loadFaq();
            say("Visibilité de la question modifiée.");
          } catch (e) { say(e.message); }
        };
      });
      target.querySelectorAll("[data-faq-delete]").forEach(button => {
        button.onclick = async () => {
          if (!confirm("Supprimer définitivement cette question ?")) return;
          try {
            await api("/api/admin/faq/" + button.dataset.faqDelete,{method:"DELETE"});
            await loadFaq();
            say("Question supprimée.");
          } catch (e) { say(e.message); }
        };
      });
    }

    async function loadOutfits() {
      const target = document.getElementById("admin-outfits");
      if (!target) return;

      try {
        const outfits = normalizeOutfits(await api("/api/admin/outfits"));

        target.innerHTML = outfits.map(outfit => {
          if (!outfit.image) return "";

          return `
            <li class="admin-outfit-item">
              <img
                src="${esc(outfit.image)}"
                alt="Outfit"
                loading="lazy"
                style="width:120px;height:150px;object-fit:cover;border-radius:10px;"
              >
              <button type="button" data-outfit-delete="${esc(outfit.id)}">
                Supprimer
              </button>
            </li>
          `;
        }).join("") || "Aucun Outfit publié.";

        target.querySelectorAll("[data-outfit-delete]").forEach(button => {
          button.onclick = async () => {
            if (!confirm("Supprimer cette photo ?")) return;

            button.disabled = true;

            try {
              await api("/api/admin/outfits/" + encodeURIComponent(button.dataset.outfitDelete), {
                method:"DELETE"
              });
              await loadOutfits();
              await loadHomeOutfits();
              say("Photo supprimée.");
            } catch (e) {
              button.disabled = false;
              say(e.message);
            }
          };
        });
      } catch (e) {
        target.textContent = "Erreur de chargement des Outfits : " + e.message;
      }
    }

    const outfitForm = document.getElementById("outfit-form");
    const outfitFiles = document.getElementById("outfit-files");
    const outfitPreview = document.getElementById("outfit-preview");

    if (outfitFiles) {
      outfitFiles.removeAttribute("multiple");
      outfitFiles.addEventListener("change", () => {
        if (!outfitPreview) return;

        outfitPreview.innerHTML = "";
        const file = outfitFiles.files?.[0];

        if (!file || !file.type.startsWith("image/")) return;

        const image = document.createElement("img");
        image.alt = "Aperçu de la photo Outfit";
        const objectUrl = URL.createObjectURL(file);
        image.src = objectUrl;
        image.onload = () => URL.revokeObjectURL(objectUrl);
        image.onerror = () => URL.revokeObjectURL(objectUrl);
        outfitPreview.appendChild(image);
      });
    }

    outfitForm?.addEventListener("submit", async e => {
      e.preventDefault();

      const file = outfitFiles?.files?.[0];

      if (!file) {
        say("Choisis une photo.");
        return;
      }

      if (!["image/jpeg","image/png","image/webp","image/gif"].includes(file.type)) {
        say("Format accepté : JPG, PNG, WEBP ou GIF.");
        return;
      }

      const submitButton = outfitForm.querySelector('[type="submit"]');
      if (submitButton) submitButton.disabled = true;

      const formData = new FormData();
      formData.append("image", file);

      try {
        await api("/api/admin/outfits", {
          method:"POST",
          body:formData
        });

        outfitForm.reset();
        if (outfitPreview) outfitPreview.innerHTML = "";

        await loadOutfits();
        await loadHomeOutfits();

        say("Photo Outfit publiée !");
      } catch (err) {
        say("Impossible de publier la photo : " + err.message);
      } finally {
        if (submitButton) submitButton.disabled = false;
      }
    });


    // Import de boutique ChinaGrails : prévisualisation puis sélection manuelle.
    let chinaGrailsItems = [];
    const cgMessage = document.getElementById("cg-message");
    const cgResults = document.getElementById("cg-results");
    const cgImportButton = document.getElementById("cg-import-selected");
    const cgPasteButton = document.getElementById("cg-load-pasted");
    const cgPasteData = document.getElementById("cg-pasted-data");
    // Accepte les anciens formats d'export et les liens Weidian directs ou encodés.
    const getWeidianUrl = item => {
      const values = [];
      const collect = (value, depth = 0) => {
        if (depth > 5 || value == null) return;
        if (typeof value === "string") values.push(value);
        else if (Array.isArray(value)) value.forEach(entry => collect(entry, depth + 1));
        else if (typeof value === "object") {
          for (const [key, entry] of Object.entries(value)) {
            if (/weidian|product.?url|source.?url|link|href|url/i.test(key)) collect(entry, depth + 1);
          }
        }
      };
      collect(item);
      for (const raw of values) {
        const candidates = [raw];
        try { candidates.push(decodeURIComponent(raw)); } catch {}
        for (const candidate of candidates) {
          const match = String(candidate).match(/https?:\\?\/\\?\/(?:www\\?\.)?weidian\\?\.com\\?\/[^\s"'<>\\]+/i);
          const input = match ? match[0].replace(/\\\//g, "/").replace(/\\u0026/gi, "&") : candidate.trim();
          try {
            const parsed = new URL(input);
            if ((parsed.protocol === "https:" || parsed.protocol === "http:") &&
                (parsed.hostname === "weidian.com" || parsed.hostname.endsWith(".weidian.com"))) {
              parsed.protocol = "https:";
              return parsed.href;
            }
          } catch {}
        }
      }
      return "";
    };
    document.getElementById("cg-copy-bookmarklet")?.addEventListener("click", async () => {
      const code = String.raw`javascript:(async()=>{
const links=[...document.querySelectorAll('a[href*="/fr/item/"]')];
const uniqueLinks=[...new Map(links.map(a=>[a.href,a])).values()].slice(0,100);
const urls=uniqueLinks.map(a=>a.href);
if(!urls.length){alert("Aucun article detecte sur cette page.");return;}
const firstCardImage=anchor=>{
  let parent=anchor;
  for(let depth=0;depth<6&&parent;depth++,parent=parent.parentElement){
    const imgs=[...parent.querySelectorAll("img")];
    const img=imgs.find(el=>{
      const src=el.currentSrc||el.src||el.dataset.src||el.dataset.original||el.getAttribute("data-lazy-src")||"";
      return src&&/^https?:/i.test(src)&&!/(logo|avatar|icon|qc|quality)/i.test(src);
    });
    if(img)return img.currentSrc||img.src||img.dataset.src||img.dataset.original||img.getAttribute("data-lazy-src")||"";
  }
  return "";
};
const listingImages=new Map(uniqueLinks.map(a=>[a.href,firstCardImage(a)]));
const items=[];
const number=value=>{
  const match=String(value??"").replace(/\u00a0/g," ").match(/\d+(?:[.,]\d+)?/);
  if(!match)return null;
  const n=Number(match[0].replace(",","."));
  return Number.isFinite(n)&&n>0?n:null;
};
const currencySymbol=value=>{
  const v=String(value||"").toUpperCase();
  if(v==="EUR"||v==="€")return "€";
  if(v==="USD"||v==="$")return "$";
  if(v==="CNY"||v==="RMB"||v==="¥"||v==="￥")return "¥";
  return "";
};
const parsePriceText=text=>{
  const match=String(text||"").match(/(?:€|\$|¥|￥)\s*\d+(?:[.,]\d+)?|\d+(?:[.,]\d+)?\s*(?:€|\$|¥|￥)/);
  if(!match)return null;
  const value=number(match[0]);
  const symbol=(match[0].match(/€|\$|¥|￥/)||[])[0]||"";
  return value?{value,currency:currencySymbol(symbol)}:null;
};
const findStructured=(root,fn)=>{
  const found=[];
  const visit=(value,depth=0)=>{
    if(!value||typeof value!=="object"||depth>8)return;
    if(Array.isArray(value)){for(const entry of value)visit(entry,depth+1);return;}
    if(fn(value))found.push(value);
    for(const child of Object.values(value))if(child&&typeof child==="object")visit(child,depth+1);
  };
  visit(root);return found;
};
for(const url of urls){
 try{
  const response=await fetch(url,{credentials:"include"});
  if(!response.ok)continue;
  const html=await response.text();
  const doc=new DOMParser().parseFromString(html,"text/html");
  const title=doc.querySelector("h1")?.textContent?.trim()||doc.querySelector('meta[property="og:title"]')?.content||"";
  const extractWeidian=()=>{
    // Priorité à la méthode qui fonctionnait avant : lien Weidian présent dans un <a href>.
    const anchorSource=[...doc.querySelectorAll("a[href]")].find(a=>/weidian\.com/i.test(a.href));
    if(anchorSource)return anchorSource.href;
    const candidates=[];
    for(const el of doc.querySelectorAll("a[href],[data-href],[data-url],[href],[src]")){
      for(const attr of ["href","data-href","data-url","src"]){
        const value=el.getAttribute(attr);
        if(value)candidates.push(value);
      }
    }
    for(const script of doc.querySelectorAll("script"))if(script.textContent)candidates.push(script.textContent);
    candidates.push(html,bodyTextFallback(doc));
    const normalize=value=>String(value||"").replace(/\\\//g,"/").replace(/&amp;/gi,"&").replace(/\\u0026/gi,"&").replace(/\\x26/gi,"&");
    for(const raw of candidates){
      const variants=[raw];
      try{variants.push(decodeURIComponent(raw));}catch{}
      for(const variant of variants){
        const text=normalize(variant);
        const matches=text.match(/(?:https?:)?\/\/(?:www\.)?weidian\.com\/[^\s"'<>\\]+/ig)||[];
        for(let value of matches){
          value=value.replace(/^\/\//,"https://").replace(/\\\//g,"/").replace(/&amp;/gi,"&").replace(/[),;]+$/,"");
          try{
            const parsed=new URL(value.startsWith("//")?"https:"+value:value);
            if((parsed.hostname==="weidian.com"||parsed.hostname.endsWith(".weidian.com"))&&/^https?:$/.test(parsed.protocol)){
              parsed.protocol="https:";
              return parsed.href;
            }
          }catch{}
        }
      }
    }
    return "";
  };
  const bodyTextFallback=doc=>doc.body?.innerText||"";
  const sourceUrl=extractWeidian();
  const body=doc.body?.innerText||"";
  let price=null,currency="";
  const metaAmount=doc.querySelector('meta[property="product:price:amount"],meta[itemprop="price"]')?.content;
  const metaCurrency=currencySymbol(doc.querySelector('meta[property="product:price:currency"],meta[itemprop="priceCurrency"]')?.content);
  if(metaAmount&&metaCurrency){price=number(metaAmount);currency=metaCurrency;}
  if(!price){
    const labelled=body.match(/(?:prix|price|价格)\s*[:：]?\s*(?:€|\$|¥|￥)?\s*\d+(?:[.,]\d+)?\s*(?:€|\$|¥|￥)?/i);
    if(labelled){
      const parsed=parsePriceText(labelled[0]);
      if(parsed){price=parsed.value;currency=parsed.currency;}
    }
  }
  const structured=[];
  for(const script of doc.querySelectorAll('script[type="application/ld+json"],script#__NEXT_DATA__,script[type="application/json"]')){
    try{structured.push(JSON.parse(script.textContent));}catch{}
  }
  if(!price){
    const products=structured.flatMap(root=>findStructured(root,obj=>{
      const type=Array.isArray(obj["@type"])?obj["@type"].join(" "):String(obj["@type"]||"");
      return /Product/i.test(type)&&obj.offers;
    }));
    for(const product of products){
      const offers=Array.isArray(product.offers)?product.offers:[product.offers];
      for(const offer of offers){
        const c=currencySymbol(offer?.priceCurrency);
        const p=number(offer?.price);
        if(p&&c){price=p;currency=c;break;}
      }
      if(price)break;
    }
  }
  // Convertir les prix en yuan vers des euros (taux indicatif du 13/12/2026).
  if(price&&currency==="¥"){price=Number((price*0.1385).toFixed(2));currency="€";}
  let weight=null;
  const parseWeight=(value,unit)=>{
    const amount=number(value);
    const u=String(unit||"").toLowerCase();
    if(!amount)return null;
    if(/kg|公斤|千克|kilograms?/.test(u))return Math.round(amount*1000);
    if(/g|克|grams?|grammes?/.test(u))return Math.round(amount);
    return null;
  };
  // Recherche des libellés de poids en français, anglais et chinois, en g ou kg.
  const weightPatterns=[
    /(?:poids|poids\s+du\s+produit|poids\s+net|weight|net\s+weight|gross\s+weight|重量|净重|毛重|产品重量|商品重量)\s*[:：=]?\s*(\d+(?:[.,]\d+)?)\s*(kg|公斤|千克|kilograms?|g|克|grams?|grammes?)/i,
    /(?:重量|净重|毛重)\s*(\d+(?:[.,]\d+)?)\s*(kg|公斤|千克|g|克)/i
  ];
  for(const pattern of weightPatterns){
    const match=(body+" "+html).match(pattern);
    if(match){weight=parseWeight(match[1],match[2]);if(weight)break;}
  }
  if(!weight){
    // Certains catalogues stockent le poids dans des champs JSON différents de schema.org.
    const products=structured.flatMap(root=>findStructured(root,obj=>
      obj.weight!==undefined||obj.weight_g!==undefined||obj.weightG!==undefined||
      obj.goods_weight!==undefined||obj.package_weight!==undefined||
      obj.netWeight!==undefined||obj.weightKg!==undefined
    ));
    for(const product of products){
      const rawWeight=product.weight_g??product.weightG??product.goods_weight??product.package_weight??product.netWeight??product.weightKg??product.weight;
      const w=rawWeight;
      const unit=String(w?.unitCode||w?.unitText||w?.unit||"").toUpperCase();
      const raw=typeof w==="object"?(w.value??w.amount??w.weight):w;
      const val=product.weight_g!==undefined||product.weightG!==undefined||product.goods_weight!==undefined
        ? number(raw)
        : product.weightKg!==undefined ? parseWeight(raw,"kg") : parseWeight(raw,unit);
      if(val){weight=val;break;}
    }
  }
  // Dernier recours : éléments HTML explicitement associés au poids.
  if(!weight){
    const weightNode=doc.querySelector('[itemprop="weight"],[data-weight],[class*="weight" i],[id*="weight" i]');
    if(weightNode){
      const raw=weightNode.getAttribute("content")||weightNode.getAttribute("data-weight")||weightNode.textContent||"";
      const match=String(raw).match(/(\d+(?:[.,]\d+)?)\s*(kg|公斤|千克|g|克)/i);
      if(match)weight=parseWeight(match[1],match[2]);
    }
  }
  const imageUrl=value=>{
    if(!value)return "";
    try{return new URL(value,url).href;}catch{return "";}
  };
  // Image principale = première image de la carte sur la boutique ChinaGrails.
  // Les photos QC restent séparées dans qc_images.
  const mainImage=imageUrl(listingImages.get(url))
    || imageUrl(doc.querySelector('meta[property="og:image"]')?.content)
    || imageUrl([...doc.querySelectorAll("img")].map(img=>img.currentSrc||img.src||img.dataset.src||img.dataset.original||img.getAttribute("data-lazy-src")).find(src=>src&&!/(logo|avatar|icon|qc|quality)/i.test(src))||"");
  const qc=[];
  const headings=[...doc.querySelectorAll("h1,h2,h3,h4,div,span")].filter(el=>/\bQC\b|质检|验货/i.test((el.textContent||"").trim())&&(el.textContent||"").trim().length<80);
  for(const heading of headings.slice(0,5)){
    let parent=heading;
    for(let i=0;i<4&&parent;i++,parent=parent.parentElement){
      for(const img of parent.querySelectorAll("img")){
        const imageUrl=img.currentSrc||img.src||img.dataset.src;
        if(imageUrl&&/^https:/i.test(imageUrl))qc.push(imageUrl);
      }
    }
  }
  const qcImages=[...new Set(qc)].filter(imageUrl=>!/(logo|avatar|icon)/i.test(imageUrl)).slice(0,40);
  if(title)items.push({title,image:mainImage,product_url:sourceUrl,source_url:sourceUrl,price,price_currency:currency,weight_g:weight,weight_source:weight?"ChinaGrails":"",qc_images:qcImages,category:"Autre"});
 }catch(error){}
}
if(!items.length){alert("Aucun article lisible. Essaie d ouvrir la boutique et attends son chargement.");return;}
const json=JSON.stringify(items);
try{await navigator.clipboard.writeText(json);alert(items.length+" article(s) copies. Les prix et poids non confirmes restent vides.");}
catch(error){prompt("Copie ces donnees puis colle-les dans YEXIO :",json);}
})();`;
      try { await navigator.clipboard.writeText(code); if (cgMessage) cgMessage.textContent = "Nouvel outil copie. Remplace le code de ton favori Chrome par celui-ci."; }
      catch { if (cgMessage) cgMessage.textContent = "La copie automatique est bloquee par Chrome. Reessaie."; }
    });
    const extractQcPhotoUrls = data => {
      const photos = new Set();
      const batches = Array.isArray(data?.batches) ? data.batches : [];
      for (const batch of batches) {
        if (Array.isArray(batch?.photos)) {
          for (const photo of batch.photos) {
            const url = typeof photo === "string" ? photo : photo?.url;
            if (typeof url === "string" && /^https:\/\//i.test(url)) photos.add(url);
          }
        }
      }
      return [...photos].slice(0,30);
    };

    const renderChinaGrailsItems = () => {
      if (!cgResults) return;
      cgResults.innerHTML = chinaGrailsItems.map((item,index) => {
        const info = item._yexio || {};
        const price = info.price !== null && info.price !== undefined
          ? Number(info.price).toFixed(2).replace(".", ",") + (info.currency ? " " + info.currency : "")
          : (info.done ? "Prix indisponible" : "Recherche du prix…");
        const weight = info.weight !== null && info.weight !== undefined
          ? Math.round(Number(info.weight)) + " g"
          : (info.done ? "Poids indisponible" : "Recherche du poids…");
        const photos = Array.isArray(info.photos) ? info.photos : [];
        const category = CATS.includes(item.category) ? item.category : "Autre";
        return `
          <div class="cg-item">
            <label>
              <input type="checkbox" data-cg-index="${index}" checked>
              <b>${esc(item.title)}</b>
            </label>
            <label style="display:flex;align-items:center;gap:8px;margin:6px 0">
              <small>Catégorie :</small>
              <select data-cg-category="${index}" style="max-width:190px">
                ${CATS.map(cat => `<option value="${esc(cat)}" ${cat === category ? "selected" : ""}>${esc(cat)}</option>`).join("")}
              </select>
            </label>
            <small>Prix : ${esc(price)} · Poids : ${esc(weight)}</small>
            <small>${info.done ? (photos.length ? photos.length + " photo(s) QC trouvée(s)" : "Aucune photo QC trouvée") : "Recherche des photos QC…"}</small>
            ${photos.length ? `<span class="cg-qc-thumbs">${photos.slice(0,4).map(url => `<img src="${esc(url)}" alt="Photo QC" loading="lazy" style="width:68px;height:68px;object-fit:cover;border-radius:8px;margin:5px 5px 0 0">`).join("")}</span>` : ""}
          </div>`;
      }).join("");
    };
    cgResults?.addEventListener("change", event => {
      const select = event.target.closest("[data-cg-category]");
      if (!select) return;
      const item = chinaGrailsItems[Number(select.dataset.cgCategory)];
      if (item) item.category = select.value;
    });

    const showChinaGrailsItems = async items => {
      const pastedItems = Array.isArray(items) ? items.filter(item => item && item.title) : [];
      const rejectedWithoutWeidian = pastedItems.filter(item => !getWeidianUrl(item)).length;
      chinaGrailsItems = pastedItems.filter(item => {
        const link = getWeidianUrl(item);
        if (link) item.product_url = link;
        return Boolean(link);
      });
      if (!chinaGrailsItems.length) {
        if (cgMessage) cgMessage.textContent = "Aucun article ajouté : aucun lien Weidian valide trouvé dans les données copiées.";
        if (cgImportButton) cgImportButton.hidden = true;
        if (cgResults) cgResults.innerHTML = "";
        return;
      }
      const parseImportedNumber = value => {
        if (value === null || value === undefined || value === "") return null;
        const match = String(value).replace(/\s/g, "").match(/[0-9]+(?:[.,][0-9]+)?/);
        if (!match) return null;
        const number = Number(match[0].replace(",", "."));
        return Number.isFinite(number) && number > 0 ? number : null;
      };
      chinaGrailsItems.forEach(item => {
        const importedPhotos = Array.isArray(item.qc_images) ? item.qc_images
          : Array.isArray(item.photos_qc) ? item.photos_qc
          : Array.isArray(item.photos) ? item.photos : [];
        const photos = [...new Set(importedPhotos.filter(url => typeof url === "string" && /^https:\/\//i.test(url)))].slice(0,40);
        item._yexio = {
          price: parseImportedNumber(item.price),
          currency: item.price_currency || "",
          weight: parseImportedNumber(item.weight_g ?? item.weight),
          weight_source: item.weight_source || (item.weight_g || item.weight ? "ChinaGrails" : ""),
          photos,
          done: false
        };
      });
      if (cgImportButton) cgImportButton.hidden = true;
      renderChinaGrailsItems();
      if (cgMessage) cgMessage.textContent = "Lecture des données ChinaGrails…";

      let completed = 0;
      for (const item of chinaGrailsItems) {
        const weidianUrl = getWeidianUrl(item);
        const info = item._yexio;
        // Ne jamais remplacer un prix ou un poids absent par une estimation RepsAPI.
        // RepsAPI est utilisé uniquement pour compléter les photos QC manquantes.
        if (!info.photos.length && weidianUrl) {
          try {
            const qcData = await api("/api/qc?url=" + encodeURIComponent(weidianUrl));
            info.photos = extractQcPhotoUrls(qcData);
          } catch {}
        }
        info.done = true;
        completed++;
        renderChinaGrailsItems();
        if (cgMessage) cgMessage.textContent = "Lecture… " + completed + "/" + chinaGrailsItems.length + " article(s).";
      }
      if (cgMessage) cgMessage.textContent = chinaGrailsItems.length + " article(s) avec lien Weidian valide analysé(s)." + (rejectedWithoutWeidian ? " " + rejectedWithoutWeidian + " article(s) ignoré(s) car sans lien Weidian." : "") + " Coche ceux que tu veux ajouter.";
      if (cgImportButton) cgImportButton.hidden = false;
    };

    cgPasteButton?.addEventListener("click", () => {
      try {
        const parsed = JSON.parse(cgPasteData?.value || "[]");
        showChinaGrailsItems(Array.isArray(parsed) ? parsed : parsed.items);
      } catch {
        if (cgMessage) cgMessage.textContent = "Les données ne sont pas au format JSON valide. Recommence la copie depuis Chrome.";
      }
    });
    document.getElementById("cg-preview")?.addEventListener("click", async () => {
      const url = document.getElementById("cg-store-url")?.value.trim();
      if (!url) { if (cgMessage) cgMessage.textContent = "Colle d’abord le lien de ta boutique."; return; }
      const button = document.getElementById("cg-preview");
      button.disabled = true;
      if (cgMessage) cgMessage.textContent = "Recherche des articles en cours…";
      if (cgResults) cgResults.innerHTML = "";
      if (cgImportButton) cgImportButton.hidden = true;
      try {
        const result = await api("/api/admin/chinagrails/preview", {method:"POST",body:JSON.stringify({url})});
        showChinaGrailsItems(result.items);
        if (!result.items?.length && cgMessage) cgMessage.textContent = result.message || "Aucun article détecté. Utilise la méthode de copie depuis Chrome ci-dessous.";
      } catch (error) {
        if (cgMessage) cgMessage.textContent = "Impossible de lire cette boutique : " + error.message;
      } finally { button.disabled = false; }
    });
    cgImportButton?.addEventListener("click", async () => {
      const selected = [...(cgResults?.querySelectorAll("[data-cg-index]:checked") || [])].map(input => chinaGrailsItems[Number(input.dataset.cgIndex)]).filter(Boolean);
      if (!selected.length) { if (cgMessage) cgMessage.textContent = "Sélectionne au moins un article."; return; }
      const sellerName = document.getElementById("cg-seller-name")?.value.trim() || "";
      if (!sellerName) { if (cgMessage) cgMessage.textContent = "Indique le nom du vendeur avant l’ajout."; document.getElementById("cg-seller-name")?.focus(); return; }
      cgImportButton.disabled = true;
      let added = 0, failed = 0, missingWeidian = 0;
      const importErrors = [];
      if (cgMessage) cgMessage.textContent = "Enregistrement des articles dans le catalogue…";
      for (const item of selected) {
        const candidateUrl = getWeidianUrl(item);
        const hasWeidian = Boolean(candidateUrl);
        if (!hasWeidian) missingWeidian++;
        const info = item._yexio || {};
        try {
          if (!hasWeidian) { failed++; importErrors.push(item.title + " : lien Weidian manquant"); continue; }
          await api("/api/products", {method:"POST",body:JSON.stringify({
            title:item.title, category:item.category || "Autre", seller:sellerName, product_url:candidateUrl,
            image:item.image || "", description:"", qc_images:info.photos || [], sizes:"", colors:"",
            price:info.price !== null && info.price !== undefined ? String(info.price) + (info.currency ? " " + info.currency : "") : "",
            weight_g:info.weight, weight_source:info.weight_source || ""
          })});
          added++;
        } catch (error) { failed++; importErrors.push(item.title + " : " + (error.message || "erreur inconnue")); }
      }
      let message = added + " article(s) ajouté(s) pour le vendeur « " + sellerName + " ».";
      if (missingWeidian) message += " " + missingWeidian + " article(s) ignoré(s) : lien Weidian manquant.";
      if (failed) message += " " + failed + " échec(s) : " + importErrors.slice(0,3).join(" | ");
      if (cgMessage) cgMessage.textContent = message;
      cgImportButton.disabled = false;
      await loadProducts();
    });

    const productForm = document.getElementById("product-form");

    if (productForm) {
      ensureProductFields(productForm);
      renderMainImagePreview(productForm);
    }

    const saveProduct = async e => {
      e.preventDefault();

      // Le clic vient du bouton Publier, pas du formulaire lui-même.
      const form = productForm || e.currentTarget?.form || e.target?.form || e.target;
      if (!form || form.tagName !== "FORM") {
        say("Formulaire article introuvable. Recharge la page.");
        return;
      }
      ensureProductFields(form);

      const data = Object.fromEntries(new FormData(form).entries());

      data.qc_images = (data.qc_images || "")
        .split(/\n/)
        .map(url => url.trim())
        .filter(Boolean);

      const id = form.elements.id?.value;
      delete data.id;

      if (!data.price) delete data.price;
      if (!data.weight_g) delete data.weight_g;
      if (!data.weight_source) delete data.weight_source;

      try {
        const saveUrl = id ? "/api/products/" + encodeURIComponent(id) : "/api/products";
        const saveOptions = {
          method:id ? "PUT" : "POST",
          body:JSON.stringify(data)
        };

        try {
          await api(saveUrl, saveOptions);
        } catch (err) {
          if (err.status !== 409) throw err;

          const continueAnyway = confirm(
            err.message + "\n\nVeux-tu quand même publier cet article avec ce lien ?"
          );
          if (!continueAnyway) {
            say("Publication annulée. L'article n'a pas été ajouté.");
            return;
          }

          data.forceDuplicate = true;
          await api(saveUrl, {
            method:saveOptions.method,
            body:JSON.stringify(data)
          });
        }

        form.reset();
        renderMainImagePreview(form);
        if (form.elements.id) form.elements.id.value = "";

        const grid = document.getElementById("qc-photo-grid");
        const info = document.getElementById("qc-info");
        const message = document.getElementById("qc-message");
        const selection = document.getElementById("qc-selection-message");

        if (grid) grid.innerHTML = "";
        if (info) info.hidden = true;
        if (message) message.textContent = "";
        if (selection) selection.textContent = "";

        say("Article enregistré.");
        await loadProducts();
      } catch (err) {
        say("Échec de publication : " + err.message);
      }
    };

    const saveButton = document.getElementById("save-product");
    saveButton?.addEventListener("click", event => {
      event.preventDefault();
      say("Clic détecté : enregistrement de l'article en cours…");
      saveProduct(event);
    });

    productForm?.addEventListener("submit", event => {
      event.preventDefault();
      saveProduct(event);
    });


    try {
      await show();
    } catch (err) {
      say("Accès réservé à un compte administrateur. Connecte-toi depuis le site puis recharge cette page.");
    }

    document.getElementById("find-qc")?.addEventListener("click",findQC);

    document.getElementById("qc-local-image")?.addEventListener("change", async event => {
      const file = event.target.files?.[0];
      const form = document.getElementById("product-form");
      const grid = document.getElementById("qc-photo-grid");
      const message = document.getElementById("qc-message");
      if (!file) return;
      if (!form || !grid) { if (message) message.textContent = "Formulaire QC introuvable. Recharge la page."; return; }
      if (!["image/jpeg","image/png","image/webp","image/gif"].includes(file.type)) {
        if (message) message.textContent = "Format non accepté. Choisis JPG, PNG, WEBP ou GIF."; event.target.value = ""; return;
      }
      if (file.size > 15 * 1024 * 1024) {
        if (message) message.textContent = "Photo trop lourde. La limite est de 15 Mo."; event.target.value = ""; return;
      }
      const localPreview = URL.createObjectURL(file);
      const button = document.createElement("button");
      button.type = "button"; button.className = "qc-photo-option"; button.disabled = true;
      const image = document.createElement("img"); image.alt = "Aperçu de la photo QC"; image.loading = "lazy"; image.src = localPreview;
      const caption = document.createElement("span"); caption.textContent = "Envoi en cours…";
      button.append(image, caption); grid.appendChild(button); event.target.disabled = true;
      if (message) message.textContent = "Aperçu affiché. Envoi de la photo au serveur…";
      try {
        const uploadData = new FormData(); uploadData.append("image", file, file.name);
        const result = await api("/api/upload", {method:"POST", body:uploadData});
        const photoUrl = result?.url;
        if (typeof photoUrl !== "string" || !photoUrl.trim()) throw new Error("Le serveur n’a pas renvoyé le lien de la photo.");
        button.dataset.qcPhoto = photoUrl; image.src = photoUrl;
        image.addEventListener("load", () => URL.revokeObjectURL(localPreview), {once:true});
        image.addEventListener("error", () => { image.src = localPreview; if (message) message.textContent = "Photo envoyée, mais l’aperçu serveur ne charge pas. Vérifie le stockage des fichiers sur Render."; }, {once:true});
        button.disabled = false; caption.textContent = "Cliquer pour choisir comme image principale";
        button.addEventListener("click", () => {
          form.elements.image.value = photoUrl; renderMainImagePreview(form);
          const urls = [...grid.querySelectorAll("[data-qc-photo]")].map(el => el.dataset.qcPhoto);
          if (form.elements.qc_images) form.elements.qc_images.value = urls.join("\n");
          grid.querySelectorAll(".qc-photo-option").forEach(el => el.classList.remove("selected")); button.classList.add("selected");
          const selection = document.getElementById("qc-selection-message"); if (selection) selection.textContent = "Photo principale sélectionnée.";
        });
        const urls = [...grid.querySelectorAll("[data-qc-photo]")].map(el => el.dataset.qcPhoto);
        if (form.elements.qc_images) form.elements.qc_images.value = urls.join("\n");
        if (message) message.textContent = "Photo ajoutée ! Elle est visible dans la galerie QC. Clique dessus pour la choisir.";
      } catch (error) {
        button.remove(); URL.revokeObjectURL(localPreview); if (message) message.textContent = "Échec de l’envoi : " + error.message;
      } finally { event.target.disabled = false; event.target.value = ""; }
    });

    const faqForm = document.getElementById("faq-form");
    faqForm?.addEventListener("submit",async e => {
      e.preventDefault();
      const form = e.currentTarget;
      const id = form.elements.id.value;
      const payload = {
        question:form.elements.question.value.trim(),
        answer:form.elements.answer.value.trim(),
        position:Number(form.elements.position.value) || 0
      };
      try {
        await api(id ? "/api/admin/faq/" + encodeURIComponent(id) : "/api/admin/faq",{
          method:id ? "PUT" : "POST",
          body:JSON.stringify(payload)
        });
        form.reset();
        form.elements.id.value = "";
        document.getElementById("faq-submit").textContent = "Ajouter la question";
        document.getElementById("faq-cancel").hidden = true;
        await loadFaq();
        say(id ? "Question modifiée." : "Question ajoutée et publiée.");
      } catch (e) { say(e.message); }
    });
    document.getElementById("faq-cancel")?.addEventListener("click",() => {
      faqForm?.reset();
      if (faqForm?.elements.id) faqForm.elements.id.value = "";
      document.getElementById("faq-submit").textContent = "Ajouter la question";
      document.getElementById("faq-cancel").hidden = true;
    });

    document.getElementById("add-agent")?.addEventListener("click",async () => {
      try {
        const name = document.getElementById("new-agent")?.value.trim();
        const url_template = document.getElementById("new-agent-template")?.value.trim();
        const coupon_url = document.getElementById("new-agent-coupon")?.value.trim();

        await api("/api/agents",{
          method:"POST",
          body:JSON.stringify({name,url_template,coupon_url})
        });

        document.getElementById("new-agent").value = "";
        document.getElementById("new-agent-template").value = "";
        document.getElementById("new-agent-coupon").value = "";

        await loadAgents();
        say("Agent ajouté.");
      } catch (e) {
        say(e.message);
      }
    });

    const sellerForm = document.getElementById("seller-form");
    sellerForm?.addEventListener("submit", async event => {
      event.preventDefault();
      const form = event.currentTarget;
      const id = form.elements.id.value;
      const payload = {
        name: form.elements.name.value.trim(),
        image: form.elements.image.value.trim(),
        description: form.elements.description.value.trim(),
        position: Number(form.elements.position.value) || 0,
        featured: form.elements.featured.checked
      };
      try {
        await api(id ? "/api/admin/sellers/" + encodeURIComponent(id) : "/api/admin/sellers", {
          method: id ? "PUT" : "POST", body: JSON.stringify(payload)
        });
        form.reset();
        form.elements.id.value = "";
        document.getElementById("seller-submit").textContent = "Ajouter le vendeur";
        document.getElementById("seller-cancel").hidden = true;
        await loadSellers();
        say(id ? "Vendeur modifié." : "Vendeur ajouté.");
      } catch (error) { say(error.message); }
    });
    document.getElementById("seller-cancel")?.addEventListener("click", () => {
      sellerForm?.reset();
      if (sellerForm?.elements.id) sellerForm.elements.id.value = "";
      document.getElementById("seller-submit").textContent = "Ajouter le vendeur";
      document.getElementById("seller-cancel").hidden = true;
    });

    document.getElementById("logout")?.addEventListener("click",async () => {
      try {
        await api("/api/user/logout",{method:"POST"});
        location.reload();
      } catch (e) {
        say(e.message);
      }
    });
  }

  async function converter() {
    const button = document.getElementById("convert");
    if (!button) return;

    button.onclick = () => {
      const value = document.getElementById("url").value.trim();
      const output = document.getElementById("converted");

      if (!/^https?:\/\//i.test(value)) {
        output.hidden = false;
        output.textContent = "Entre un lien valide commençant par https://";
        return;
      }

      output.hidden = false;
      output.textContent = "Lien vérifié : " + value;
    };
  }

  setupTheme();

  document.addEventListener("click", async event => {
    const button = event.target.closest("[data-favorite-id]");
    if (!button) return;
    event.preventDefault();
    event.stopPropagation();
    const id = Number(button.dataset.favoriteId);
    button.disabled = true;
    try {
      const active = button.getAttribute("aria-pressed") === "true";
      await api("/api/favorites/" + id, { method: active ? "DELETE" : "POST" });
      if (active) favoriteIdsCache = favoriteIdsCache.filter(value => Number(value) !== id);
      else if (!favoriteIdsCache.includes(id)) favoriteIdsCache.push(id);
      button.textContent = active ? "♡" : "♥";
      button.setAttribute("aria-pressed", active ? "false" : "true");
      button.setAttribute("aria-label", active ? "Ajouter aux favoris" : "Retirer des favoris");
      if (location.pathname.endsWith("favoris.html")) await favorites();
    } catch (error) {
      alert(error.message || "Connecte-toi pour gérer tes favoris.");
    } finally { button.disabled = false; }
  });

  return {home,list,catalog,product,admin,converter,favorites,sellers};
})();