
const Yexio = (() => {
  const CATS = ["Pull","Chaussure","T-shirt","Short","Pantalon","Casquette","Montre","Électronique","Doudoune","Veste","Accessoire","Autre"];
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
    if (!r.ok) throw new Error(d.error || "Erreur serveur.");
    return d;
  }

  async function getAgents() {
    agentsCache = await api("/api/agents");
    return agentsCache;
  }

  function selectedAgent() {
    const saved = localStorage.getItem("yexio_agent");
    return agentsCache.find(a => String(a.id) === saved || a.name === saved) || null;
  }

  function productLink(p) {
    const agent = selectedAgent() ||
      agentsCache.find(a => a.name === p.agent);

    if (!agent?.url_template || !p.product_url) return p.product_url || "";

    const match = p.product_url.match(/(?:item\.html\?id=|\/item\/|\/product\/|weidian\.com\/item\.html\?itemID=)(\d+)/i)
      || p.product_url.match(/(\d{6,})/);

    if (!match) return p.product_url;

    return agent.url_template.replace("{id}", match[1]);
  }

  const card = p => `
    <a class="card product-card" href="produit.html?id=${encodeURIComponent(p.id)}">
      ${p.image
        ? `<img src="${esc(p.image)}" alt="${esc(p.title)}">`
        : '<div class="card-art"><span>Y</span></div>'}
      <div class="card-body">
        <div class="card-meta">${esc(p.category)}</div>
        <h3>${esc(p.title)}</h3>
        <p>${esc(p.description || "Découvre cet article.")}</p>
        <div class="card-bottom">
          <small>${esc(p.agent || "YEXIO")}</small>
          <b>${esc(p.price || "Voir la fiche")}</b>
        </div>
      </div>
    </a>`;

  async function products() {
    return api("/api/products");
  }

  // Inscription et connexion accessibles depuis l'accueil
  function addAccountAccess() {
    if (document.getElementById("yexio-account-open")) return;

    const header = document.querySelector("header");
    if (!header) return;

    const button = document.createElement("button");
    button.id = "yexio-account-open";
    button.className = "btn btn-secondary";
    button.type = "button";
    button.textContent = "Créer un compte";
    button.style.marginLeft = "10px";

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
    modal.querySelector("#yexio-account-close").onclick = () => modal.classList.remove("show");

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
        // Visiteur non connecté
      }
    }

    accountStatus();
  }

  async function home() {
    try {
      const [items] = await Promise.all([products(), getAgents()]);

      const popular = document.getElementById("popular-list");
      const newest = document.getElementById("new-list");

      if (popular) popular.innerHTML =
        items.slice(0,3).map(card).join("") ||
        '<p class="empty">Le catalogue arrive bientôt.</p>';

      if (newest) newest.innerHTML =
        [...items].reverse().slice(0,3).map(card).join("") ||
        '<p class="empty">Aucun article pour le moment.</p>';

      // Choix dynamique des agents
      const screen = document.getElementById("agent-screen");
      const label = document.getElementById("agent-label");

      if (screen) {
        const saved = localStorage.getItem("yexio_agent");
        screen.innerHTML = `
          <div class="panel" style="width:min(480px,92vw);margin:auto;padding:25px;">
            <h2>Choisis ton agent</h2>
            <p>Sélectionne l'agent que tu souhaites utiliser.</p>
            <div id="yexio-agent-options"></div>
          </div>`;

        const options = screen.querySelector("#yexio-agent-options");

        options.innerHTML = agentsCache.map(a => `
          <button class="btn agent-choice" type="button"
            data-agent-id="${esc(a.id)}"
            style="display:block;width:100%;margin:10px 0;">
            ${esc(a.name)}
          </button>`).join("") ||
          '<p>Aucun agent disponible pour le moment.</p>';

        options.querySelectorAll("[data-agent-id]").forEach(b => {
          b.onclick = () => {
            localStorage.setItem("yexio_agent", b.dataset.agentId);
            screen.classList.remove("show");
            if (label) label.textContent = "Agent : " + b.textContent.trim();
          };
        });

        if (!saved || !selectedAgent()) screen.classList.add("show");
        else if (label) label.textContent = "Agent : " + selectedAgent().name;
      }

      addAccountAccess();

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
      document.getElementById("popular-list")
        ?.insertAdjacentHTML("beforeend", `<p class="empty">${esc(e.message)}</p>`);
    }
  }

  async function list(type) {
    const target = document.getElementById("page-list");
    if (!target) return;

    try {
      const all = await products();
      const items = type === "outfits" ? [] :
        type === "new" ? [...all].reverse() : all;

      if (type === "outfits") {
        target.innerHTML = '<p class="empty">La galerie Outfits sera ajoutée dans une prochaine version.</p>';
      } else {
        target.innerHTML = items.map(card).join("") ||
          '<p class="empty">Aucun article pour le moment.</p>';
      }
    } catch (e) {
      target.textContent = e.message;
    }
  }

  async function catalog() {
    const target = document.getElementById("page-list");
    const filter = document.getElementById("category-filter");
    const search = document.getElementById("catalog-search");
    if (!target) return;

    try {
      const [all,cats] = await Promise.all([
        products(),
        api("/api/categories")
      ]);

      filter.innerHTML = '<option value="">Toutes les catégories</option>' +
        cats.map(c => `<option>${esc(c)}</option>`).join("");

      const draw = () => {
        const q = (search?.value || "").toLowerCase();
        const c = filter.value;
        const arr = all.filter(p =>
          (!c || p.category === c) &&
          (p.title + " " + p.description).toLowerCase().includes(q)
        );
        target.innerHTML = arr.map(card).join("") ||
          '<p class="empty">Aucun résultat.</p>';
      };

      filter.onchange = draw;
      search?.addEventListener("input", draw);
      draw();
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
            <p><b>Agent sélectionné :</b> ${esc(selectedAgent()?.name || p.agent || "—")}</p>
            <p><b>Tailles :</b> ${esc(p.sizes || "—")}</p>
            <p><b>Couleurs :</b> ${esc(p.colors || "—")}</p>
            ${link ? `<a class="btn" href="${esc(link)}" target="_blank" rel="noopener">Voir le produit chez mon agent ↗</a>` : ""}
          </div>
        </div>

        <section class="section">
          <h2>Photos QC</h2>
          <div class="qc-grid">
            ${(p.qc_images || []).map(u => `<img src="${esc(u)}" alt="Photo QC">`).join("") ||
              '<p class="muted">Aucune photo QC pour le moment.</p>'}
          </div>
        </section>

        <section class="section">
          <h2>Avis des visiteurs</h2>
          <div class="review-list">
            ${p.reviews.map(r => `
              <article class="panel">
                <b>${esc(r.author)}</b> · ${"★".repeat(r.rating)}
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
          await api("/api/user/logout", {method:"POST"});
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
          const d = await api("/api/reviews", {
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

  async function admin() {
    const login = document.getElementById("login-form");
    const editor = document.getElementById("admin-editor");
    const msg = document.getElementById("admin-message");
    const say = t => { if (msg) msg.textContent = t; };

    // Ajoute les champs manquants pour créer un agent
    const newAgent = document.getElementById("new-agent");
    if (newAgent && !document.getElementById("new-agent-template")) {
      const template = document.createElement("input");
      template.id = "new-agent-template";
      template.placeholder = "Lien modèle avec {id}";
      template.type = "url";
      newAgent.insertAdjacentElement("afterend", template);

      const coupon = document.createElement("input");
      coupon.id = "new-agent-coupon";
      coupon.placeholder = "Lien du coupon";
      coupon.type = "url";
      template.insertAdjacentElement("afterend", coupon);
    }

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
      const select = document.getElementById("agent-select");
      const list = document.getElementById("agent-list");

      if (select) {
        select.innerHTML = '<option value="">Aucun</option>' +
          agents.map(a => `<option value="${esc(a.name)}">${esc(a.name)}</option>`).join("");
      }

      if (list) {
        list.innerHTML = agents.map(a => `
          <li>
            <b>${esc(a.name)}</b>
            <small>${esc(a.url_template || "Aucun modèle")}</small>
            <button type="button" data-agent-delete="${esc(a.id)}">Supprimer</button>
          </li>`).join("") || "Aucun agent.";

        list.querySelectorAll("[data-agent-delete]").forEach(b => {
          b.onclick = async () => {
            if (!confirm("Supprimer cet agent ?")) return;
            try {
              await api("/api/agents/" + encodeURIComponent(b.dataset.agentDelete), {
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
    }

    async function loadProducts() {
      const a = await products();
      const target = document.getElementById("admin-products");
      if (!target) return;

      target.innerHTML = a.map(p => `
        <li>
          ${esc(p.title)} — ${esc(p.category)}
          <button type="button" data-edit="${p.id}">Modifier</button>
          <button type="button" data-delete="${p.id}">Supprimer</button>
        </li>`).join("") || "Aucun article.";

      target.querySelectorAll("[data-delete]").forEach(b => {
        b.onclick = async () => {
          if (!confirm("Supprimer cet article ?")) return;
          try {
            await api("/api/products/" + b.dataset.delete, {method:"DELETE"});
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
            ["title","category","price","agent","product_url","image","description","sizes","colors"]
              .forEach(k => {
                if (f.elements[k]) f.elements[k].value = p[k] || "";
              });
            f.elements.id.value = p.id;
            f.elements.qc_images.value = (p.qc_images || []).join("\n");
            window.scrollTo({top:0,behavior:"smooth"});
          } catch (e) {
            say(e.message);
          }
        };
      });
    }

    async function loadReviews() {
      const a = await api("/api/admin/reviews");
      const target = document.getElementById("admin-reviews");
      if (!target) return;

      target.innerHTML = a.map(r => `
        <li>
          ${esc(r.author)} · ${r.rating}/5 — ${esc(r.comment)} [${esc(r.status)}]
          ${r.status === "pending" ? `
            <button data-review="${r.id}" data-status="approved">Valider</button>
            <button data-review="${r.id}" data-status="rejected">Refuser</button>` : ""}
        </li>`).join("") || "Aucun avis.";

      target.querySelectorAll("[data-review]").forEach(b => {
        b.onclick = async () => {
          try {
            await api("/api/admin/reviews/" + b.dataset.review, {
              method:"PATCH",
              body:JSON.stringify({status:b.dataset.status})
            });
            await loadReviews();
          } catch (e) {
            say(e.message);
          }
        };
      });
    }

    try {
      await show();
    } catch (err) {
      say("Accès réservé à un compte administrateur. Connecte-toi depuis le site puis recharge cette page.");
    }

    const productForm = document.getElementById("product-form");
    if (productForm) {
      productForm.onsubmit = async e => {
        e.preventDefault();
        const f = e.target;
        const b = Object.fromEntries(new FormData(f).entries());
        b.qc_images = (b.qc_images || "").split(/\n/).map(x => x.trim()).filter(Boolean);
        delete b.id;

        try {
          const id = f.elements.id.value;
          await api(id ? "/api/products/" + id : "/api/products", {
            method:id ? "PUT" : "POST",
            body:JSON.stringify(b)
          });
          f.reset();
          f.elements.id.value = "";
          say("Article enregistré.");
          await loadProducts();
        } catch (err) {
          say(err.message);
        }
      };
    }

    document.getElementById("add-agent")?.addEventListener("click", async () => {
      try {
        const name = document.getElementById("new-agent").value.trim();
        const url_template = document.getElementById("new-agent-template").value.trim();
        const coupon_url = document.getElementById("new-agent-coupon").value.trim();

        await api("/api/agents", {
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

    document.getElementById("logout")?.addEventListener("click", async () => {
      try {
        await api("/api/user/logout", {method:"POST"});
        location.reload();
      } catch (e) {
        say(e.message);
      }
    });
  }

  async function converter() {
    const b = document.getElementById("convert");
    if (!b) return;

    b.onclick = () => {
      const v = document.getElementById("url").value.trim();
      const out = document.getElementById("converted");

      if (!/^https?:\/\//i.test(v)) {
        out.hidden = false;
        out.textContent = "Entre un lien valide commençant par https://";
        return;
      }

      out.hidden = false;
      out.textContent = "Lien vérifié : " + v;
    };
  }

  return {home,list,catalog,product,admin,converter};
})();
