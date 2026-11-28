const Yexio = (() => {
  const CATS=["Pull","Chaussure","T-shirt","Short","Pantalon","Casquette","Montre","Électronique","Doudoune","Veste","Accessoire","Autre"];
  const esc=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  async function api(url,opts={}) {
    const r=await fetch(url,{...opts,headers:{...(opts.body instanceof FormData?{}:{"Content-Type":"application/json"}),...(opts.headers||{})}});
    const d=await r.json().catch(()=>({error:"Réponse serveur invalide."}));
    if(!r.ok) throw new Error(d.error||"Erreur serveur.");
    return d;
  }
  const card=p=>`<a class="card product-card" href="produit.html?id=${p.id}">${p.image?`<img src="${esc(p.image)}" alt="${esc(p.title)}">`:'<div class="card-art"><span>Y</span></div>'}<div class="card-body"><div class="card-meta">${esc(p.category)}</div><h3>${esc(p.title)}</h3><p>${esc(p.description||"Découvre cet article.")}</p><div class="card-bottom"><small>${esc(p.agent||"YEXIO")}</small><b>${esc(p.price||"Voir la fiche")}</b></div></div></a>`;
  async function products(){return api("/api/products");}
  async function home(){
    try{
      const items=await products();
      const popular=document.getElementById("popular-list"), newest=document.getElementById("new-list");
      if(popular) popular.innerHTML=items.slice(0,3).map(card).join("")||'<p class="empty">Le catalogue arrive bientôt.</p>';
      if(newest) newest.innerHTML=[...items].reverse().slice(0,3).map(card).join("")||'<p class="empty">Aucun article pour le moment.</p>';
      const label=document.getElementById("agent-label"), chosen=localStorage.getItem("yexio_agent");
      if(label) label.textContent=chosen?"Agent : "+chosen:"Agent : —";
      const screen=document.getElementById("agent-screen");
      if(screen&&!chosen) screen.classList.add("show");
      document.querySelectorAll(".agent").forEach(b=>b.onclick=()=>{localStorage.setItem("yexio_agent",b.dataset.agent);screen?.classList.remove("show");if(label)label.textContent="Agent : "+b.dataset.agent;});
      const search=document.getElementById("search");
      search?.addEventListener("input",()=>{const q=search.value.toLowerCase();popular.innerHTML=items.filter(p=>(p.title+" "+p.description+" "+p.category).toLowerCase().includes(q)).map(card).join("");});
    }catch(e){document.getElementById("popular-list")?.insertAdjacentHTML("beforeend",`<p class="empty">${esc(e.message)}</p>`);}
  }
  async function list(type){
    const target=document.getElementById("page-list"); if(!target)return;
    try{
      const all=await products();
      let items=type==="outfits"?[]:type==="new"?[...all].reverse():all;
      if(type==="outfits") target.innerHTML='<p class="empty">La galerie Outfits sera ajoutée dans une prochaine version.</p>';
      else target.innerHTML=items.map(card).join("")||'<p class="empty">Aucun article pour le moment.</p>';
    }catch(e){target.textContent=e.message;}
  }
  async function catalog(){
    const target=document.getElementById("page-list"), filter=document.getElementById("category-filter"), search=document.getElementById("catalog-search");
    if(!target)return;
    try{
      const [all,cats]=await Promise.all([products(),api("/api/categories")]);
      filter.innerHTML='<option value="">Toutes les catégories</option>'+cats.map(c=>`<option>${esc(c)}</option>`).join("");
      const draw=()=>{const q=(search?.value||"").toLowerCase();const c=filter.value;const arr=all.filter(p=>(!c||p.category===c)&&(p.title+" "+p.description).toLowerCase().includes(q));target.innerHTML=arr.map(card).join("")||'<p class="empty">Aucun résultat.</p>';};
      filter.onchange=draw;search?.addEventListener("input",draw);draw();
    }catch(e){target.textContent=e.message;}
  }
  async function product(){
    const id=new URLSearchParams(location.search).get("id"), root=document.getElementById("product-detail");
    try{
      const p=await api("/api/products/"+encodeURIComponent(id));
      root.innerHTML=`<div class="product-detail">${p.image?`<img class="product-main-image" src="${esc(p.image)}" alt="${esc(p.title)}">`:'<div class="card-art"><span>Y</span></div>'}<div><p class="eyebrow">${esc(p.category)}</p><h1>${esc(p.title)}</h1><h2>${esc(p.price||"Prix non renseigné")}</h2><p>${esc(p.description)}</p><p><b>Agent :</b> ${esc(p.agent||"—")}</p><p><b>Tailles :</b> ${esc(p.sizes||"—")}</p><p><b>Couleurs :</b> ${esc(p.colors||"—")}</p>${p.product_url?`<a class="btn" href="${esc(p.product_url)}" target="_blank" rel="noopener">Lien du produit ↗</a>`:""}</div></div>
      <section class="section"><h2>Photos QC</h2><div class="qc-grid">${(p.qc_images||[]).map(u=>`<img src="${esc(u)}" alt="Photo QC">`).join("")||'<p class="muted">Aucune photo QC pour le moment.</p>'}</div></section>
      <section class="section"><h2>Avis des visiteurs</h2><div class="review-list">${p.reviews.map(r=>`<article class="panel"><b>${esc(r.author)}</b> · ${"★".repeat(r.rating)}<p>${esc(r.comment)}</p></article>`).join("")||'<p class="muted">Pas encore d’avis validé.</p>'}</div></section>
      <section class="section"><h2>Donner ton avis</h2>
      <div class="panel" id="account-panel">
        <p id="account-status">Connecte-toi ou crée un compte pour publier un avis.</p>
        <form id="account-form">
          <label>Pseudo (3 à 24 caractères)<input name="username" minlength="3" maxlength="24" required autocomplete="username"></label>
          <label>Mot de passe (8 caractères minimum)<input name="password" type="password" minlength="8" required autocomplete="current-password"></label>
          <button class="btn" type="submit">Se connecter</button>
          <button class="btn btn-secondary" type="button" id="register-button">Créer un compte</button>
          <button class="btn btn-secondary" type="button" id="user-logout" hidden>Se déconnecter</button>
          <p id="account-message" aria-live="polite"></p>
        </form>
      </div>
      <form id="review-form" class="panel" hidden>
        <label>Note<select name="rating"><option value="5">5 étoiles</option><option value="4">4 étoiles</option><option value="3">3 étoiles</option><option value="2">2 étoiles</option><option value="1">1 étoile</option></select></label>
        <label>Commentaire<textarea name="comment" minlength="3" maxlength="1000" required></textarea></label>
        <p class="muted">Les avis sont vérifiés avant leur publication. Les photos ne sont pas acceptées.</p>
        <button class="btn">Envoyer l’avis</button><p id="review-message" aria-live="polite"></p>
      </form></section>`;
      const accountForm=document.getElementById("account-form"), accountMessage=document.getElementById("account-message");
      const reviewForm=document.getElementById("review-form"), accountStatus=document.getElementById("account-status");
      async function refreshAccount(){try{const u=await api("/api/user/me");accountStatus.textContent="Connecté en tant que "+u.username;reviewForm.hidden=false;accountForm.elements.username.hidden=true;accountForm.elements.password.hidden=true;accountForm.querySelector('button[type="submit"]').hidden=true;document.getElementById("register-button").hidden=true;document.getElementById("user-logout").hidden=false;}catch{reviewForm.hidden=true;}}
      accountForm.onsubmit=async e=>{e.preventDefault();try{const d=await api("/api/user/login",{method:"POST",body:JSON.stringify({username:accountForm.username.value,password:accountForm.password.value})});accountMessage.textContent="Connexion réussie.";await refreshAccount();}catch(err){accountMessage.textContent=err.message;}};
      document.getElementById("register-button").onclick=async()=>{try{await api("/api/register",{method:"POST",body:JSON.stringify({username:accountForm.username.value,password:accountForm.password.value})});accountMessage.textContent="Compte créé !";await refreshAccount();}catch(err){accountMessage.textContent=err.message;}};
      document.getElementById("user-logout").onclick=async()=>{await api("/api/user/logout",{method:"POST"});location.reload();};
      await refreshAccount();
      reviewForm.onsubmit=async e=>{e.preventDefault();const b=Object.fromEntries(new FormData(e.target).entries());b.product_id=id;try{const d=await api("/api/reviews",{method:"POST",body:JSON.stringify(b)});document.getElementById("review-message").textContent=d.message;e.target.reset();}catch(err){document.getElementById("review-message").textContent=err.message;}};
    }catch(e){root.innerHTML=`<p class="empty">${esc(e.message)}</p>`;}
  }
  async function admin(){
    const login=document.getElementById("login-form"), editor=document.getElementById("admin-editor"), msg=document.getElementById("admin-message");
    const say=t=>msg.textContent=t;
    async function show(){await api("/api/admin/check");login.hidden=true;editor.hidden=false;await loadAgents();await loadProducts();await loadReviews();}
    async function loadAgents(){const a=await api("/api/agents");document.getElementById("agent-select").innerHTML='<option value="">Aucun</option>'+a.map(x=>`<option>${esc(x)}</option>`).join("");document.getElementById("agent-list").innerHTML=a.map(x=>`<li>${esc(x)} <button type="button" data-agent="${esc(x)}">Supprimer</button></li>`).join("");document.querySelectorAll("[data-agent]").forEach(b=>b.onclick=async()=>{await api("/api/agents/"+encodeURIComponent(b.dataset.agent),{method:"DELETE"});loadAgents();});}
    async function loadProducts(){const a=await products();document.getElementById("admin-products").innerHTML=a.map(p=>`<li>${esc(p.title)} — ${esc(p.category)} <button type="button" data-edit="${p.id}">Modifier</button> <button type="button" data-delete="${p.id}">Supprimer</button></li>`).join("");document.querySelectorAll("[data-delete]").forEach(b=>b.onclick=async()=>{if(confirm("Supprimer cet article ?")){await api("/api/products/"+b.dataset.delete,{method:"DELETE"});loadProducts();}});document.querySelectorAll("[data-edit]").forEach(b=>b.onclick=async()=>{const p=await api("/api/products/"+b.dataset.edit);const f=document.getElementById("product-form");["title","category","price","agent","product_url","image","description","sizes","colors"].forEach(k=>f.elements[k].value=p[k]||"");f.elements.id.value=p.id;f.elements.qc_images.value=(p.qc_images||[]).join("\\n");window.scrollTo({top:0,behavior:"smooth"});});}
    async function loadReviews(){const a=await api("/api/admin/reviews");document.getElementById("admin-reviews").innerHTML=a.map(r=>`<li>${esc(r.author)} · ${r.rating}/5 — ${esc(r.comment)} [${r.status}] ${r.status==="pending"?`<button data-review="${r.id}" data-status="approved">Valider</button> <button data-review="${r.id}" data-status="rejected">Refuser</button>`:""}</li>`).join("")||"Aucun avis.";document.querySelectorAll("[data-review]").forEach(b=>b.onclick=async()=>{await api("/api/admin/reviews/"+b.dataset.review,{method:"PATCH",body:JSON.stringify({status:b.dataset.status})});loadReviews();});}
    login.onsubmit=async e=>{e.preventDefault();try{await api("/api/login",{method:"POST",body:JSON.stringify({password:login.password.value})});await show();say("Connexion réussie.");}catch(err){say(err.message);}};
    try{await show();}catch{}
    document.getElementById("product-form").onsubmit=async e=>{e.preventDefault();const f=e.target,b=Object.fromEntries(new FormData(f).entries());b.qc_images=b.qc_images.split(/\n/).map(x=>x.trim()).filter(Boolean);delete b.id;try{const id=f.elements.id.value;await api(id?"/api/products/"+id:"/api/products",{method:id?"PUT":"POST",body:JSON.stringify(b)});f.reset();f.elements.id.value="";say("Article enregistré.");loadProducts();}catch(err){say(err.message);}};
    document.getElementById("add-agent").onclick=async()=>{try{await api("/api/agents",{method:"POST",body:JSON.stringify({name:document.getElementById("new-agent").value})});document.getElementById("new-agent").value="";loadAgents();}catch(e){say(e.message);}};
    document.getElementById("logout").onclick=async()=>{await api("/api/logout",{method:"POST"});location.reload();};
  }
  async function converter(){const b=document.getElementById("convert");if(!b)return;b.onclick=()=>{const v=document.getElementById("url").value.trim(),out=document.getElementById("converted");if(!/^https?:\/\//i.test(v)){out.hidden=false;out.textContent="Entre un lien valide commençant par https://";return;}out.hidden=false;out.textContent="Lien vérifié : "+v;};}
  return {home,list,catalog,product,admin,converter};
})();
