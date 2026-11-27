const Yexio = (() => {
  const KEY = "yexio_articles_v1";
  const seed = [
    {id:"a1",title:"Bienvenue sur YEXIO",category:"article",description:"Ton nouvel espace de découvertes.",url:"",image:"",views:12,created:Date.now()-86400000*2},
    {id:"a2",title:"Inspiration du moment",category:"outfit",description:"Une idée de tenue à retrouver dans la galerie.",url:"",image:"",views:8,created:Date.now()-86400000}
  ];
  const get = () => { try { const x=JSON.parse(localStorage.getItem(KEY)); return Array.isArray(x)?x:seed; } catch { return seed; } };
  const save = x => localStorage.setItem(KEY, JSON.stringify(x));
  const esc = s => String(s||"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  const card = a => `<article class="card">${a.image?`<img src="${esc(a.image)}" alt="">`:`<div class="card-art"><span>Y</span></div>`}<div class="card-body"><div class="card-meta">${a.category==="outfit"?"OUTFIT":"ARTICLE"} ${Date.now()-a.created<5*86400000?'<span class="tag">NEX</span>':""}</div><h3>${esc(a.title)}</h3><p>${esc(a.description)}</p><div class="card-bottom"><small>◉ ${a.views||0} vues</small>${a.url?`<a href="${esc(a.url)}" target="_blank" rel="noopener">Ouvrir ↗</a>`:""}</div></div></article>`;
  function render(el, items){ el.innerHTML=items.length?items.map(card).join(""):'<p class="empty">Aucun article pour le moment. Tu peux en ajouter depuis la page Ajouter.</p>'; }
  function home(){
    const items=get();
    render(document.getElementById("popular-list"),[...items].sort((a,b)=>(b.views||0)-(a.views||0)).slice(0,3));
    render(document.getElementById("new-list"),[...items].sort((a,b)=>b.created-a.created).slice(0,3));
    const agent=localStorage.getItem("yexio_agent");
    document.getElementById("agent-label").textContent=agent?"Agent : "+agent:"Agent : —";
    if(!agent) document.getElementById("agent-screen").classList.add("show");
    document.querySelectorAll(".agent").forEach(b=>b.addEventListener("click",()=>{localStorage.setItem("yexio_agent",b.dataset.agent);document.getElementById("agent-screen").classList.remove("show");document.getElementById("agent-label").textContent="Agent : "+b.dataset.agent;}));
    document.getElementById("search").addEventListener("input",e=>{const q=e.target.value.toLowerCase();render(document.getElementById("popular-list"),items.filter(a=>(a.title+" "+a.description).toLowerCase().includes(q)).slice(0,6));});
  }
  function list(type){const items=get();let shown=type==="popular"?[...items].sort((a,b)=>(b.views||0)-(a.views||0)):type==="new"?[...items].sort((a,b)=>b.created-a.created):items.filter(a=>a.category==="outfit");render(document.getElementById("page-list"),shown);}
  function admin(){document.getElementById("article-form").addEventListener("submit",e=>{e.preventDefault();const f=new FormData(e.target);const items=get();items.push({id:Date.now().toString(),title:f.get("title"),category:f.get("category"),description:f.get("description"),url:f.get("url"),image:f.get("image"),views:0,created:Date.now()});save(items);e.target.reset();document.getElementById("form-message").textContent="Article ajouté !";});}
  function converter(){document.getElementById("convert").addEventListener("click",()=>{const v=document.getElementById("url").value.trim();const out=document.getElementById("converted");if(!/^https?:\/\/.+/i.test(v)){out.hidden=false;out.textContent="Entre un lien commençant par https:// ou http://";return;}const token=btoa(unescape(encodeURIComponent(v))).replace(/=+$/,"");const link=location.origin+location.pathname.replace("convertisseur.html","")+"?yexio="+token;out.hidden=false;out.innerHTML=`<p>Ton lien de démonstration :</p><input readonly value="${esc(link)}" id="sharelink"><button class="btn secondary" id="copylink">Copier</button>`;document.getElementById("copylink").onclick=()=>navigator.clipboard?.writeText(link);});const t=new URLSearchParams(location.search).get("yexio");if(t){try{const u=decodeURIComponent(escape(atob(t)));document.querySelector("main").innerHTML=`<div class="panel"><p class="eyebrow">LIEN YEXIO</p><h1>Redirection</h1><p>Le lien d'origine est prêt.</p><a class="btn" href="${esc(u)}">Continuer vers le site ↗</a></div>`;}catch{}}}
  return {home,list,admin,converter};
})();