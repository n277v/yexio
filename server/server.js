
const express = require("express");
const path = require("path");
const fs = require("fs");
const crypto = require("crypto");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const cookieParser = require("cookie-parser");
const multer = require("multer");
const Database = require("better-sqlite3");
const rateLimit = require("express-rate-limit");
const { createClient } = require("@supabase/supabase-js");
const { seedYishanProducts } = require("./yishan-seed");

const app = express();
app.set("trust proxy", 1);
app.use(express.json({ limit: "1mb" }));
app.use(cookieParser());

const root = path.join(__dirname, "..");
const dbPath = process.env.DB_PATH || path.join(root, "data", "yexio.sqlite");
const uploadDir = process.env.UPLOAD_DIR || path.join(root, "uploads");
const supabaseUrl = process.env.SUPABASE_URL;
const supabaseSecretKey = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
const supabase = supabaseUrl && supabaseSecretKey
  ? createClient(supabaseUrl, supabaseSecretKey, {
      auth: { persistSession: false, autoRefreshToken: false }
    })
  : null;

if (!supabase) {
  console.warn("YEXIO : Supabase non configuré, stockage local temporaire utilisé.");
}

fs.mkdirSync(path.dirname(dbPath), { recursive: true });
fs.mkdirSync(uploadDir, { recursive: true });

const db = new Database(dbPath);
db.pragma("journal_mode = WAL");
db.pragma("foreign_keys = ON");

db.exec(`
CREATE TABLE IF NOT EXISTS products (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 title TEXT NOT NULL,
 category TEXT NOT NULL,
 price TEXT DEFAULT '',
 agent TEXT DEFAULT '',
 product_url TEXT DEFAULT '',
 image TEXT DEFAULT '',
 description TEXT DEFAULT '',
 sizes TEXT DEFAULT '',
 colors TEXT DEFAULT '',
 qc_images TEXT DEFAULT '[]',
 weight_g REAL,
 weight_source TEXT DEFAULT '',
 created_at TEXT DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS reviews (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 product_id INTEGER NOT NULL,
 author TEXT NOT NULL,
 rating INTEGER NOT NULL,
 comment TEXT NOT NULL,
 photo TEXT DEFAULT '',
 status TEXT NOT NULL DEFAULT 'pending',
 created_at TEXT DEFAULT CURRENT_TIMESTAMP,
 FOREIGN KEY(product_id) REFERENCES products(id)
);

CREATE TABLE IF NOT EXISTS agents (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 name TEXT UNIQUE NOT NULL,
 url_template TEXT NOT NULL DEFAULT '',
 coupon_url TEXT NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS users (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 username TEXT UNIQUE NOT NULL,
 password_hash TEXT NOT NULL,
 role TEXT NOT NULL DEFAULT 'user',
 created_at TEXT DEFAULT CURRENT_TIMESTAMP
);

/* Une seule photo par Outfit, sans titre ni description. */
CREATE TABLE IF NOT EXISTS outfits (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 image TEXT NOT NULL,
 created_at TEXT DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS faqs (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 question TEXT NOT NULL,
 answer TEXT NOT NULL,
 active INTEGER NOT NULL DEFAULT 1,
 position INTEGER NOT NULL DEFAULT 0,
 created_at TEXT DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS sellers (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 name TEXT NOT NULL,
 image TEXT DEFAULT '',
 description TEXT DEFAULT '',
 position INTEGER NOT NULL DEFAULT 0,
 featured INTEGER NOT NULL DEFAULT 0,
 created_at TEXT DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS favorites (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 user_id INTEGER NOT NULL,
 product_id INTEGER NOT NULL,
 created_at TEXT DEFAULT CURRENT_TIMESTAMP,
 UNIQUE(user_id, product_id)
);
`);

function ensureColumn(table, column, definition) {
  const columns = db.prepare(`PRAGMA table_info(${table})`).all();
  if (!columns.some(c => c.name === column)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  }
}

ensureColumn("users", "role", "TEXT NOT NULL DEFAULT 'user'");
ensureColumn("agents", "url_template", "TEXT NOT NULL DEFAULT ''");
ensureColumn("agents", "coupon_url", "TEXT NOT NULL DEFAULT ''");
ensureColumn("agents", "coupon_code", "TEXT NOT NULL DEFAULT " + "''");
ensureColumn("products", "agent", "TEXT DEFAULT ''");
ensureColumn("products", "seller", "TEXT NOT NULL DEFAULT ''");
ensureColumn("products", "sizes", "TEXT DEFAULT ''");
ensureColumn("products", "colors", "TEXT DEFAULT ''");
ensureColumn("products", "weight_g", "REAL");
ensureColumn("products", "weight_source", "TEXT NOT NULL DEFAULT ''");

// Si aucun administrateur n'existe, le compte le plus ancien devient admin.
const adminCount = db.prepare(
  "SELECT COUNT(*) AS n FROM users WHERE role='admin'"
).get().n;

if (adminCount === 0) {
  const firstUser = db.prepare(
    "SELECT id FROM users ORDER BY id ASC LIMIT 1"
  ).get();

  if (firstUser) {
    db.prepare("UPDATE users SET role='admin' WHERE id=?")
      .run(firstUser.id);

    console.log("YEXIO : premier compte promu administrateur.");
  }
}

db.prepare("DELETE FROM agents WHERE name IN ('Nova','Shadow','Pixel')").run();

// Default partner agents; update by name without changing existing products.
const defaultAgents = [
  ["BoonBuy", "https://boonbuy.com/product/weidian/{id}", "https://boonbuy.com/register?inviteCode=5EMNLAR3Y", "5EMNLAR3Y"],
  ["BBDBuy", "https://www.bbdbuy.com/goods/WEIDIAN/{id}", "https://www.bbdbuy.com/register?inviteCode=CopioU", "CopioU"],
  ["Hipobuy", "https://hipobuy.com/product/weidian/{id}", "https://hipobuy.com/register?inviteCode=LZ3WNOWGE", "LZ3WNOWGE"],
  ["Litbuy", "https://litbuy.com/product/weidian/{id}", "https://litbuy.com/register?inviteCode=8SN9HBU9J", "8SN9HBU9J"],
  ["LoveGoBuy", "https://www.lovegobuy.com/product?id={id}", "https://www.lovegobuy.com/?invite_code=5GZSST", "5GZSST"]
];
const findAgentByName = db.prepare("SELECT id FROM agents WHERE lower(name)=lower(?)");
const updateDefaultAgent = db.prepare("UPDATE agents SET name=?,url_template=?,coupon_url=?,coupon_code=? WHERE id=?");
const insertDefaultAgent = db.prepare("INSERT INTO agents(name,url_template,coupon_url,coupon_code) VALUES(?,?,?,?)");
for (const agent of defaultAgents) {
  const existing = findAgentByName.get(agent[0]);
  if (existing) updateDefaultAgent.run(...agent, existing.id);
  else insertDefaultAgent.run(...agent);
}

const categories = [
  "Pull", "Chaussure", "T-shirt", "Short", "Pantalon",
  "Casquette", "Montre", "Électronique", "Doudoune",
  "Veste", "Accessoire", "Autre"
];

const authLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: true,
  legacyHeaders: false
});

const upload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, uploadDir),
    filename: (_req, file, cb) => {
      cb(
        null,
        crypto.randomBytes(16).toString("hex") +
        path.extname(file.originalname).toLowerCase()
      );
    }
  }),
  limits: { fileSize: 15 * 1024 * 1024, files: 1 },
  fileFilter: (_req, file, cb) => {
    if (["image/jpeg", "image/png", "image/webp", "image/gif"].includes(file.mimetype)) cb(null, true);
    else cb(new Error("Format refusé : utilise JPG, PNG, WEBP ou GIF."));
  }
});

function clean(value, max = 2000) {
  return String(value ?? "").trim().slice(0, max);
}

// Le rôle est toujours vérifié dans la base de données.
function adminOnly(req, res, next) {
  try {
    const token = req.cookies.yexio_user;

    if (!token || !process.env.JWT_SECRET) {
      return res.status(401).json({
        error: "Connecte-toi avec le compte administrateur."
      });
    }

    const payload = jwt.verify(token, process.env.JWT_SECRET);
    const user = db.prepare(
      "SELECT id, username, role FROM users WHERE id=?"
    ).get(payload.userId);

    if (!user || user.role !== "admin") {
      return res.status(403).json({
        error: "Accès réservé à l'administrateur."
      });
    }

    req.admin = user;
    next();
  } catch {
    return res.status(401).json({
      error: "Session expirée. Reconnecte-toi."
    });
  }
}

function userOnly(req, res, next) {
  try {
    const token = req.cookies.yexio_user;

    if (!token || !process.env.JWT_SECRET) {
      return res.status(401).json({
        error: "Connecte-toi pour continuer."
      });
    }

    const payload = jwt.verify(token, process.env.JWT_SECRET);
    const user = db.prepare(
      "SELECT id, username, role FROM users WHERE id=?"
    ).get(payload.userId);

    if (!user) {
      return res.status(401).json({
        error: "Compte introuvable. Reconnecte-toi."
      });
    }

    req.user = user;
    next();
  } catch {
    return res.status(401).json({
      error: "Session expirée. Reconnecte-toi."
    });
  }
}

function productRow(row) {
  if (!row) return null;

  let qc = [];

  try {
    qc = Array.isArray(row.qc_images)
      ? row.qc_images
      : JSON.parse(row.qc_images || "[]");
    if (!Array.isArray(qc)) qc = [];
  } catch {
    qc = [];
  }

  return { ...row, qc_images: qc };
}

function validAgentTemplate(template) {
  if (!template || !template.includes("{id}")) return false;

  try {
    const parsed = new URL(template.replaceAll("{id}", "123456"));
    return parsed.protocol === "https:";
  } catch {
    return false;
  }
}

function validCouponUrl(value) {
  if (!value) return true;

  try {
    return new URL(value).protocol === "https:";
  } catch {
    return false;
  }
}

function validWeidianUrl(value) {
  try {
    const parsed = new URL(String(value || "").trim());
    if (parsed.protocol !== "https:" || !/(^|\\.)weidian\\.com$/i.test(parsed.hostname)) return false;
    const id = parsed.searchParams.get("itemID") || parsed.searchParams.get("id");
    return Boolean(id && /^\\d{5,}$/.test(id) && !/[.…]/.test(id));
  } catch {
    return false;
  }
}
function normalizeProductUrl(value) {
  try {
    const url = new URL(String(value || "").trim());
    url.protocol = "https:";
    url.hostname = url.hostname.toLowerCase().replace(/^www\./, "");
    url.hash = "";
    for (const key of [...url.searchParams.keys()]) {
      if (/^(utm_.+|fbclid|gclid|spm|from|ref|source)$/i.test(key)) url.searchParams.delete(key);
    }
    url.searchParams.sort();
    url.pathname = url.pathname.replace(/\/+$/, "") || "/";
    return url.toString().replace(/\/$/, "");
  } catch {
    return String(value || "").trim().replace(/\s+/g, "").toLowerCase();
  }
}

function findDuplicateProductUrl(productUrl, exceptId = null) {
  const normalized = normalizeProductUrl(productUrl);
  if (!normalized) return null;
  const rows = db.prepare("SELECT id, title, product_url FROM products WHERE product_url <> ''").all();
  return rows.find(row =>
    (exceptId === null || Number(row.id) !== Number(exceptId)) &&
    normalizeProductUrl(row.product_url) === normalized
  ) || null;
}

async function notifyDiscordNewProduct(product, id) {
  const token = process.env.DISCORD_BOT_TOKEN;
  const channelId = process.env.DISCORD_CHANNEL_ID || "1578481767093108737";
  if (!token || !channelId) return;

  const siteUrl = (process.env.YEXIO_PUBLIC_URL || "https://yexio.onrender.com").replace(/\/$/, "");
  const productPage = siteUrl + "/produit.html?id=" + encodeURIComponent(id);
  const buyUrl = /^https:\/\//i.test(product.product_url || "") ? product.product_url : productPage;
  const spreadsheetUrl = process.env.DISCORD_SPREADSHEET_URL || siteUrl + "/catalogue.html";
  let imageUrl = clean(product.image, 1000);
  if (imageUrl && imageUrl.startsWith("/")) imageUrl = siteUrl + imageUrl;
  if (!/^https:\/\//i.test(imageUrl)) imageUrl = "";

  const embed = {
    title: clean(product.title, 256) || "Nouvel article YEXIO",
    url: productPage,
    color: 0x8B5CF6,
    fields: [
      { name: "Category", value: clean(product.category, 100) || "Other", inline: true },
      ...(product.seller ? [{ name: "Seller", value: clean(product.seller, 100), inline: true }] : [])
    ],
    footer: { text: "YEXIO • New product" }
  };
  if (imageUrl) embed.image = { url: imageUrl };

  try {
    const response = await fetch("https://discord.com/api/v10/channels/" + encodeURIComponent(channelId) + "/messages", {
      method: "POST",
      headers: { "Authorization": "Bot " + token, "Content-Type": "application/json" },
      body: JSON.stringify({
        embeds: [embed],
        components: [{ type: 1, components: [
          { type: 2, style: 5, label: "🛒 Buy", url: buyUrl },
          { type: 2, style: 5, label: "📊 View Spreadsheet", url: spreadsheetUrl }
        ] }]
      })
    });
    if (!response.ok) {
      const details = await response.text().catch(() => "");
      console.error("Discord publication échouée :", response.status, details.slice(0, 500));
    }
  } catch (error) {
    console.error("Discord publication impossible :", error);
  }
}
function productValues(body) {
  const weight = Number(body.weight_g);
  const weightValue = Number.isFinite(weight) && weight > 0
    ? weight
    : null;

  return {
    title: clean(body.title, 120),
    category: clean(body.category, 60),
    price: clean(body.price, 40),
    agent: clean(body.agent, 80),
    seller: clean(body.seller, 100),
    product_url: clean(body.product_url, 1000),
    image: clean(body.image, 1000),
    description: clean(body.description, 3000),
    sizes: clean(body.sizes, 300),
    colors: clean(body.colors, 300),
    qc_images: JSON.stringify(
      Array.isArray(body.qc_images)
        ? body.qc_images.slice(0, 30)
            .map(url => clean(url, 1000))
            .filter(Boolean)
        : []
    ),
    weight_g: weightValue,
    weight_source: clean(body.weight_source, 30)
  };
}

app.get("/api/status", (_req, res) => {
  res.json({ success: true, message: "YEXIO fonctionne !" });
});

/* FAQ publique et administration */
app.get("/api/faq", (_req, res) => {
  res.json(db.prepare(
    "SELECT id,question,answer FROM faqs WHERE active=1 ORDER BY position ASC,id ASC"
  ).all());
});

app.get("/api/admin/faq", adminOnly, (_req, res) => {
  res.json(db.prepare(
    "SELECT * FROM faqs ORDER BY position ASC,id ASC"
  ).all());
});

app.post("/api/admin/faq", adminOnly, (req, res) => {
  const question = clean(req.body.question, 240);
  const answer = clean(req.body.answer, 5000);
  if (!question || !answer) {
    return res.status(400).json({error:"La question et la réponse sont obligatoires."});
  }
  const position = Number(req.body.position) || 0;
  const info = db.prepare(
    "INSERT INTO faqs(question,answer,active,position) VALUES(?,?,1,?)"
  ).run(question,answer,position);
  res.json({success:true,id:Number(info.lastInsertRowid)});
});

app.put("/api/admin/faq/:id", adminOnly, (req, res) => {
  const question = clean(req.body.question, 240);
  const answer = clean(req.body.answer, 5000);
  const active = req.body.active === false || req.body.active === 0 ? 0 : 1;
  const position = Number(req.body.position) || 0;
  if (!question || !answer) {
    return res.status(400).json({error:"La question et la réponse sont obligatoires."});
  }
  const info = db.prepare(
    "UPDATE faqs SET question=?,answer=?,active=?,position=? WHERE id=?"
  ).run(question,answer,active,position,Number(req.params.id));
  if (!info.changes) return res.status(404).json({error:"Question introuvable."});
  res.json({success:true});
});

app.delete("/api/admin/faq/:id", adminOnly, (req, res) => {
  const info = db.prepare("DELETE FROM faqs WHERE id=?").run(Number(req.params.id));
  if (!info.changes) return res.status(404).json({error:"Question introuvable."});
  res.json({success:true});
});

app.get("/api/categories", (_req, res) => res.json(categories));

// AGENTS
app.get("/api/agents", (_req, res) => {
  res.json(
    db.prepare(
      "SELECT id,name,url_template,coupon_url,coupon_code FROM agents ORDER BY name"
    ).all()
  );
});

app.post("/api/agents", adminOnly, (req, res) => {
  const name = clean(req.body.name, 80);
  const template = clean(req.body.url_template, 1000);
  const couponUrl = clean(req.body.coupon_url, 1000);
  const couponCode = clean(req.body.coupon_code, 80);

  if (!name) {
    return res.status(400).json({ error: "Nom obligatoire." });
  }

  if (!validAgentTemplate(template)) {
    return res.status(400).json({
      error: "Le modèle doit être une URL HTTPS contenant {id}."
    });
  }

  if (!validCouponUrl(couponUrl)) {
    return res.status(400).json({
      error: "Le lien coupon doit être une URL HTTPS."
    });
  }

  try {
    const info = db.prepare(
      "INSERT INTO agents(name,url_template,coupon_url,coupon_code) VALUES(?,?,?,?)"
    ).run(name, template, couponUrl, couponCode);

    res.json({ success: true, id: Number(info.lastInsertRowid) });
  } catch {
    res.status(409).json({ error: "Cet agent existe déjà." });
  }
});

app.put("/api/agents/:id", adminOnly, (req, res) => {
  const name = clean(req.body.name, 80);
  const template = clean(req.body.url_template, 1000);
  const couponUrl = clean(req.body.coupon_url, 1000);
  const couponCode = clean(req.body.coupon_code, 80);

  if (!name || !validAgentTemplate(template)) {
    return res.status(400).json({
      error: "Nom ou modèle d'URL invalide."
    });
  }

  if (!validCouponUrl(couponUrl)) {
    return res.status(400).json({
      error: "Le lien coupon doit être une URL HTTPS."
    });
  }

  try {
    const info = db.prepare(
      "UPDATE agents SET name=?,url_template=?,coupon_url=?,coupon_code=? WHERE id=?"
    ).run(name, template, couponUrl, couponCode, Number(req.params.id));

    if (!info.changes) {
      return res.status(404).json({ error: "Agent introuvable." });
    }

    res.json({ success: true });
  } catch {
    res.status(409).json({ error: "Ce nom d'agent existe déjà." });
  }
});

app.delete("/api/agents/:id", adminOnly, (req, res) => {
  const info = db.prepare(
    "DELETE FROM agents WHERE id=?"
  ).run(Number(req.params.id));

  if (!info.changes) {
    return res.status(404).json({ error: "Agent introuvable." });
  }

  res.json({ success: true });
});

// COMPTES
app.post("/api/register", authLimit, async (req, res) => {
  const username = clean(req.body.username, 24);
  const password = String(req.body.password || "");

  if (!/^[a-zA-Z0-9_-]{3,24}$/.test(username)) {
    return res.status(400).json({
      error: "Le pseudo doit contenir 3 à 24 caractères."
    });
  }

  if (password.length < 8 || password.length > 100) {
    return res.status(400).json({
      error: "Le mot de passe doit contenir au moins 8 caractères."
    });
  }

  if (!process.env.JWT_SECRET) {
    return res.status(503).json({
      error: "JWT_SECRET n'est pas configurée."
    });
  }

  try {
    const hash = await bcrypt.hash(password, 12);

    const createUser = db.transaction(() => {
      const count = db.prepare(
        "SELECT COUNT(*) AS n FROM users"
      ).get().n;

      const role = count === 0 ? "admin" : "user";

      const info = db.prepare(
        "INSERT INTO users(username,password_hash,role) VALUES(?,?,?)"
      ).run(username, hash, role);

      return {
        id: Number(info.lastInsertRowid),
        role
      };
    });

    const created = createUser();

    const token = jwt.sign(
      { userId: created.id },
      process.env.JWT_SECRET,
      { expiresIn: "30d" }
    );

    res.cookie("yexio_user", token, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      maxAge: 30 * 24 * 60 * 60 * 1000
    });

    res.json({
      success: true,
      username,
      role: created.role,
      isAdmin: created.role === "admin"
    });
  } catch (error) {
    if (error.code === "SQLITE_CONSTRAINT_UNIQUE") {
      return res.status(409).json({
        error: "Ce pseudo est déjà utilisé."
      });
    }

    console.error("Erreur inscription :", error);
    res.status(500).json({
      error: "Impossible de créer le compte."
    });
  }
});

app.post("/api/user/login", authLimit, async (req, res) => {
  const username = clean(req.body.username, 24);
  const password = String(req.body.password || "");

  if (!process.env.JWT_SECRET) {
    return res.status(503).json({
      error: "JWT_SECRET n'est pas configurée."
    });
  }

  const user = db.prepare(
    "SELECT * FROM users WHERE username=?"
  ).get(username);

  if (!user || !(await bcrypt.compare(password, user.password_hash))) {
    return res.status(401).json({
      error: "Pseudo ou mot de passe incorrect."
    });
  }

  const token = jwt.sign(
    { userId: user.id },
    process.env.JWT_SECRET,
    { expiresIn: "30d" }
  );

  res.cookie("yexio_user", token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    maxAge: 30 * 24 * 60 * 60 * 1000
  });

  res.json({
    success: true,
    username: user.username,
    role: user.role,
    isAdmin: user.role === "admin"
  });
});

app.get("/api/user/me", userOnly, (req, res) => {
  res.json({
    success: true,
    username: req.user.username,
    role: req.user.role,
    isAdmin: req.user.role === "admin"
  });
});

app.post("/api/user/logout", (_req, res) => {
  res.clearCookie("yexio_user");
  res.clearCookie("yexio_admin");
  res.json({ success: true });
});

app.post("/api/login", (_req, res) => {
  res.status(410).json({
    error: "Utilise la connexion du site."
  });
});

app.post("/api/logout", (_req, res) => {
  res.clearCookie("yexio_user");
  res.clearCookie("yexio_admin");
  res.json({ success: true });
});

app.get("/api/admin/check", adminOnly, (_req, res) => {
  res.json({ success: true });
});


app.post("/api/admin/chinagrails/preview", adminOnly, async (req, res) => {
  try {
    const raw = clean(req.body?.url, 2000);
    const parsed = new URL(raw);
    if (parsed.protocol !== "https:" || !/(^|\.)chinagrails\.com$/i.test(parsed.hostname)) {
      return res.status(400).json({error:"Entre un lien HTTPS valide de chinagrails.com."});
    }
    const response = await fetch(parsed.toString(), {
      headers: {"User-Agent":"Mozilla/5.0 (compatible; YEXIO importer/1.0)","Accept":"text/html,application/xhtml+xml"}
    });
    if (!response.ok) return res.status(502).json({error:"ChinaGrails a répondu avec le code " + response.status + "."});
    const html = await response.text();
    const found = new Map();
    const absolute = value => {
      try { return new URL(String(value || ""), parsed).toString(); } catch { return ""; }
    };
    const add = item => {
      const title = clean(item.title || item.name, 180);
      if (!title) return;
      const source = absolute(item.url || item.product_url || item["@id"]);
      const imageValue = Array.isArray(item.image) ? item.image[0] : item.image;
      const image = absolute(typeof imageValue === "string" ? imageValue : imageValue?.url);
      const price = clean(item.price || item.offers?.price || "", 80);
      const key = source || title.toLowerCase();
      if (!found.has(key)) found.set(key, {
        title, source_url:source, product_url:source, image,
        price, category:"Autre", seller:"ChinaGrails"
      });
    };
    for (const match of html.matchAll(/<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
      try {
        const data = JSON.parse(match[1]);
        const walk = value => {
          if (!value) return;
          if (Array.isArray(value)) return value.forEach(walk);
          if (typeof value !== "object") return;
          if (value["@type"] === "Product" || (Array.isArray(value["@type"]) && value["@type"].includes("Product"))) add(value);
          if (value.itemListElement) walk(value.itemListElement);
          if (value.item) walk(value.item);
          if (value["@graph"]) walk(value["@graph"]);
        };
        walk(data);
      } catch {}
    }
    // Fallback: parse product links with their nearby image and visible title.
    if (!found.size) {
      for (const match of html.matchAll(/<a\b[^>]*href=["']([^"']*(?:\/item\/|\/product\/)[^"']*)["'][^>]*>([\s\S]*?)<\/a>/gi)) {
        const href = absolute(match[1]);
        const body = match[2];
        const img = body.match(/<img\b[^>]*(?:src|data-src)=["']([^"']+)["'][^>]*>/i);
        const alt = body.match(/<img\b[^>]*alt=["']([^"']+)["']/i);
        const title = (alt?.[1] || body.replace(/<[^>]+>/g," ").replace(/\s+/g," ")).trim();
        if (href && title) add({title,url:href,image:img?.[1] || ""});
      }
    }
    return res.json({
      items:[...found.values()].slice(0,200),
      message:found.size ? "" : "La page ne contient pas de fiches produits lisibles directement. ChinaGrails peut charger les articles avec JavaScript ou bloquer l’accès automatique."
    });
  } catch (error) {
    console.error("Import ChinaGrails :", error);
    return res.status(400).json({error:"Lien invalide ou page inaccessible."});
  }
});

// PRODUITS
app.get("/api/products", async (_req, res) => {
  if (supabase) {
    const { data, error } = await supabase
      .from("products")
      .select("*")
      .order("created_at", { ascending: false });
    if (error) {
      console.error("Supabase produits :", error);
      return res.status(500).json({ error: "Impossible de charger les articles." });
    }
    return res.json((data || []).map(productRow));
  }

  const rows = db.prepare(
    "SELECT * FROM products ORDER BY created_at DESC"
  ).all().map(productRow);
  res.json(rows);
});

app.get("/api/products/:id", async (req, res) => {
  let p;

  if (supabase) {
    const { data, error } = await supabase
      .from("products")
      .select("*")
      .eq("id", Number(req.params.id))
      .maybeSingle();
    if (error) {
      console.error("Supabase article :", error);
      return res.status(500).json({ error: "Impossible de charger cet article." });
    }
    p = productRow(data);
  } else {
    p = productRow(
      db.prepare("SELECT * FROM products WHERE id=?").get(Number(req.params.id))
    );
  }

  if (!p) {
    return res.status(404).json({ error: "Article introuvable." });
  }

  const reviews = db.prepare(`
    SELECT id,author,rating,comment,photo,created_at
    FROM reviews
    WHERE product_id=? AND status='approved'
    ORDER BY created_at DESC
  `).all(p.id);

  res.json({ ...p, reviews });
});

app.post("/api/upload", adminOnly, (req, res, next) => {
  upload.single("image")(req, res, error => {
    if (!error) return next();
    if (error.code === "LIMIT_FILE_SIZE") return res.status(413).json({ error: "Photo trop lourde. Taille maximale : 15 Mo." });
    return res.status(400).json({ error: error.message || "Impossible de lire cette image." });
  });
}, async (req, res) => {
  if (!req.file) return res.status(400).json({ error: "Aucune photo reçue. Réessaie avec un fichier JPG, PNG, WEBP ou GIF." });

  if (!supabase) return res.json({ url: "/uploads/" + req.file.filename });

  try {
    const fileBuffer = await fs.promises.readFile(req.file.path);
    const storagePath = "products/" + req.file.filename;
    const { error } = await supabase.storage.from("yexio-images").upload(storagePath, fileBuffer, {
      contentType: req.file.mimetype,
      upsert: false
    });
    if (error) throw error;
    const { data } = supabase.storage.from("yexio-images").getPublicUrl(storagePath);
    await fs.promises.unlink(req.file.path).catch(() => {});
    return res.json({ url: data.publicUrl });
  } catch (error) {
    await fs.promises.unlink(req.file.path).catch(() => {});
    console.error("Erreur stockage Supabase :", error);
    return res.status(502).json({ error: "Impossible d'enregistrer la photo dans le stockage permanent." });
  }
});

function supabaseProductValues(values) {
  return {
    ...values,
    qc_images: JSON.parse(values.qc_images || "[]")
  };
}

async function findSupabaseDuplicate(productUrl, exceptId = null) {
  const normalized = normalizeProductUrl(productUrl);
  if (!normalized) return null;
  const { data, error } = await supabase
    .from("products")
    .select("id,title,product_url")
    .neq("product_url", "");
  if (error) throw error;
  return (data || []).find(row =>
    (exceptId === null || Number(row.id) !== Number(exceptId)) &&
    normalizeProductUrl(row.product_url) === normalized
  ) || null;
}

// API privée utilisée uniquement par YEXIO Importer.
app.post("/api/importer/products", async (req, res) => {
  const configured = String(process.env.YEXIO_IMPORT_SECRET || "");
  const supplied = String(req.headers.authorization || "").replace(/^Bearer\s+/i, "");
  if (!configured || !supplied || supplied.length !== configured.length ||
      !crypto.timingSafeEqual(Buffer.from(supplied), Buffer.from(configured))) {
    return res.status(401).json({ error: "Connexion importateur refusée." });
  }

  const items = Array.isArray(req.body?.items) ? req.body.items : [];
  if (!items.length || items.length > 100) {
    return res.status(400).json({ error: "Envoie entre 1 et 100 articles par lot." });
  }

  const results = [];
  for (const raw of items) {
    const b = productValues(raw || {});
    if (!b.title || !categories.includes(b.category) || !validWeidianUrl(b.product_url)) {
      results.push({ success: false, title: b.title || "", error: "Nom, catégorie ou lien Weidian invalide." });
      continue;
    }
    try {
      let id;
      if (supabase) {
        const duplicate = await findSupabaseDuplicate(b.product_url);
        if (duplicate) {
          results.push({ success: false, title: b.title, duplicate: true, error: "Lien déjà présent dans YEXIO." });
          continue;
        }
        const { data, error } = await supabase.from("products")
          .insert(supabaseProductValues(b)).select("id").single();
        if (error) throw error;
        id = Number(data.id);
      } else {
        const duplicate = findDuplicateProductUrl(b.product_url);
        if (duplicate) {
          results.push({ success: false, title: b.title, duplicate: true, error: "Lien déjà présent dans YEXIO." });
          continue;
        }
        const info = db.prepare(`
          INSERT INTO products(title,category,price,agent,seller,product_url,image,description,
            sizes,colors,qc_images,weight_g,weight_source)
          VALUES(@title,@category,@price,@agent,@seller,@product_url,@image,@description,
            @sizes,@colors,@qc_images,@weight_g,@weight_source)
        `).run(b);
        id = Number(info.lastInsertRowid);
      }
      void notifyDiscordNewProduct(b, id);
      results.push({ success: true, id, title: b.title });
    } catch (error) {
      console.error("Import externe échoué :", error);
      results.push({ success: false, title: b.title, error: "Erreur d'enregistrement." });
    }
  }
  res.json({
    success: true,
    imported: results.filter(x => x.success).length,
    skipped: results.filter(x => !x.success).length,
    results
  });
});

app.post("/api/products", adminOnly, async (req, res) => {
  const b = productValues(req.body || {});
  if (!b.title || !categories.includes(b.category)) {
    return res.status(400).json({ error: "Titre et catégorie valides obligatoires." });
  }

  try {
    if (supabase) {
      const duplicate = await findSupabaseDuplicate(b.product_url);
      if (duplicate && req.body?.forceDuplicate !== true) return res.status(409).json({
        error: `Ce lien est déjà utilisé par « ${duplicate.title} » (article #${duplicate.id}).`,
        duplicateId: duplicate.id
      });

      const { data, error } = await supabase
        .from("products")
        .insert(supabaseProductValues(b))
        .select("id")
        .single();
      if (error) throw error;
      void notifyDiscordNewProduct(b, Number(data.id));
      return res.json({ success: true, id: Number(data.id) });
    }

    const duplicate = findDuplicateProductUrl(b.product_url);
    if (duplicate && req.body?.forceDuplicate !== true) return res.status(409).json({
      error: `Ce lien est déjà utilisé par « ${duplicate.title} » (article #${duplicate.id}).`,
      duplicateId: duplicate.id
    });

    const info = db.prepare(`
      INSERT INTO products(
        title,category,price,agent,seller,product_url,image,description,
        sizes,colors,qc_images,weight_g,weight_source
      ) VALUES(
        @title,@category,@price,@agent,@seller,@product_url,@image,@description,
        @sizes,@colors,@qc_images,@weight_g,@weight_source
      )
    `).run(b);
    void notifyDiscordNewProduct(b, Number(info.lastInsertRowid));
    return res.json({ success: true, id: Number(info.lastInsertRowid) });
  } catch (error) {
    console.error("Erreur ajout article :", error);
    return res.status(500).json({
      error: "Erreur Supabase/SQLite : " + (error?.message || "impossible d'enregistrer l'article.")
    });
  }
});

app.put("/api/products/:id", adminOnly, async (req, res) => {
  const b = productValues(req.body || {});
  if (!b.title || !categories.includes(b.category)) {
    return res.status(400).json({ error: "Titre et catégorie valides obligatoires." });
  }

  try {
    if (supabase) {
      const duplicate = await findSupabaseDuplicate(b.product_url, req.params.id);
      if (duplicate && req.body?.forceDuplicate !== true) return res.status(409).json({
        error: `Ce lien est déjà utilisé par « ${duplicate.title} » (article #${duplicate.id}).`,
        duplicateId: duplicate.id
      });

      const { data, error } = await supabase
        .from("products")
        .update(supabaseProductValues(b))
        .eq("id", Number(req.params.id))
        .select("id")
        .maybeSingle();
      if (error) throw error;
      if (!data) return res.status(404).json({ error: "Article introuvable." });
      return res.json({ success: true });
    }

    const duplicate = findDuplicateProductUrl(b.product_url, req.params.id);
    if (duplicate && req.body?.forceDuplicate !== true) return res.status(409).json({
      error: `Ce lien est déjà utilisé par « ${duplicate.title} » (article #${duplicate.id}).`,
      duplicateId: duplicate.id
    });

    const info = db.prepare(`
      UPDATE products SET
        title=@title,category=@category,price=@price,agent=@agent,seller=@seller,
        product_url=@product_url,image=@image,description=@description,
        sizes=@sizes,colors=@colors,qc_images=@qc_images,
        weight_g=@weight_g,weight_source=@weight_source
      WHERE id=@id
    `).run({ ...b, id: Number(req.params.id) });
    if (!info.changes) return res.status(404).json({ error: "Article introuvable." });
    return res.json({ success: true });
  } catch (error) {
    console.error("Erreur modification article :", error);
    return res.status(500).json({ error: "Impossible de modifier cet article." });
  }
});

app.delete("/api/products/:id", adminOnly, async (req, res) => {
  const id = Number(req.params.id);

  if (supabase) {
    const { data, error } = await supabase
      .from("products")
      .delete()
      .eq("id", id)
      .select("id")
      .maybeSingle();
    if (error) {
      console.error("Erreur suppression article :", error);
      return res.status(500).json({ error: "Impossible de supprimer cet article." });
    }
    if (!data) return res.status(404).json({ error: "Article introuvable." });
    return res.json({ success: true });
  }

  const remove = db.transaction(() => {
    db.prepare("DELETE FROM reviews WHERE product_id=?").run(id);
    return db.prepare("DELETE FROM products WHERE id=?").run(id);
  });
  const info = remove();
  if (!info.changes) return res.status(404).json({ error: "Article introuvable." });
  res.json({ success: true });
});

// VENDEURS : fiches publiques et gestion administrateur.
app.get("/api/sellers", async (_req, res) => {
  try {
    if (supabase) {
      const { data, error } = await supabase.from("sellers").select("*")
        .order("featured", { ascending: false }).order("position", { ascending: true });
      if (error) throw error;
      return res.json(data || []);
    }
    return res.json(db.prepare("SELECT * FROM sellers ORDER BY featured DESC, position ASC, id ASC").all());
  } catch (error) {
    console.error("Chargement vendeurs :", error);
    return res.status(500).json({ error: "Impossible de charger les vendeurs." });
  }
});

app.post("/api/admin/sellers", adminOnly, async (req, res) => {
  const name = clean(req.body.name, 100);
  const image = clean(req.body.image, 1000);
  const description = clean(req.body.description, 2000);
  const position = Math.max(0, Number(req.body.position) || 0);
  const featured = req.body.featured === true || req.body.featured === 1;
  if (!name) return res.status(400).json({ error: "Le nom du vendeur est obligatoire." });
  try {
    if (supabase) {
      const { data, error } = await supabase.from("sellers")
        .insert({ name, image, description, position, featured: featured ? 1 : 0 })
        .select("id").single();
      if (error) throw error;
      return res.json({ success: true, id: data.id });
    }
    const info = db.prepare("INSERT INTO sellers(name,image,description,position,featured) VALUES(?,?,?,?,?)")
      .run(name,image,description,position,featured ? 1 : 0);
    return res.json({ success: true, id: Number(info.lastInsertRowid) });
  } catch (error) {
    console.error("Ajout vendeur :", error);
    return res.status(500).json({ error: "Impossible d'ajouter ce vendeur." });
  }
});

app.put("/api/admin/sellers/:id", adminOnly, async (req, res) => {
  const id = Number(req.params.id);
  const name = clean(req.body.name, 100);
  if (!Number.isInteger(id) || id <= 0 || !name) return res.status(400).json({ error: "Informations du vendeur invalides." });
  const values = {
    name, image: clean(req.body.image, 1000),
    description: clean(req.body.description, 2000),
    position: Math.max(0, Number(req.body.position) || 0),
    featured: req.body.featured === true || req.body.featured === 1 ? 1 : 0
  };
  try {
    if (supabase) {
      const { data, error } = await supabase.from("sellers").update(values).eq("id", id).select("id").maybeSingle();
      if (error) throw error;
      if (!data) return res.status(404).json({ error: "Vendeur introuvable." });
    } else {
      const info = db.prepare("UPDATE sellers SET name=?,image=?,description=?,position=?,featured=? WHERE id=?")
        .run(values.name,values.image,values.description,values.position,values.featured,id);
      if (!info.changes) return res.status(404).json({ error: "Vendeur introuvable." });
    }
    return res.json({ success: true });
  } catch (error) {
    console.error("Modification vendeur :", error);
    return res.status(500).json({ error: "Impossible de modifier ce vendeur." });
  }
});

app.delete("/api/admin/sellers/:id", adminOnly, async (req, res) => {
  const id = Number(req.params.id);
  try {
    if (supabase) {
      const { data, error } = await supabase.from("sellers").delete().eq("id", id).select("id").maybeSingle();
      if (error) throw error;
      if (!data) return res.status(404).json({ error: "Vendeur introuvable." });
    } else {
      const info = db.prepare("DELETE FROM sellers WHERE id=?").run(id);
      if (!info.changes) return res.status(404).json({ error: "Vendeur introuvable." });
    }
    return res.json({ success: true });
  } catch (error) {
    console.error("Suppression vendeur :", error);
    return res.status(500).json({ error: "Impossible de supprimer ce vendeur." });
  }
});

// FAVORIS : chaque compte retrouve sa liste après reconnexion.
app.get("/api/favorites", userOnly, async (req, res) => {
  try {
    if (supabase) {
      const { data, error } = await supabase.from("favorites").select("product_id")
        .eq("user_id", req.user.id);
      if (error) throw error;
      return res.json((data || []).map(row => Number(row.product_id)));
    }
    return res.json(db.prepare("SELECT product_id FROM favorites WHERE user_id=? ORDER BY created_at DESC")
      .all(req.user.id).map(row => Number(row.product_id)));
  } catch (error) {
    console.error("Lecture favoris :", error);
    return res.status(500).json({ error: "Impossible de charger les favoris." });
  }
});

app.post("/api/favorites/:productId", userOnly, async (req, res) => {
  const productId = Number(req.params.productId);
  if (!Number.isInteger(productId) || productId <= 0) return res.status(400).json({ error: "Article invalide." });
  try {
    if (supabase) {
      const { data: product, error: productError } = await supabase.from("products").select("id")
        .eq("id", productId).maybeSingle();
      if (productError) throw productError;
      if (!product) return res.status(404).json({ error: "Article introuvable." });
      const { error } = await supabase.from("favorites")
        .upsert({ user_id: req.user.id, product_id: productId }, { onConflict: "user_id,product_id", ignoreDuplicates: true });
      if (error) throw error;
    } else {
      if (!db.prepare("SELECT id FROM products WHERE id=?").get(productId)) return res.status(404).json({ error: "Article introuvable." });
      db.prepare("INSERT OR IGNORE INTO favorites(user_id,product_id) VALUES(?,?)").run(req.user.id,productId);
    }
    return res.json({ success: true });
  } catch (error) {
    console.error("Ajout favori :", error);
    return res.status(500).json({ error: "Impossible d'ajouter cet article aux favoris." });
  }
});

app.delete("/api/favorites/:productId", userOnly, async (req, res) => {
  const productId = Number(req.params.productId);
  try {
    if (supabase) {
      const { error } = await supabase.from("favorites").delete()
        .eq("user_id", req.user.id).eq("product_id", productId);
      if (error) throw error;
    } else {
      db.prepare("DELETE FROM favorites WHERE user_id=? AND product_id=?").run(req.user.id,productId);
    }
    return res.json({ success: true });
  } catch (error) {
    console.error("Suppression favori :", error);
    return res.status(500).json({ error: "Impossible de retirer cet article des favoris." });
  }
});

// OUTFITS : une photo par Outfit, sans titre ni description.
function getOutfits(_req, res) {
  try {
    const outfits = db.prepare(
      "SELECT id, image, created_at FROM outfits ORDER BY created_at DESC, id DESC"
    ).all();

    return res.json(Array.isArray(outfits) ? outfits : []);
  } catch (error) {
    console.error("Erreur lecture Outfits :", error);
    return res.status(500).json({
      error: "Impossible de charger les Outfits."
    });
  }
}

app.get("/api/outfits", getOutfits);
app.get("/api/admin/outfits", adminOnly, getOutfits);

function addOutfit(req, res) {
  const file = Array.isArray(req.files) ? req.files[0] : null;

  if (!file) {
    return res.status(400).json({
      error: "Sélectionne une photo valide."
    });
  }

  try {
    const imageUrl = "/uploads/" + file.filename;

    const info = db.prepare(
      "INSERT INTO outfits (image) VALUES (?)"
    ).run(imageUrl);

    return res.json({
      success: true,
      id: Number(info.lastInsertRowid),
      image: imageUrl
    });
  } catch (error) {
    fs.unlink(file.path, () => {});
    console.error("Erreur ajout Outfit :", error);

    return res.status(500).json({
      error: "Impossible d'enregistrer cette photo."
    });
  }
}

const outfitUpload = upload.any();

app.post("/api/outfits", adminOnly, outfitUpload, addOutfit);
app.post("/api/admin/outfits", adminOnly, outfitUpload, addOutfit);

function deleteOutfit(req, res) {
  const id = Number(req.params.id);

  if (!Number.isInteger(id) || id <= 0) {
    return res.status(400).json({
      error: "Identifiant Outfit invalide."
    });
  }

  const outfit = db.prepare(
    "SELECT id, image FROM outfits WHERE id=?"
  ).get(id);

  if (!outfit) {
    return res.status(404).json({
      error: "Outfit introuvable."
    });
  }

  db.prepare("DELETE FROM outfits WHERE id=?").run(id);

  const filename = path.basename(outfit.image || "");
  const filePath = path.join(uploadDir, filename);

  if (filename && fs.existsSync(filePath)) {
    fs.unlink(filePath, error => {
      if (error) console.error("Suppression photo Outfit :", error);
    });
  }

  return res.json({ success: true });
}

app.delete("/api/outfits/:id", adminOnly, deleteOutfit);
app.delete("/api/admin/outfits/:id", adminOnly, deleteOutfit);

// AVIS
app.post("/api/reviews", userOnly, (req, res) => {
  const b = req.body || {};
  const productId = Number(b.product_id);
  const rating = Number(b.rating);

  if (!db.prepare(
    "SELECT id FROM products WHERE id=?"
  ).get(productId)) {
    return res.status(404).json({
      error: "Article introuvable."
    });
  }

  if (
    !Number.isInteger(rating) ||
    rating < 1 ||
    rating > 5 ||
    clean(b.comment, 1000).length < 3
  ) {
    return res.status(400).json({
      error: "Note ou commentaire invalide."
    });
  }

  db.prepare(`
    INSERT INTO reviews(product_id,author,rating,comment,photo,status)
    VALUES(?,?,?,?,?,'pending')
  `).run(
    productId,
    req.user.username,
    rating,
    clean(b.comment, 1000),
    ""
  );

  res.json({
    success: true,
    message: "Avis envoyé. Il sera visible après validation."
  });
});

app.get("/api/admin/reviews", adminOnly, (_req, res) => {
  res.json(
    db.prepare(
      "SELECT * FROM reviews ORDER BY created_at DESC"
    ).all()
  );
});

app.patch("/api/admin/reviews/:id", adminOnly, (req, res) => {
  const status = req.body.status;

  if (!["approved", "rejected"].includes(status)) {
    return res.status(400).json({
      error: "Statut invalide."
    });
  }

  const info = db.prepare(
    "UPDATE reviews SET status=? WHERE id=?"
  ).run(status, Number(req.params.id));

  if (!info.changes) {
    return res.status(404).json({
      error: "Avis introuvable."
    });
  }

  res.json({ success: true });
});

// IMPORT WEIDIAN / REPSAPI

// Taux CNY -> EUR mis en cache pendant une heure.
// Si le service de taux est indisponible, CNY_EUR_RATE peut être
// défini dans les variables d'environnement Render.
let cachedCnyEurRate = null;
let cachedCnyEurRateAt = 0;

async function getCnyToEurRate() {
  const now = Date.now();

  if (
    cachedCnyEurRate &&
    now - cachedCnyEurRateAt < 60 * 60 * 1000
  ) {
    return cachedCnyEurRate;
  }

  try {
    const response = await fetch(
      "https://api.frankfurter.app/latest?from=CNY&to=EUR",
      { signal: AbortSignal.timeout(10000) }
    );

    if (!response.ok) {
      throw new Error("Service de taux indisponible.");
    }

    const data = await response.json();
    const rate = Number(data?.rates?.EUR);

    if (!Number.isFinite(rate) || rate <= 0) {
      throw new Error("Taux CNY/EUR invalide.");
    }

    cachedCnyEurRate = rate;
    cachedCnyEurRateAt = now;

    return rate;
  } catch (error) {
    const fallbackRate = Number(process.env.CNY_EUR_RATE);

    if (Number.isFinite(fallbackRate) && fallbackRate > 0) {
      return fallbackRate;
    }

    throw new Error(
      "Impossible d'obtenir le taux CNY/EUR. Réessaie plus tard ou configure CNY_EUR_RATE."
    );
  }
}

app.get("/api/qc", adminOnly, async (req, res) => {
  const url = String(req.query.url || "");

  if (!validWeidianUrl(url)) {
    return res.status(400).json({
      error: "Seuls les liens Weidian HTTPS sont acceptés."
    });
  }

  if (!process.env.REPSAPI_KEY) {
    return res.status(503).json({
      error: "REPSAPI_KEY n'est pas configurée sur le serveur."
    });
  }

  try {
    const response = await fetch(
      "https://repsapi.pl/v1/qc?url=" + encodeURIComponent(url),
      {
        headers: {
          Authorization: "Bearer " + process.env.REPSAPI_KEY
        },
        signal: AbortSignal.timeout(20000)
      }
    );

    const data = await response.json().catch(() => ({}));
    res.status(response.status).json(data);
  } catch {
    res.status(502).json({
      error: "Impossible de contacter RepsAPI."
    });
  }
});

app.get("/api/lookup", adminOnly, async (req, res) => {
  const url = String(req.query.url || "");

  if (!validWeidianUrl(url)) {
    return res.status(400).json({error:"Seuls les liens Weidian HTTPS sont acceptés."});
  }
  if (!process.env.REPSAPI_KEY) {
    return res.status(503).json({error:"REPSAPI_KEY n'est pas configurée sur le serveur."});
  }

  try {
    const response = await fetch(
      "https://repsapi.pl/v1/lookup?url=" + encodeURIComponent(url) + "&currency=EUR",
      {
        headers:{Authorization:"Bearer " + process.env.REPSAPI_KEY},
        signal:AbortSignal.timeout(20000)
      }
    );
    const data = await response.json().catch(() => ({}));
    if (!response.ok) return res.status(response.status).json(data);

    const measuredWeight = Number(data?.warehouse?.weight_g);
    const estimatedWeight = Number(data?.weight_estimate?.grams);
    const weight = Number.isFinite(measuredWeight) && measuredWeight > 0
      ? measuredWeight
      : Number.isFinite(estimatedWeight) && estimatedWeight > 0
        ? estimatedWeight : null;
    const weightSource = weight === null ? "" : measuredWeight > 0 ? "measured" : (data?.weight_estimate?.source || "estimated");

    // RepsAPI renvoie price_local comme { low, high, currency }.
    // On prend le prix bas réel converti en EUR, jamais une valeur fixe.
    const localLow = Number(data?.price_local?.low);
    const localHigh = Number(data?.price_local?.high);
    const priceEur = Number.isFinite(localLow) && localLow > 0
      ? localLow
      : Number.isFinite(localHigh) && localHigh > 0 ? localHigh : null;

    res.json({
      success:true,
      price:priceEur,
      price_eur:priceEur,
      price_currency:"EUR",
      weight_g:weight,
      weight_source:weightSource,
      raw:data
    });
  } catch (error) {
    console.error("Erreur lookup RepsAPI :",error);
    res.status(502).json({error:error.message || "Impossible de récupérer le prix ou le poids."});
  }
});

// Aperçu de partage par article : les robots sociaux lisent ces métadonnées côté serveur.
app.get("/partage/:id", async (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) return res.status(404).send("Article introuvable.");

    let product;
    if (supabase) {
      const { data, error } = await supabase.from("products").select("*").eq("id", id).maybeSingle();
      if (error) throw error;
      product = productRow(data);
    } else {
      product = productRow(db.prepare("SELECT * FROM products WHERE id=?").get(id));
    }
    if (!product) return res.status(404).send("Article introuvable.");

    const escHtml = value => String(value ?? "").replace(/[&<>"']/g, ch => ({
      "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;"
    }[ch]));
    const title = product.title || "Article YEXIO";
    const description = (product.description || "Découvre cet article sur YEXIO.").slice(0, 240);
    const image = /^https:\/\//i.test(product.image || "")
      ? product.image
      : "https://yexio.onrender.com/og-image.svg";
    const shareUrl = "https://yexio.onrender.com/partage/" + id;
    const targetUrl = "https://yexio.onrender.com/produit.html?id=" + id;

    res.type("html").send(`<!doctype html>
<html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escHtml(title)} — YEXIO</title>
<meta name="description" content="${escHtml(description)}">
<meta property="og:type" content="product"><meta property="og:site_name" content="YEXIO">
<meta property="og:url" content="${escHtml(shareUrl)}"><meta property="og:title" content="${escHtml(title)} — YEXIO">
<meta property="og:description" content="${escHtml(description)}"><meta property="og:image" content="${escHtml(image)}">
<meta property="og:image:width" content="1200"><meta property="og:image:height" content="630">
<meta name="twitter:card" content="summary_large_image"><meta name="twitter:title" content="${escHtml(title)} — YEXIO">
<meta name="twitter:description" content="${escHtml(description)}"><meta name="twitter:image" content="${escHtml(image)}">
<link rel="icon" href="/favicon.svg"><meta http-equiv="refresh" content="1;url=${escHtml(targetUrl)}">
</head><body style="margin:0;background:#090710;color:#fff;font:16px Arial;display:grid;place-items:center;min-height:100vh;text-align:center">
<div><h1>YEXIO</h1><p>Ouverture de ${escHtml(title)}…</p><a style="color:#c99aff" href="${escHtml(targetUrl)}">Voir l'article</a></div>
<script>location.replace(${JSON.stringify(targetUrl)});</script></body></html>`);
  } catch (error) {
    console.error("Erreur aperçu partage :", error);
    res.status(500).send("Impossible de préparer le partage de cet article.");
  }
});

// FICHIERS STATIQUES
app.use("/uploads", express.static(uploadDir));

// La page admin vérifie le même cookie et le même rôle que les API.
app.get("/admin.html", (req, res) => {
  try {
    const token = req.cookies.yexio_user;

    if (!token || !process.env.JWT_SECRET) {
      return res.redirect("/");
    }

    const payload = jwt.verify(token, process.env.JWT_SECRET);
    const user = db.prepare(
      "SELECT id,role FROM users WHERE id=?"
    ).get(payload.userId);

    if (!user || user.role !== "admin") {
      return res.redirect("/");
    }

    return res.sendFile(path.join(root, "admin.html"));
  } catch {
    return res.redirect("/");
  }
});

app.use(express.static(root, { index: false }));

app.get("*", (_req, res) => {
  res.sendFile(path.join(root, "index.html"));
});

void seedYishanProducts({ db, supabase });

const PORT = Number(process.env.PORT) || 3000;
app.listen(PORT, "0.0.0.0", () => {
  console.log(`YEXIO démarré sur le port ${PORT}`);
});

// Bot Discord : accueil des membres et système de tickets.
try {
  require("./discord-bot").startDiscordBot(db, supabase);
} catch (error) {
  console.error("Discord bot : démarrage impossible :", error);
}
