const cheerio = require("cheerio");

const BASE = "https://chinagrails.com";
const MAX_PAGES = 8;
const MAX_PRODUCTS = 120;

function safeChinaUrl(value, base = BASE) {
  const url = new URL(value, base);
  if (url.protocol !== "https:" || !/(^|\.)chinagrails\.com$/i.test(url.hostname)) {
    throw new Error("ChinaGrails a renvoyé un lien externe inattendu.");
  }
  return url.href;
}

async function getHtml(url) {
  const response = await fetch(url, {
    headers: {
      "user-agent": "Mozilla/5.0 (compatible; YEXIOCatalogImporter/1.0)",
      "accept": "text/html,application/xhtml+xml"
    },
    redirect: "follow",
    signal: AbortSignal.timeout(18000)
  });
  safeChinaUrl(response.url || url);
  if (!response.ok) throw new Error("ChinaGrails répond avec le statut " + response.status + ".");
  const html = await response.text();
  if (html.length > 8000000) throw new Error("La page ChinaGrails est trop volumineuse.");
  return { html, finalUrl: response.url || url };
}

function firstImage($, root) {
  const img = $(root).find("img").filter((_i, el) => {
    const node = $(el);
    const src = node.attr("src") || node.attr("data-src") || node.attr("data-lazy-src") || "";
    return src && !/avatar|logo|icon|flag|placeholder/i.test(src);
  }).first();
  if (!img.length) return "";
  const src = img.attr("data-src") || img.attr("data-lazy-src") || img.attr("data-original") || img.attr("src") || "";
  if (!src || /^data:/i.test(src)) return "";
  try {
    const url = new URL(src, BASE);
    return /^https?:$/.test(url.protocol) ? url.href : "";
  } catch { return ""; }
}

function extractPrice(text) {
  const match = String(text || "").replace(/,/g, "").match(/(?:¥|￥|CNY|RMB|US\$|\$)\s*\d+(?:\.\d{1,2})?|\d+(?:\.\d{1,2})?\s*(?:¥|￥|CNY|RMB|USD)/i);
  return match ? match[0].replace(/\s+/g, " ").trim() : "";
}

function guessCategory(title) {
  const t = String(title || "").toLowerCase();
  if (/\b(hoodie|sweatshirt|sweater|crewneck|pullover)\b|pull/.test(t)) return "Pull";
  if (/\b(shoe|sneaker|trainer|boot)\b|chaussure/.test(t)) return "Chaussure";
  if (/\b(t-?shirt|tee|jersey)\b/.test(t)) return "T-shirt";
  if (/\b(shorts|short)\b/.test(t)) return "Short";
  if (/\b(pants|trousers|jeans|jogger)\b/.test(t)) return "Pantalon";
  if (/\b(cap|hat|beanie)\b/.test(t)) return "Casquette";
  if (/\b(watch)\b/.test(t)) return "Montre";
  if (/\b(phone|charger|earbuds|headphone|electronic)\b/.test(t)) return "Électronique";
  if (/\b(puffer|down jacket)\b|doudoune/.test(t)) return "Doudoune";
  if (/\b(jacket|coat|windbreaker)\b/.test(t)) return "Veste";
  if (/\b(bag|wallet|belt|sunglasses|accessory)\b/.test(t)) return "Accessoire";
  return "Autre";
}

function findProductCards(html, pageUrl) {
  const $ = cheerio.load(html);
  const found = new Map();

  $("script[type='application/ld+json']").each((_i, el) => {
    try {
      const parsed = JSON.parse($(el).contents().text());
      const walk = value => {
        if (!value || typeof value !== "object") return;
        if (Array.isArray(value)) return value.forEach(walk);
        const type = value["@type"];
        if ((type === "Product" || (Array.isArray(type) && type.includes("Product"))) && value.name) {
          const image = Array.isArray(value.image) ? value.image[0] : value.image;
          const url = value.url ? new URL(value.url, pageUrl).href : "";
          if (url) found.set(url, {
            detailUrl: url,
            title: String(value.name).trim(),
            image: image ? new URL(image, pageUrl).href : "",
            price: value.offers?.price ? String(value.offers.price) + (value.offers.priceCurrency ? " " + value.offers.priceCurrency : "") : ""
          });
        }
        Object.values(value).forEach(walk);
      };
      walk(parsed);
    } catch {}
  });

  const selectors = [
    "a[href*='/products/']", "a[href*='/product/']",
    "a[href*='/items/']", "a[href*='/item/']",
    "[class*='product-card'] a[href]", "[class*='product-item'] a[href]",
    "[class*='goods-item'] a[href]"
  ];
  $(selectors.join(",")).each((_i, el) => {
    const anchor = $(el).is("a") ? $(el) : $(el).find("a[href]").first();
    if (!anchor.length) return;
    let detailUrl;
    try { detailUrl = safeChinaUrl(anchor.attr("href"), pageUrl); } catch { return; }
    if (/\/sellers?\//i.test(new URL(detailUrl).pathname)) return;

    const card = anchor.closest("article,li,[class*='card'],[class*='product'],[class*='goods'],[class*='item']").first();
    const root = card.length ? card : anchor;
    const title = (
      root.find("[title]").first().attr("title") ||
      root.find("h1,h2,h3,h4").first().text() ||
      anchor.attr("title") ||
      anchor.text() ||
      root.find("img").first().attr("alt") ||
      ""
    ).replace(/\s+/g, " ").trim();
    const image = firstImage($, root);
    const price = extractPrice(root.text().replace(/\s+/g, " ").trim());
    if (!title || title.length < 2) return;
    const existing = found.get(detailUrl) || {};
    found.set(detailUrl, {
      detailUrl,
      title: existing.title || title.slice(0, 120),
      image: existing.image || image,
      price: existing.price || price
    });
  });
  return [...found.values()].slice(0, MAX_PRODUCTS);
}

async function extractWeidian(detailUrl) {
  const { html } = await getHtml(detailUrl);
  const $ = cheerio.load(html);
  let link = "";
  $("a[href]").each((_i, el) => {
    if (link) return;
    const href = $(el).attr("href");
    if (!href) return;
    try {
      const url = new URL(href, detailUrl);
      if (url.protocol === "https:" && /(^|\.)weidian\.com$/i.test(url.hostname)) link = url.href;
    } catch {}
  });
  if (!link) {
    const match = html.match(/https?:\\?\/\\?\/(?:www\.)?weidian\.com[^"'\\\s<>]*/i);
    if (match) {
      try {
        const candidate = match[0].replace(/\\\//g, "/").replace(/\\u0026/g, "&").replace(/&amp;/g, "&");
        const url = new URL(candidate);
        if (url.protocol === "https:" && /(^|\.)weidian\.com$/i.test(url.hostname)) link = url.href;
      } catch {}
    }
  }
  return link;
}

async function discoverSellerPages(startUrl) {
  const queue = [startUrl];
  const visited = new Set();
  const pages = [];
  while (queue.length && pages.length < MAX_PAGES) {
    const current = queue.shift();
    if (visited.has(current)) continue;
    visited.add(current);
    const { html, finalUrl } = await getHtml(current);
    pages.push({ html, url: finalUrl });
    const $ = cheerio.load(html);
    $("a[rel='next'],a[aria-label*='Next'],a[aria-label*='Suivant'],a[href*='page='],a[href*='cursor=']").each((_i, el) => {
      try {
        const next = safeChinaUrl($(el).attr("href"), finalUrl);
        if (!visited.has(next) && /\/sellers?\//i.test(new URL(next).pathname)) queue.push(next);
      } catch {}
    });
  }
  return pages;
}

function registerChinaGrailsImport(app, deps) {
  const { adminOnly, supabase, db, categories, notifyDiscordNewProduct } = deps;
  app.post("/api/admin/import/chinagrails", adminOnly, async (req, res) => {
    try {
      const sellerUrl = safeChinaUrl(String(req.body?.url || "").trim());
      if (!/\/fr\/sellers\/yishan-ess\/?$/i.test(new URL(sellerUrl).pathname)) {
        return res.status(400).json({ error: "Le lien doit être la page ChinaGrails du vendeur yishan-ess." });
      }
      const pages = await discoverSellerPages(sellerUrl);
      const cards = new Map();
      for (const page of pages) {
        for (const item of findProductCards(page.html, page.url)) {
          if (!cards.has(item.detailUrl)) cards.set(item.detailUrl, item);
        }
      }
      if (!cards.size) {
        return res.status(422).json({
          error: "Aucun article n'a été détecté dans le HTML reçu. ChinaGrails peut charger son catalogue en JavaScript ou bloquer l'import automatique."
        });
      }

      const candidates = [...cards.values()].slice(0, MAX_PRODUCTS);
      const results = { imported: 0, duplicates: 0, skipped: 0, errors: [] };
      for (let i = 0; i < candidates.length; i += 5) {
        const prepared = await Promise.all(candidates.slice(i, i + 5).map(async item => {
          try {
            const weidian = await extractWeidian(item.detailUrl);
            if (!weidian || !item.image) return { skip: true };
            return {
              title: item.title.slice(0, 120),
              category: guessCategory(item.title),
              price: item.price,
              agent: "",
              seller: "Yishan",
              product_url: weidian,
              image: item.image,
              description: "Importé automatiquement depuis ChinaGrails — Yishan",
              sizes: "",
              colors: "",
              qc_images: [],
              weight_g: null,
              weight_source: ""
            };
          } catch (error) { return { error: error.message }; }
        }));

        for (const product of prepared) {
          if (product.skip) { results.skipped++; continue; }
          if (product.error) { results.skipped++; results.errors.push(product.error); continue; }
          if (!categories.includes(product.category)) product.category = "Autre";
          try {
            if (supabase) {
              const { data: existing, error: lookupError } = await supabase.from("products")
                .select("id").eq("product_url", product.product_url).limit(1);
              if (lookupError) throw lookupError;
              if (existing?.length) { results.duplicates++; continue; }
              const { data: inserted, error } = await supabase.from("products")
                .insert(product).select("id").single();
              if (error) throw error;
              void notifyDiscordNewProduct(product, Number(inserted.id));
            } else {
              const existing = db.prepare("SELECT id FROM products WHERE product_url=? LIMIT 1").get(product.product_url);
              if (existing) { results.duplicates++; continue; }
              const sql = "INSERT INTO products(title,category,price,agent,seller,product_url,image,description,sizes,colors,qc_images,weight_g,weight_source) " +
                "VALUES(@title,@category,@price,@agent,@seller,@product_url,@image,@description,@sizes,@colors,@qc_images,@weight_g,@weight_source)";
              const info = db.prepare(sql).run({ ...product, qc_images: JSON.stringify(product.qc_images) });
              void notifyDiscordNewProduct(product, Number(info.lastInsertRowid));
            }
            results.imported++;
          } catch (error) {
            results.skipped++;
            results.errors.push(error.message || "Erreur d'enregistrement.");
          }
        }
      }
      return res.json({ success: true, pagesRead: pages.length, detected: candidates.length, ...results });
    } catch (error) {
      console.error("Import ChinaGrails YEXIO :", error);
      return res.status(502).json({ error: error.message || "Import ChinaGrails impossible." });
    }
  });
}
module.exports = { registerChinaGrailsImport };
