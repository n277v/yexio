const express = require("express");
const cheerio = require("cheerio");

const app = express();
app.use(express.json({ limit: "2mb" }));
app.use(express.static("public"));

const PORT = Number(process.env.PORT) || 3000;
const YEXIO_API_URL = (process.env.YEXIO_API_URL || "https://yexio.onrender.com").replace(/\/$/, "");
const SHARED_SECRET = process.env.YEXIO_IMPORT_SECRET || "";

function allowedHost(host) {
  return /(^|\.)yupoo\.com$/i.test(host) ||
    /(^|\.)weidian\.com$/i.test(host) ||
    /(^|\.)chinagrails\.com$/i.test(host);
}
function absoluteUrl(value, base) {
  try {
    const u = new URL(value, base);
    return /^https?:$/.test(u.protocol) ? u.href : "";
  } catch { return ""; }
}
function itemLink(href, base) {
  const u = absoluteUrl(href, base);
  return u && /weidian\.com\/item\.html|\/album\//i.test(u) ? u : "";
}

app.get("/api/status", (_req, res) => res.json({ ok: true, connected: Boolean(SHARED_SECRET), target: YEXIO_API_URL }));

app.post("/api/scan", async (req, res) => {
  try {
    const raw = String(req.body.url || "").trim();
    const url = new URL(raw);
    if (!allowedHost(url.hostname)) return res.status(400).json({ error: "Colle un lien Yupoo, Weidian ou ChinaGrails." });
    if (url.protocol !== "https:") return res.status(400).json({ error: "Le lien doit commencer par https://." });

    const response = await fetch(url.href, {
      headers: { "User-Agent": "Mozilla/5.0 (compatible; YEXIOImporter/1.0)" },
      signal: AbortSignal.timeout(25000)
    });
    if (!response.ok) return res.status(502).json({ error: "Le site source a répondu avec le code " + response.status + "." });
    const html = await response.text();
    const $ = cheerio.load(html);
    const candidates = new Map();

    $("a[href]").each((_, el) => {
      const href = absoluteUrl($(el).attr("href"), url.href);
      if (!href) return;
      const isProduct = /weidian\.com\/item\.html|\/item\/|\/album\//i.test(href);
      if (!isProduct) return;
      const title = ($(el).attr("title") || $(el).text() || "").trim().replace(/\s+/g, "").slice(0, 160);
      const img = $(el).find("img").first();
      const image = absoluteUrl(img.attr("data-src") || img.attr("src") || "", url.href);
      if (!candidates.has(href)) candidates.set(href, { title, image, source_url: href });
    });

    const pageTitle = $("title").first().text().trim();
    const ogImage = absoluteUrl($('meta[property="og:image"]').attr("content") || "", url.href);
    const items = [...candidates.values()].slice(0, 500);
    res.json({
      success: true,
      source: url.hostname,
      page_title: pageTitle,
      page_image: ogImage,
      count: items.length,
      items,
      note: items.length
        ? "Les pages dynamiques ou protégées peuvent masquer certains articles. Vérifie les résultats avant import."
        : "Aucun article détecté dans le HTML reçu. Le site peut charger son catalogue en JavaScript ou bloquer l'extraction."
    });
  } catch (error) {
    res.status(400).json({ error: error.name === "TimeoutError" ? "Le site met trop de temps à répondre." : "Lien invalide ou site inaccessible : " + error.message });
  }
});

app.post("/api/import", async (req, res) => {
  if (!SHARED_SECRET) return res.status(503).json({ error: "Connexion YEXIO non configurée sur le serveur." });
  const items = Array.isArray(req.body.items) ? req.body.items : [];
  if (!items.length || items.length > 100) return res.status(400).json({ error: "Sélectionne entre 1 et 100 articles par envoi." });
  try {
    const response = await fetch(YEXIO_API_URL + "/api/importer/products", {
      method: "POST",
      headers: { "Content-Type": "application/json", "Authorization": "Bearer " + SHARED_SECRET },
      body: JSON.stringify({ items })
    });
    const data = await response.json().catch(() => ({}));
    res.status(response.status).json(data);
  } catch {
    res.status(502).json({ error: "Impossible de joindre YEXIO." });
  }
});

app.listen(PORT, "0.0.0.0", () => console.log("YEXIO Importer démarré sur " + PORT));
