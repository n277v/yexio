const Yexio = (() => {
  const CATS = [
    "Pull", "Chaussure", "T-shirt", "Short", "Pantalon",
    "Casquette", "Montre", "Électronique", "Doudoune",
    "Veste", "Accessoire", "Autre"
  ];

  let currentCurrency = localStorage.getItem("yexio_currency") || "EUR";
  let currencyRates = { CNY: 1, EUR: 0.13, USD: 0.14 };
  let currencyPromise = null;

  async function initCurrency() {
    const select = document.getElementById("currency-select");

    if (select) {
      select.value = currentCurrency;
      select.onchange = () => {
        currentCurrency = select.value;
        localStorage.setItem("yexio_currency", currentCurrency);
        location.reload();
      };
    }

    if (!currencyPromise) {
      currencyPromise = (async () => {
        try {
          const response = await fetch(
            "https://api.frankfurter.app/latest?from=CNY&to=EUR,USD"
          );

          if (!response.ok) throw new Error("Taux indisponibles");

          const data = await response.json();

          currencyRates = {
            CNY: 1,
            EUR: data.rates.EUR,
            USD: data.rates.USD
          };
        } catch {
          console.warn(
            "Taux de change indisponibles : utilisation des taux de secours."
          );
        }
      })();
    }

    await currencyPromise;
  }

  function displayPrice(value) {
    if (value === null || value === undefined || value === "") {
      return "Prix non renseigné";
    }

    const normalized = String(value)
      .replace(",", ".")
      .replace(/[^\d.-]/g, "");

    const amount = Number(normalized);

    if (!Number.isFinite(amount)) return String(value);

    const converted = amount * (currencyRates[currentCurrency] || 1);

    return new Intl.NumberFormat("fr-FR", {
      style: "currency",
      currency: currentCurrency
    }).format(converted);
  }

  function formatPrice(value) {
    if (value === null || value === undefined || value === "") return "";

    const amount = Number(
      String(value).replace(",", ".").replace(/[^\d.-]/g, "")
    );

    return Number.isFinite(amount) ? String(amount) : "";
  }

  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  }[c]));

  async function api(url, opts = {}) {
    const r = await fetch(url, {
      ...opts,
      headers: {
        ...(opts.body instanceof FormData
          ? {}
          : { "Content-Type": "application/json" }),
        ...(opts.headers || {})
      }
    });

    const d = await r.json().catch(() => ({
      error: "Réponse serveur invalide."
    }));

    if (!r.ok) throw new Error(d.error || "Erreur serveur.");

    return d;
  }

  async function getAgents() {
    return api("/api/agents");
  }

  function selectedAgent() {
    try {
      return JSON.parse(localStorage.getItem("yexio_agent") || "null");
    } catch {
      return null;
    }
  }

  function convertUrl(productUrl, agent) {
    let parsed;

    try {
      parsed = new URL(productUrl);
    } catch {
      throw new Error("Lien Weidian invalide.");
    }

    if (
      parsed.protocol !== "https:" ||
      !/(^|\.)weidian\.com$/i.test(parsed.hostname)
    ) {
      throw new Error("Entre un lien Weidian HTTPS valide.");
    }

    const id = parsed.searchParams.get("itemID");

    if (!id) {
      throw new Error("Le numéro itemID est absent du lien Weidian.");
    }

    if (
      !agent ||
      !agent.url_template ||
      !agent.url_template.includes("{id}")
    ) {
      throw new Error("Le modèle de conversion de cet agent est incomplet.");
    }

    return agent.url_template.replaceAll(
      "{id}",
      encodeURIComponent(id)
    );
  }

  function couponLink(agent) {
    if (!agent?.coupon_url) return "";

    try {
      const u = new URL(agent.coupon_url);

      if (u.protocol !== "https:") return "";

      return `
        <p>
          <a href="${esc(u.href)}" target="_blank" rel="noopener noreferrer">
            Voir le coupon de ${esc(agent.name)}
          </a>
        </p>
      `;
    } catch {
      return "";
    }
  }

  const card = p => `
    <a class="card product-card" href="produit.html?id=${encodeURIComponent(p.id)}">
      ${
        p.image
          ? `<img src="${esc(p.image)}" alt="${esc(p.title)}">`
          : '<div class="card-art"><span>Y</span></div>'
      }
      <div class="card-body">
        <div class="card-meta">${esc(p.category)}</div>
        <h3>${esc(p.title)}</h3>
        <p>${esc(p.description || "Découvre cet article.")}</p>
        <div class="card-bottom">
          <b>${esc(displayPrice(p.price))}</b>
        </div>
      </div>
    </a>
  `;

  async function products() {
    return api("/api/products");
  }

  async function home() {
    await initCurrency();

    try {
      const [items, agents] = await Promise.all([
        products(),
        getAgents()
      ]);

      const popular = document.getElementById("popular-list");
      const newest = document.getElementById("new-list");

      if (popular) {
        popular.innerHTML =
          items.slice(0, 3).map(card).join("") ||
          '<p class="empty">Le catalogue arrive bientôt.</p>';
      }

      if (newest) {
        newest.innerHTML =
          [...items].reverse().slice(0, 3).map(card).join("") ||
          '<p class="empty">Aucun article pour le moment.</p>';
      }

      const screen = document.getElementById("agent-screen");
      const label = document.getElementById("agent-label");
      const chosen = selectedAgent();

      const current =
        chosen && agents.find(a => String(a.id) === String(chosen.id));

      if (label) {
        label.textContent = current
          ? "Agent : " + current.name
          : "Agent : —";
      }

      if (screen) {
        if (!current) {
          screen.classList.add("show");

          screen.innerHTML = `
            <div class="panel">
              <h2>Choisis ton agent</h2>
              <p class="muted">
                Sélectionne l'agent que tu souhaites utiliser.
              </p>
              <div class="agent-options">
                ${agents.map(a => `
                  <button
                    class="btn agent-choice"
                    type="button"
                    data-id="${esc(a.id)}"
                  >
                    ${esc(a.name)}
                  </button>
                `).join("")}
              </div>
              ${agents.length
                ? ""
                : '<p class="muted">Aucun agent disponible pour le moment.</p>'}
            </div>
          `;

          screen.querySelectorAll("[data-id]").forEach(b => {
            b.onclick = () => {
              const agent = agents.find(
                a => String(a.id) === b.dataset.id
              );

              if (!agent) return;

              localStorage.setItem("yexio_agent", JSON.stringify(agent));
              screen.classList.remove("show");

              if (label) {
                label.textContent = "Agent : " + agent.name;
              }
            };
          });
        } else {
          screen.classList.remove("show");
        }
      }

      const search = document.getElementById("search");

      if (search && popular) {
        search.oninput = () => {
          const q = search.value.toLowerCase();

          popular.innerHTML = items.filter(p =>
            (
              p.title + " " + p.description + " " + p.category
            ).toLowerCase().includes(q)
          ).map(card).join("") ||
            '<p class="empty">Aucun résultat.</p>';
        };
      }
    } catch (e) {
      document.getElementById("popular-list")?.insertAdjacentHTML(
        "beforeend",
        `<p class="empty">${esc(e.message)}</p>`
      );
    }
  }

  async function list(type) {
    await initCurrency();

    const target = document.getElementById("page-list");
    if (!target) return;

    try {
      const all = await products();
      const items = type === "new" ? [...all].reverse() : all;

      target.innerHTML = type === "outfits"
        ? '<p class="empty">La galerie Outfits sera ajoutée dans une prochaine version.</p>'
        : items.map(card).join("") ||
          '<p class="empty">Aucun article pour le moment.</p>';
    } catch (e) {
      target.textContent = e.message;
    }
  }

  async function catalog() {
    await initCurrency();

    const target = document.getElementById("page-list");
    const filter = document.getElementById("category-filter");
    const search = document.getElementById("catalog-search");

    if (!target) return;

    try {
      const [all, cats] = await Promise.all([
        products(),
        api("/api/categories")
      ]);

      if (filter) {
        filter.innerHTML =
          '<option value="">Toutes les catégories</option>' +
          cats.map(c => `
            <option value="${esc(c)}">${esc(c)}</option>
          `).join("");
      }

      const draw = () => {
        const q = (search?.value || "").toLowerCase();
        const c = filter?.value || "";

        const arr = all.filter(p =>
          (!c || p.category === c) &&
          (p.title + " " + p.description).toLowerCase().includes(q)
        );

        target.innerHTML = arr.map(card).join("") ||
          '<p class="empty">Aucun résultat.</p>';
      };

      if (filter) filter.onchange = draw;
      if (search) search.oninput = draw;

      draw();
    } catch (e) {
      target.textContent = e.message;
    }
  }
    async function product() {
    await initCurrency();

    const id = new URLSearchParams(location.search).get("id");
    const root = document.getElementById("product-detail");

    if (!root) return;

    try {
      const p = await api("/api/products/" + encodeURIComponent(id));
      const agents = await getAgents();
      const chosen = selectedAgent();

      const agent =
        chosen && agents.find(a => String(a.id) === String(chosen.id));

      const weightText = p.weight_g
        ? `${esc(p.weight_g)} g${
            p.weight_source === "measured"
              ? " (mesuré)"
              : p.weight_source === "estimated"
                ? " (estimé)"
                : ""
          }`
        : "Non renseigné";

      root.innerHTML = `
        <div class="product-detail">
          ${
            p.image
              ? `<img class="product-main-image" src="${esc(p.image)}" alt="${esc(p.title)}">`
              : '<div class="card-art"><span>Y</span></div>'
          }

          <div>
            <p class="eyebrow">${esc(p.category)}</p>
            <h1>${esc(p.title)}</h1>
            <h2>${esc(displayPrice(p.price))}</h2>
            <p><b>Poids :</b> ${weightText}</p>
            <p>${esc(p.description)}</p>

            <p id="chosen-agent-label">
              <b>Agent sélectionné :</b> ${esc(agent?.name || "Aucun")}
            </p>

            ${couponLink(agent)}

            <div class="product-actions">
              <button class="btn" id="buy-agent" type="button">
                Acheter chez ${esc(agent?.name || "mon agent")}
              </button>
              <a class="btn btn-secondary" href="convertisseur.html">
                Convertir un autre lien
              </a>
            </div>

            <p id="buy-message" aria-live="polite"></p>
          </div>
        </div>

        <section class="section">
          <h2>Photos QC</h2>
          <div class="qc-grid">
            ${
              (p.qc_images || []).map(u => `
                <img src="${esc(u)}" alt="Photo QC">
              `).join("") ||
              '<p class="muted">Aucune photo QC pour le moment.</p>'
            }
          </div>
        </section>

        <section class="section">
          <h2>Avis des visiteurs</h2>
          <div class="review-list">
            ${
              (p.reviews || []).map(r => `
                <article class="panel">
                  <b>${esc(r.author)}</b> · ${"★".repeat(r.rating)}
                  <p>${esc(r.comment)}</p>
                </article>
              `).join("") ||
              '<p class="muted">Pas encore d’avis validé.</p>'
            }
          </div>
        </section>

        <section class="section">
          <h2>Donner ton avis</h2>

          <div class="panel" id="account-panel">
            <p id="account-status">
              Connecte-toi ou crée un compte pour publier un avis.
            </p>

            <form id="account-form">
              <label>
                Pseudo
                <input
                  name="username"
                  minlength="3"
                  maxlength="24"
                  required
                  autocomplete="username"
                >
              </label>

              <label>
                Mot de passe
                <input
                  name="password"
                  type="password"
                  minlength="8"
                  required
                  autocomplete="current-password"
                >
              </label>

              <button class="btn" type="submit">Se connecter</button>

              <button
                class="btn btn-secondary"
                type="button"
                id="register-button"
              >
                Créer un compte
              </button>

              <button
                class="btn btn-secondary"
                type="button"
                id="user-logout"
                hidden
              >
                Se déconnecter
              </button>

              <p id="account-message" aria-live="polite"></p>
            </form>
          </div>

          <form id="review-form" class="panel" hidden>
            <label>
              Note
              <select name="rating">
                <option value="5">5 étoiles</option>
                <option value="4">4 étoiles</option>
                <option value="3">3 étoiles</option>
                <option value="2">2 étoiles</option>
                <option value="1">1 étoile</option>
              </select>
            </label>

            <label>
              Commentaire
              <textarea name="comment" minlength="3" maxlength="1000" required></textarea>
            </label>

            <p class="muted">
              Les avis sont vérifiés avant leur publication.
            </p>

            <button class="btn">Envoyer l’avis</button>
            <p id="review-message" aria-live="polite"></p>
          </form>
        </section>
      `;

      document.getElementById("buy-agent").onclick = () => {
        const message = document.getElementById("buy-message");

        try {
          const current = selectedAgent();

          const active =
            current && agents.find(a => String(a.id) === String(current.id));

          if (!active) {
            throw new Error("Choisis d'abord un agent sur la page d'accueil.");
          }

          if (!p.product_url) {
            throw new Error("Le lien Weidian de ce produit n'est pas renseigné.");
          }

          const converted = convertUrl(p.product_url, active);
          window.open(converted, "_blank", "noopener");
        } catch (e) {
          message.textContent = e.message;
        }
      };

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

          accountForm.querySelector('button[type="submit"]').hidden = true;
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
            method: "POST",
            body: JSON.stringify({
              username: accountForm.username.value,
              password: accountForm.password.value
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
            method: "POST",
            body: JSON.stringify({
              username: accountForm.username.value,
              password: accountForm.password.value
            })
          });

          accountMessage.textContent = "Compte créé !";
          await refreshAccount();
        } catch (err) {
          accountMessage.textContent = err.message;
        }
      };

      document.getElementById("user-logout").onclick = async () => {
        await api("/api/user/logout", { method: "POST" });
        location.reload();
      };

      await refreshAccount();

      reviewForm.onsubmit = async e => {
        e.preventDefault();

        const b = Object.fromEntries(new FormData(e.target).entries());
        b.product_id = id;

        try {
          const d = await api("/api/reviews", {
            method: "POST",
            body: JSON.stringify(b)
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

  function collectImageUrls(data) {
    const urls = new Set();
    const seen = new Set();

    function add(item) {
      if (typeof item === "string") {
        if (/^https:\/\//i.test(item)) urls.add(item);
        return;
      }

      if (!item || typeof item !== "object") return;

      if (Array.isArray(item)) {
        item.forEach(add);
        return;
      }

      for (const key of [
        "url", "image", "src", "photo", "original_url", "thumbnail"
      ]) {
        if (
          typeof item[key] === "string" &&
          /^https:\/\//i.test(item[key])
        ) {
          urls.add(item[key]);
        }
      }
    }

    if (Array.isArray(data?.listing_photos)) {
      data.listing_photos.forEach(add);
    }

    if (Array.isArray(data?.batches)) {
      data.batches.forEach(batch => {
        if (Array.isArray(batch?.photos)) {
          batch.photos.forEach(add);
        }
      });
    }

    function walk(value) {
      if (!value || typeof value !== "object" || seen.has(value)) return;

      seen.add(value);

      if (Array.isArray(value)) {
        value.forEach(item => {
          add(item);
          if (item && typeof item === "object") walk(item);
        });
        return;
      }

      for (const [key, val] of Object.entries(value)) {
        if (
          typeof val === "string" &&
          /^(image|images|photo|photos|url|src|picture|pictures|qc|original_url|thumbnail)/i.test(key)
        ) {
          if (/^https:\/\//i.test(val)) urls.add(val);
        } else if (val && typeof val === "object") {
          walk(val);
        }
      }
    }

    walk(data);

    return [...urls].slice(0, 30);
  }

  async function admin() {
    await initCurrency();

    const login = document.getElementById("login-form");
    const editor = document.getElementById("admin-editor");
    const msg = document.getElementById("admin-message");

    const say = t => {
      if (msg) msg.textContent = t;
    };

    async function show() {
      await api("/api/admin/check");

      if (login) login.hidden = true;
      if (editor) editor.hidden = false;

      await loadAgents();
      await loadProducts();
      await loadReviews();
    }

    async function loadAgents() {
      const agents = await getAgents();
      const list = document.getElementById("agent-list");

      if (!list) return;

      list.innerHTML = agents.map(a => `
        <li>
          <b>${esc(a.name)}</b>
          <small>${esc(a.url_template)}</small>
          ${
            a.coupon_url
              ? `<small><a href="${esc(a.coupon_url)}" target="_blank" rel="noopener noreferrer">Lien du coupon</a></small>`
              : "<small>Aucun coupon renseigné</small>"
          }
          <button type="button" data-edit-agent="${esc(a.id)}">Modifier</button>
          <button type="button" data-delete-agent="${esc(a.id)}">Supprimer</button>
        </li>
      `).join("") || "<li>Aucun agent ajouté.</li>";

      list.querySelectorAll("[data-edit-agent]").forEach(b => {
        b.onclick = () => {
          const a = agents.find(
            x => String(x.id) === b.dataset.editAgent
          );

          if (!a) return;

          document.getElementById("new-agent").value = a.name;
          document.getElementById("new-agent-template").value = a.url_template;

          const couponField =
            document.getElementById("new-agent-coupon");

          if (couponField) {
            couponField.value = a.coupon_url || "";
          }

          document.getElementById("add-agent").dataset.editId = a.id;
          document.getElementById("add-agent").textContent =
            "Enregistrer les modifications";

          window.scrollTo({ top: 0, behavior: "smooth" });
        };
      });

      list.querySelectorAll("[data-delete-agent]").forEach(b => {
        b.onclick = async () => {
          if (!confirm("Supprimer cet agent ?")) return;

          try {
            await api(
              "/api/agents/" + b.dataset.deleteAgent,
              { method: "DELETE" }
            );

            await loadAgents();
            say("Agent supprimé.");
          } catch (e) {
            say(e.message);
          }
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
          <button type="button" data-edit="${esc(p.id)}">Modifier</button>
          <button type="button" data-delete="${esc(p.id)}">Supprimer</button>
        </li>
      `).join("") || "Aucun produit.";

      target.querySelectorAll("[data-delete]").forEach(b => {
        b.onclick = async () => {
          if (!confirm("Supprimer cet article ?")) return;

          try {
            await api(
              "/api/products/" + b.dataset.delete,
              { method: "DELETE" }
            );

            await loadProducts();
          } catch (e) {
            say(e.message);
          }
        };
      });

      target.querySelectorAll("[data-edit]").forEach(b => {
        b.onclick = async () => {
          try {
            const p = await api("/api/products/" + b.dataset.edit);
            const f = document.getElementById("product-form");

            ["title", "category", "price", "product_url", "image", "description"].forEach(k => {
              if (f.elements[k]) f.elements[k].value = p[k] || "";
            });

            if (f.elements.weight) {
              f.elements.weight.value = p.weight_g ?? "";
            }

            if (f.elements.weight_source) {
              f.elements.weight_source.value = p.weight_source || "manual";
            }

            f.elements.id.value = p.id;
            f.elements.qc_images.value = (p.qc_images || []).join("\n");

            window.scrollTo({ top: 0, behavior: "smooth" });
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
          ${esc(r.author)} · ${esc(r.rating)}/5 — ${esc(r.comment)}
          [${esc(r.status)}]
          ${
            r.status === "pending"
              ? `
                <button type="button" data-review="${esc(r.id)}" data-status="approved">Valider</button>
                <button type="button" data-review="${esc(r.id)}" data-status="rejected">Refuser</button>
              `
              : ""
          }
        </li>
      `).join("") || "Aucun avis.";

      target.querySelectorAll("[data-review]").forEach(b => {
        b.onclick = async () => {
          try {
            await api(
              "/api/admin/reviews/" + b.dataset.review,
              {
                method: "PATCH",
                body: JSON.stringify({ status: b.dataset.status })
              }
            );

            await loadReviews();
          } catch (e) {
            say(e.message);
          }
        };
      });
    }
        // Import d'une fiche produit ChinaGrails.
    // Les données sont ajoutées au formulaire, sans sauvegarde automatique.
    function setupChinaGrailsImport() {
      const form = document.getElementById("product-form");

      if (
        !form ||
        document.getElementById("chinagrails-import-panel")
      ) {
        return;
      }

      const panel = document.createElement("section");
      panel.id = "chinagrails-import-panel";
      panel.className = "panel";
      panel.style.cssText =
        "margin:20px 0;padding:20px;border:1px solid #444;border-radius:12px";

      panel.innerHTML = `
        <h2>Import automatique ChinaGrails</h2>
        <p class="muted">
          Colle le lien d'une fiche produit. Les informations trouvées
          seront ajoutées au formulaire sans publier le produit.
        </p>
        <label for="chinagrails-product-url">
          Lien de la fiche ChinaGrails
        </label>
        <input
          id="chinagrails-product-url"
          type="url"
          placeholder="https://chinagrails.com/..."
          style="width:100%;margin:8px 0"
        >
        <button class="btn" type="button" id="chinagrails-import-button">
          Récupérer les informations
        </button>
        <p id="chinagrails-import-status" aria-live="polite"></p>
      `;

      form.parentNode.insertBefore(panel, form);

      const input = panel.querySelector("#chinagrails-product-url");
      const button = panel.querySelector("#chinagrails-import-button");
      const status = panel.querySelector("#chinagrails-import-status");

      button.onclick = async () => {
        const url = input.value.trim();

        if (!url) {
          status.textContent = "Colle d'abord le lien ChinaGrails.";
          return;
        }

        let parsed;

        try {
          parsed = new URL(url);
        } catch {
          status.textContent = "Le lien saisi n'est pas valide.";
          return;
        }

        if (
          parsed.protocol !== "https:" ||
          !/(^|\.)chinagrails\.com$/i.test(parsed.hostname)
        ) {
          status.textContent =
            "Entre un lien HTTPS provenant de chinagrails.com.";
          return;
        }

        button.disabled = true;
        button.textContent = "Récupération...";
        status.textContent = "Lecture de la fiche ChinaGrails...";

        try {
          const data = await api(
            "/api/chinagrails-import?url=" + encodeURIComponent(url)
          );

          const p = data.product || data;

          if (
            !p ||
            (
              !p.title &&
              !p.image &&
              !p.price &&
              !p.description &&
              !(p.qc_images || []).length
            )
          ) {
            throw new Error(
              data.message ||
              "Aucune information produit exploitable n'a été trouvée."
            );
          }

          if (p.title && form.elements.title) {
            form.elements.title.value = String(p.title).slice(0, 120);
          }

          if (p.category && form.elements.category) {
            form.elements.category.value =
              CATS.includes(p.category) ? p.category : "Autre";
          }

          if (
            p.price !== null &&
            p.price !== undefined &&
            p.price !== "" &&
            form.elements.price
          ) {
            form.elements.price.value = formatPrice(p.price);
          }

          if (p.image && form.elements.image) {
            form.elements.image.value = p.image;
          }

          if (p.description && form.elements.description) {
            form.elements.description.value = p.description;
          }

          if (form.elements.product_url) {
            form.elements.product_url.value = p.product_url || url;
          }

          if (
            Array.isArray(p.qc_images) &&
            form.elements.qc_images
          ) {
            const current = form.elements.qc_images.value
              .split(/\n/)
              .map(value => value.trim())
              .filter(Boolean);

            form.elements.qc_images.value = [
              ...new Set([...current, ...p.qc_images])
            ].join("\n");
          }

          // Le poids n'est rempli que si le serveur a trouvé une valeur.
          if (
            p.weight_g !== null &&
            p.weight_g !== undefined &&
            p.weight_g !== "" &&
            Number.isFinite(Number(p.weight_g)) &&
            Number(p.weight_g) > 0
          ) {
            if (form.elements.weight) {
              form.elements.weight.value = Number(p.weight_g);
            }

            if (form.elements.weight_source) {
              form.elements.weight_source.value =
                p.weight_source || "manual";
            }
          }

          const found = [
            p.title ? "nom" : null,
            p.price !== null && p.price !== undefined && p.price !== ""
              ? "prix"
              : null,
            p.image ? "image principale" : null,
            Array.isArray(p.qc_images) && p.qc_images.length
              ? `${p.qc_images.length} photo(s)`
              : null,
            p.description ? "description" : null,
            p.weight_g !== null &&
            p.weight_g !== undefined &&
            p.weight_g !== ""
              ? "poids"
              : null
          ].filter(Boolean);

          status.textContent = found.length
            ? "Informations récupérées : " +
              found.join(", ") +
              ". Vérifie le formulaire puis clique sur « Enregistrer le produit »."
            : "Fiche lue, mais aucune information produit exploitable n'a été trouvée.";
        } catch (e) {
          status.textContent = e.message;
        } finally {
          button.disabled = false;
          button.textContent = "Récupérer les informations";
        }
      };
    }

    // Import d'une boutique Weidian.
    function setupStoreImport() {
      const form = document.getElementById("product-form");

      if (
        !form ||
        document.getElementById("store-import-panel")
      ) {
        return;
      }

      const panel = document.createElement("section");
      panel.id = "store-import-panel";
      panel.className = "panel";
      panel.style.cssText =
        "margin:20px 0;padding:20px;border:1px solid #444;border-radius:12px";

      panel.innerHTML = `
        <h2>Import automatique Weidian</h2>
        <p class="muted">
          Colle le lien de ta boutique. Jusqu'à 50 produits seront recherchés.
        </p>
        <label for="store-import-url">Lien de la boutique Weidian</label>
        <input
          id="store-import-url"
          type="url"
          placeholder="https://weidian.com/?userid=..."
          style="width:100%;margin:8px 0"
        >
        <button class="btn" type="button" id="store-import-button">
          Récupérer les produits
        </button>
        <p id="store-import-status" aria-live="polite"></p>
        <div id="store-import-results"></div>
      `;

      form.parentNode.insertBefore(panel, form);

      const input = panel.querySelector("#store-import-url");
      const button = panel.querySelector("#store-import-button");
      const status = panel.querySelector("#store-import-status");
      const results = panel.querySelector("#store-import-results");

      button.onclick = async () => {
        const url = input.value.trim();

        if (!url) {
          status.textContent =
            "Colle d'abord le lien de ta boutique.";
          return;
        }

        button.disabled = true;
        button.textContent = "Récupération en cours...";
        status.textContent =
          "Recherche des produits, images, QC, prix et poids...";
        results.innerHTML = "";

        try {
          const data = await api(
            "/api/store-products?url=" + encodeURIComponent(url)
          );

          if (!data.products?.length) {
            status.textContent = "Aucun produit récupéré.";
            return;
          }

          status.textContent =
            data.count +
            " produit(s) récupéré(s). Vérifie les informations avant l'enregistrement.";

          results.innerHTML = data.products.map((p, index) => `
            <article
              class="panel store-import-item"
              data-index="${index}"
              style="margin-top:16px;padding:14px;border:1px solid #555;border-radius:10px"
            >
              <h3>Produit ${index + 1}</h3>

              ${
                p.image
                  ? `<img
                      src="${esc(p.image)}"
                      alt="Image produit"
                      style="width:110px;height:110px;object-fit:contain;border-radius:8px"
                    >`
                  : '<p class="muted">Image principale non trouvée</p>'
              }

              <label>
                Nom du produit
                <input
                  data-field="title"
                  value="${esc(p.title || "")}"
                  placeholder="Entre le nom du produit"
                  maxlength="120"
                  style="width:100%"
                >
              </label>

              <label>
                Catégorie
                <select data-field="category" style="width:100%">
                  ${CATS.map(c => `
                    <option
                      value="${esc(c)}"
                      ${c === (p.category || "Autre") ? "selected" : ""}
                    >${esc(c)}</option>
                  `).join("")}
                </select>
              </label>

              <label>
                Prix en yuans
                <input
                  data-field="price"
                  value="${esc(p.price || "")}"
                  placeholder="Prix"
                  inputmode="decimal"
                  style="width:100%"
                >
              </label>

              <label>
                Poids en grammes
                <input
                  data-field="weight_g"
                  value="${esc(p.weight_g ?? "")}"
                  placeholder="Poids"
                  type="number"
                  min="0"
                  step="0.1"
                  style="width:100%"
                >
              </label>

              <label>
                Image principale
                <input
                  data-field="image"
                  value="${esc(p.image || "")}"
                  placeholder="URL image"
                  style="width:100%"
                >
              </label>

              <label>
                Lien Weidian
                <input
                  data-field="product_url"
                  value="${esc(p.product_url || "")}"
                  readonly
                  style="width:100%"
                >
              </label>

              <label>
                Photos QC (une URL par ligne)
                <textarea
                  data-field="qc_images"
                  rows="3"
                  style="width:100%"
                >${esc((p.qc_images || []).join("\n"))}</textarea>
              </label>

              <input
                type="hidden"
                data-field="weight_source"
                value="${esc(p.weight_source || "")}"
              >

              <button
                class="btn"
                type="button"
                data-save-import="${index}"
              >
                Enregistrer cet article
              </button>

              <span
                data-save-status="${index}"
                aria-live="polite"
              ></span>
            </article>
          `).join("");

          results.querySelectorAll("[data-save-import]").forEach(saveButton => {
            saveButton.onclick = async () => {
              const item = saveButton.closest(".store-import-item");

              const get = name =>
                item.querySelector(`[data-field="${name}"]`);

              const title = get("title").value.trim();
              const category = get("category").value;

              const saveStatus = item.querySelector(
                `[data-save-status="${saveButton.dataset.saveImport}"]`
              );

              if (!title) {
                saveStatus.textContent =
                  " Ajoute un nom avant d'enregistrer.";
                return;
              }

              const qcImages = get("qc_images").value
                .split(/\n/)
                .map(x => x.trim())
                .filter(x => /^https:\/\//i.test(x));

              const weightRaw = get("weight_g").value;
              const weight =
                weightRaw === "" ? null : Number(weightRaw);

              const body = {
                title,
                category,
                price: formatPrice(get("price").value),
                weight_g:
                  Number.isFinite(weight) && weight > 0
                    ? weight
                    : null,
                weight_source: get("weight_source").value || "",
                image: get("image").value.trim(),
                product_url: get("product_url").value.trim(),
                qc_images: qcImages,
                description: ""
              };

              saveButton.disabled = true;
              saveButton.textContent = "Enregistrement...";

              try {
                await api("/api/products", {
                  method: "POST",
                  body: JSON.stringify(body)
                });

                saveButton.textContent = "Article enregistré";
                saveStatus.textContent = " ✓";

                await loadProducts();
              } catch (e) {
                saveButton.disabled = false;
                saveButton.textContent = "Réessayer";
                saveStatus.textContent = " " + e.message;
              }
            };
          });
        } catch (e) {
          status.textContent = e.message;
        } finally {
          button.disabled = false;
          button.textContent = "Récupérer les produits";
        }
      };
    }

    try {
      await show();
    } catch {
      say(
        "Accès réservé au premier compte créé. Connecte-toi avec ce compte sur le site."
      );
    }

    const form = document.getElementById("product-form");

    if (form) {
      form.onsubmit = async e => {
        e.preventDefault();

        const b = Object.fromEntries(new FormData(form).entries());

        b.qc_images = (b.qc_images || "")
          .split(/\n/)
          .map(x => x.trim())
          .filter(Boolean);

        const weightValue = form.elements.weight?.value;

        b.weight_g =
          weightValue === "" || weightValue === undefined
            ? null
            : Number(weightValue);

        b.weight_source =
          form.elements.weight_source?.value || "manual";

        b.price = formatPrice(b.price);

        const id = form.elements.id.value;

        delete b.id;
        delete b.weight;

        try {
          await api(
            id ? "/api/products/" + id : "/api/products",
            {
              method: id ? "PUT" : "POST",
              body: JSON.stringify(b)
            }
          );

          form.reset();
          form.elements.id.value = "";

          if (form.elements.weight_source) {
            form.elements.weight_source.value = "manual";
          }

          say("Article enregistré.");
          await loadProducts();
        } catch (err) {
          say(err.message);
        }
      };
    }

    const addAgent = document.getElementById("add-agent");

    if (addAgent) {
      addAgent.onclick = async () => {
        const name =
          document.getElementById("new-agent").value.trim();

        const url_template =
          document.getElementById("new-agent-template").value.trim();

        const coupon_url =
          document.getElementById("new-agent-coupon")?.value.trim() || "";

        const editId = addAgent.dataset.editId;

        try {
          await api(
            editId ? "/api/agents/" + editId : "/api/agents",
            {
              method: editId ? "PUT" : "POST",
              body: JSON.stringify({
                name,
                url_template,
                coupon_url
              })
            }
          );

          document.getElementById("new-agent").value = "";
          document.getElementById("new-agent-template").value = "";

          const couponField =
            document.getElementById("new-agent-coupon");

          if (couponField) couponField.value = "";

          delete addAgent.dataset.editId;
          addAgent.textContent = "Ajouter l'agent";

          say("Agent enregistré.");
          await loadAgents();
        } catch (e) {
          say(e.message);
        }
      };
    }

    document.getElementById("logout")?.addEventListener(
      "click",
      async () => {
        await api("/api/logout", { method: "POST" });
        location.reload();
      }
    );

    const qcButton = document.getElementById("fetch-qc");

    if (qcButton) {
      qcButton.onclick = async () => {
        const url = form.elements.product_url.value.trim();
        const output = document.getElementById("qc-result");

        if (!url) {
          output.textContent =
            "Ajoute d'abord le lien Weidian.";
          return;
        }

        output.textContent =
          "Recherche de l'image principale, des photos QC, du prix et du poids...";

        const results = await Promise.allSettled([
          api("/api/product-image?url=" + encodeURIComponent(url)),
          api("/api/qc?url=" + encodeURIComponent(url)),
          api("/api/lookup?url=" + encodeURIComponent(url))
        ]);

        const messages = [];

        if (results[0].status === "fulfilled") {
          const data = results[0].value;

          if (data.image && form.elements.image) {
            form.elements.image.value = data.image;
            messages.push("Image principale récupérée");
          } else {
            messages.push("Image principale non trouvée");
          }
        } else {
          messages.push(
            "Image principale : " + results[0].reason.message
          );
        }

        if (results[1].status === "fulfilled") {
          const images = collectImageUrls(results[1].value);

          if (images.length) {
            const field = form.elements.qc_images;

            const existing = field.value
              .split(/\n/)
              .map(x => x.trim())
              .filter(Boolean);

            field.value = [
              ...new Set([...existing, ...images])
            ].join("\n");

            messages.push(images.length + " photo(s) QC ajoutée(s)");
          } else {
            messages.push("Aucune photo QC reconnue");
          }
        } else {
          messages.push(
            "Photos QC : " + results[1].reason.message
          );
        }

        if (results[2].status === "fulfilled") {
          const data = results[2].value;

          if (
            data.price !== null &&
            data.price !== undefined &&
            data.price !== ""
          ) {
            form.elements.price.value = formatPrice(data.price);
            messages.push("Prix récupéré en yuans");
          } else {
            messages.push("Prix non trouvé");
          }

          if (
            data.weight_g !== null &&
            data.weight_g !== undefined &&
            Number(data.weight_g) > 0
          ) {
            if (form.elements.weight) {
              form.elements.weight.value = data.weight_g;
            }

            if (form.elements.weight_source) {
              form.elements.weight_source.value =
                data.weight_source || "estimated";
            }

            messages.push("Poids récupéré : " + data.weight_g + " g");
          } else {
            messages.push("Poids non trouvé");
          }
        } else {
          messages.push(
            "Prix/poids : " + results[2].reason.message
          );
        }

        output.textContent = messages.join(" · ");
      };
    }

    setupStoreImport();
    setupChinaGrailsImport();
  }

  async function converter() {
    await initCurrency();

    const button = document.getElementById("convert");

    if (!button) return;

    const output = document.getElementById("converted");
    const input = document.getElementById("url");
    const agentSelect = document.getElementById("converter-agent");

    try {
      const agents = await getAgents();

      if (agentSelect) {
        agentSelect.innerHTML = agents.map(a => `
          <option value="${esc(a.id)}">${esc(a.name)}</option>
        `).join("");
      }
    } catch (e) {
      if (output) {
        output.hidden = false;
        output.textContent = e.message;
      }
    }

    button.onclick = async () => {
      try {
        const agents = await getAgents();
        const chosen = selectedAgent();

        const agent = agentSelect
          ? agents.find(a => String(a.id) === agentSelect.value)
          : chosen && agents.find(
              a => String(a.id) === String(chosen.id)
            );

        if (!agent) {
          throw new Error(
            "Choisis un agent sur la page d'accueil ou dans la liste."
          );
        }

        const converted = convertUrl(input.value.trim(), agent);

        output.hidden = false;

        output.innerHTML = `
          <p><b>Lien converti pour ${esc(agent.name)} :</b></p>
          <a href="${esc(converted)}" target="_blank" rel="noopener noreferrer">
            ${esc(converted)}
          </a>
          ${couponLink(agent)}
          <p>
            <button class="btn" type="button" id="copy-converted">
              Copier le lien
            </button>
          </p>
        `;

        document.getElementById("copy-converted").onclick = async () => {
          try {
            await navigator.clipboard.writeText(converted);

            document.getElementById("copy-converted").textContent =
              "Copié !";
          } catch {
            document.getElementById("copy-converted").textContent =
              "Copie impossible sur cet appareil.";
          }
        };
      } catch (e) {
        output.hidden = false;
        output.textContent = e.message;
      }
    };
  }

  return {
    home,
    list,
    catalog,
    product,
    admin,
    converter
  };
})();
