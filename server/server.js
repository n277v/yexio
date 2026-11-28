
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

const app = express();

app.set("trust proxy", 1);
app.use(express.json({ limit: "1mb" }));
app.use(cookieParser());

const root = path.join(__dirname, "..");
const dbPath = process.env.DB_PATH || path.join(root, "data", "yexio.sqlite");
const uploadDir = process.env.UPLOAD_DIR || path.join(root, "uploads");

fs.mkdirSync(path.dirname(dbPath), { recursive: true });
fs.mkdirSync(uploadDir, { recursive: true });

const db = new Database(dbPath);

db.pragma("journal_mode = WAL");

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
  name TEXT UNIQUE NOT NULL
);

CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'user',
  created_at TEXT DEFAULT CURRENT_TIMESTAMP
);
`);

try {
  db.prepare("ALTER TABLE users ADD COLUMN role TEXT NOT NULL DEFAULT 'user'").run();
} catch {}

try {
  db.prepare("ALTER TABLE agents ADD COLUMN url_template TEXT NOT NULL DEFAULT ''").run();
} catch {}

try {
  db.prepare("ALTER TABLE agents ADD COLUMN coupon_url TEXT NOT NULL DEFAULT ''").run();
} catch {}

try {
  db.prepare("ALTER TABLE products ADD COLUMN weight_g REAL").run();
} catch {}

try {
  db.prepare("ALTER TABLE products ADD COLUMN weight_source TEXT NOT NULL DEFAULT ''").run();
} catch {}

if (db.prepare("SELECT COUNT(*) AS n FROM users WHERE role='admin'").get().n === 0) {
  const first = db.prepare("SELECT id FROM users ORDER BY id ASC LIMIT 1").get();

  if (first) {
    db.prepare("UPDATE users SET role='admin' WHERE id=?").run(first.id);
  }
}

db.prepare("DELETE FROM agents WHERE name IN ('Nova','Shadow','Pixel')").run();

const agentCount = db.prepare("SELECT COUNT(*) AS total FROM agents").get();

if (agentCount.total === 0) {
  db.prepare(`
    INSERT INTO agents (name, url_template)
    VALUES (?, ?)
  `).run("Boonbuy", "https://boonbuy.com/product/weidian/{id}");
}

const categories = [
  "Pull",
  "Chaussure",
  "T-shirt",
  "Short",
  "Pantalon",
  "Casquette",
  "Montre",
  "Électronique",
  "Doudoune",
  "Veste",
  "Accessoire",
  "Autre"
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
  limits: {
    fileSize: 5 * 1024 * 1024,
    files: 1
  },
  fileFilter: (_req, file, cb) => {
    cb(
      null,
      ["image/jpeg", "image/png", "image/webp", "image/gif"].includes(file.mimetype)
    );
  }
});

function clean(value, max = 2000) {
  return String(value ?? "").trim().slice(0, max);
}

function adminOnly(req, res, next) {
  try {
    const token = req.cookies.yexio_admin;

    if (!token || !process.env.JWT_SECRET) {
      return res.status(401).json({
        error: "Connexion administrateur requise."
      });
    }

    const payload = jwt.verify(token, process.env.JWT_SECRET);

    const admin = payload.userId
      ? db.prepare("SELECT id, username, role FROM users WHERE id=?").get(payload.userId)
      : null;

    if (!admin || admin.role !== "admin") {
      return res.status(403).json({
        error: "Accès réservé à l'administrateur."
      });
    }

    req.admin = admin;
    next();
  } catch {
    res.status(401).json({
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
    res.status(401).json({
      error: "Session expirée. Reconnecte-toi."
    });
  }
}

function productRow(row) {
  if (!row) return null;

  let qc = [];

  try {
    qc = JSON.parse(row.qc_images || "[]");
  } catch {}

  return {
    ...row,
    qc_images: qc
  };
}

function validAgentTemplate(template) {
  if (!template || !template.includes("{id}")) {
    return false;
  }

  try {
    const test = new URL(template.replaceAll("{id}", "123456"));
    return test.protocol === "https:";
  } catch {
    return false;
  }
}

function validCouponUrl(value) {
  if (!value) return true;

  try {
    const parsed = new URL(value);
    return parsed.protocol === "https:";
  } catch {
    return false;
  }
}

function isWeidianUrl(value) {
  try {
    const parsed = new URL(value);

    return (
      parsed.protocol === "https:" &&
      /(^|\.)weidian\.com$/i.test(parsed.hostname)
    );
  } catch {
    return false;
  }
}

function isChinaGrailsUrl(value) {
  try {
    const parsed = new URL(value);

    return (
      parsed.protocol === "https:" &&
      /(^|\.)chinagrails\.com$/i.test(parsed.hostname)
    );
  } catch {
    return false;
  }
}

async function getWeidianHtml(url, timeout = 12000) {
  if (!isWeidianUrl(url)) {
    throw new Error("URL Weidian invalide.");
  }

  const response = await fetch(url, {
    signal: AbortSignal.timeout(timeout),
    headers: {
      "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120 Safari/537.36",
      "Accept": "text/html,application/xhtml+xml"
    }
  });

  if (!response.ok) {
    throw new Error("Weidian a refusé la requête.");
  }

  const contentType = response.headers.get("content-type") || "";

  if (!contentType.includes("text/html")) {
    throw new Error("La page ne contient pas de HTML.");
  }

  return (await response.text()).slice(0, 5000000);
}

function extractMainImage(html, pageUrl) {
  const tags = html.match(/<meta\b[^>]*>/gi) || [];

  for (const tag of tags) {
    const property = tag.match(
      /\b(?:property|name)\s*=\s*["'](?:og:image|twitter:image)["']/i
    );

    if (!property) continue;

    const content = tag.match(/\bcontent\s*=\s*["']([^"']+)["']/i);

    if (!content) continue;

    try {
      const image = new URL(
        content[1].replace(/&amp;/g, "&"),
        pageUrl
      );

      if (image.protocol === "https:") {
        return image.toString();
      }
    } catch {}
  }

  return "";
}

function collectImageUrls(data) {
  const found = new Set();

  function walk(value, parentKey = "") {
    if (value == null) return;

    if (typeof value === "string") {
      const matches = value.match(/https?:\/\/[^\s"'<>\\]+/gi) || [];

      for (let url of matches) {
        url = url.replace(/&amp;/g, "&").replace(/[),]+$/, "");

        try {
          const parsed = new URL(url);

          if (parsed.protocol !== "https:") continue;

          const imageContext = /image|img|photo|picture|pic|qc|gallery/i.test(parentKey);
          const imageExtension = /\.(jpg|jpeg|png|webp|gif)(\?|$)/i.test(parsed.pathname);
          const imagePath = /\/(?:images?|photos?|uploads?|media)\//i.test(parsed.pathname);

          if (imageContext || imageExtension || imagePath) {
            found.add(parsed.toString());
          }
        } catch {}
      }

      return;
    }

    if (Array.isArray(value)) {
      for (const item of value) {
        walk(item, parentKey);
      }
      return;
    }

    if (typeof value === "object") {
      for (const [key, child] of Object.entries(value)) {
        walk(child, key);
      }
    }
  }

  walk(data);

  return [...found].slice(0, 30);
}

async function repsApi(endpoint, url) {
  if (!process.env.REPSAPI_KEY) {
    throw new Error("REPSAPI_KEY non configurée.");
  }

  const response = await fetch(
    "https://repsapi.pl/v1/" + endpoint +
    "?url=" + encodeURIComponent(url) +
    (endpoint === "lookup" ? "&currency=EUR" : ""),
    {
      signal: AbortSignal.timeout(15000),
      headers: {
        Authorization: "Bearer " + process.env.REPSAPI_KEY
      }
    }
  );

  const data = await response.json().catch(() => ({}));

  if (!response.ok) {
    throw new Error(data.error || "Erreur RepsAPI.");
  }

  return data;
}

function parseLookupData(data) {
  const measuredWeight = Number(data?.warehouse?.weight_g);
  const estimatedWeight = Number(data?.weight_estimate?.grams);

  const weight = Number.isFinite(measuredWeight) && measuredWeight > 0
    ? measuredWeight
    : Number.isFinite(estimatedWeight) && estimatedWeight > 0
      ? estimatedWeight
      : null;

  const weightSource = weight === null
    ? ""
    : measuredWeight > 0
      ? "measured"
      : "estimated";

  const priceLow = Number(data?.price?.low);
  const priceHigh = Number(data?.price?.high);
  const localPrice = Number(data?.price_local);

  const price = Number.isFinite(localPrice) && localPrice > 0
    ? localPrice
    : Number.isFinite(priceLow) && priceLow > 0
      ? priceLow
      : Number.isFinite(priceHigh) && priceHigh > 0
        ? priceHigh
        : null;

  return {
    price: price === null ? "" : String(price),
    weight_g: weight,
    weight_source: weightSource
  };
}

async function mapLimit(items, limit, callback) {
  const results = new Array(items.length);
  let nextIndex = 0;

  async function worker() {
    while (true) {
      const index = nextIndex++;

      if (index >= items.length) return;

      try {
        results[index] = await callback(items[index], index);
      } catch {
        results[index] = null;
      }
    }
  }

  const workers = Array.from(
    { length: Math.min(limit, items.length) },
    () => worker()
  );

  await Promise.all(workers);

  return results;
}

function extractWeidianProductIds(html) {
  const ids = new Set();

  const patterns = [
    /["']?(?:itemId|item_id|itemID)["']?\s*:\s*["']?(\d{6,})/gi,
    /item\.html\?[^"'<>]*?itemID=(\d{6,})/gi,
    /itemID%3D(\d{6,})/gi
  ];

  for (const pattern of patterns) {
    let match;

    while ((match = pattern.exec(html)) !== null) {
      ids.add(match[1]);
    }
  }

  return [...ids].slice(0, 50);
}

async function enrichWeidianProduct(productUrl) {
  const result = {
    title: "",
    category: "Autre",
    price: "",
    image: "",
    product_url: productUrl,
    qc_images: [],
    weight_g: null,
    weight_source: ""
  };

  const tasks = await Promise.allSettled([
    (async () => {
      const html = await getWeidianHtml(productUrl, 12000);
      return extractMainImage(html, productUrl);
    })(),

    (async () => {
      const data = await repsApi("qc", productUrl);
      return collectImageUrls(data);
    })(),

    (async () => {
      const data = await repsApi("lookup", productUrl);
      return parseLookupData(data);
    })()
  ]);

  if (tasks[0].status === "fulfilled") {
    result.image = tasks[0].value || "";
  }

  if (tasks[1].status === "fulfilled") {
    result.qc_images = tasks[1].value || [];
  }

  if (tasks[2].status === "fulfilled") {
    Object.assign(result, tasks[2].value);
  }

  return result;
}

// Routes générales
app.get("/api/status", (_req, res) => {
  res.json({
    success: true,
    message: "YEXIO fonctionne !"
  });
});

app.get("/api/categories", (_req, res) => {
  res.json(categories);
});

// Agents
app.get("/api/agents", (_req, res) => {
  res.json(
    db.prepare(
      "SELECT id,name,url_template,coupon_url FROM agents ORDER BY name"
    ).all()
  );
});

app.post("/api/agents", adminOnly, (req, res) => {
  const name = clean(req.body.name, 80);
  const template = clean(req.body.url_template, 1000);
  const couponUrl = clean(req.body.coupon_url, 1000);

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
      error: "Le lien de réduction doit être une URL HTTPS."
    });
  }

  try {
    db.prepare(
      "INSERT INTO agents(name,url_template,coupon_url) VALUES(?,?,?)"
    ).run(name, template, couponUrl);

    res.json({ success: true });
  } catch {
    res.status(409).json({ error: "Cet agent existe déjà." });
  }
});

app.put("/api/agents/:id", adminOnly, (req, res) => {
  const name = clean(req.body.name, 80);
  const template = clean(req.body.url_template, 1000);
  const couponUrl = clean(req.body.coupon_url, 1000);

  if (!name || !validAgentTemplate(template)) {
    return res.status(400).json({
      error: "Nom ou modèle d'URL invalide."
    });
  }

  if (!validCouponUrl(couponUrl)) {
    return res.status(400).json({
      error: "Le lien de réduction doit être une URL HTTPS."
    });
  }

  try {
    const info = db.prepare(
      "UPDATE agents SET name=?,url_template=?,coupon_url=? WHERE id=?"
    ).run(name, template, couponUrl, Number(req.params.id));

    if (!info.changes) {
      return res.status(404).json({ error: "Agent introuvable." });
    }

    res.json({ success: true });
  } catch {
    res.status(409).json({ error: "Ce nom d'agent existe déjà." });
  }
});

app.delete("/api/agents/:id", adminOnly, (req, res) => {
  db.prepare("DELETE FROM agents WHERE id=?").run(Number(req.params.id));
  res.json({ success: true });
});

// Comptes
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
      const isFirst = db.prepare(
        "SELECT COUNT(*) AS n FROM users"
      ).get().n === 0;

      const role = isFirst ? "admin" : "user";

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
      { userId: created.id, role: created.role },
      process.env.JWT_SECRET,
      { expiresIn: "30d" }
    );

    const options = {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      maxAge: 30 * 24 * 60 * 60 * 1000
    };

    res.cookie("yexio_user", token, options);

    if (created.role === "admin") {
      res.cookie("yexio_admin", token, {
        ...options,
        sameSite: "strict"
      });
    }

    res.json({
      success: true,
      username,
      role: created.role,
      isAdmin: created.role === "admin"
    });
  } catch {
    res.status(409).json({
      error: "Ce pseudo est déjà utilisé."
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
    { userId: user.id, role: user.role },
    process.env.JWT_SECRET,
    { expiresIn: "30d" }
  );

  const options = {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    maxAge: 30 * 24 * 60 * 60 * 1000
  };

  res.cookie("yexio_user", token, options);

  if (user.role === "admin") {
    res.cookie("yexio_admin", token, {
      ...options,
      sameSite: "strict"
    });
  } else {
    res.clearCookie("yexio_admin");
  }

  res.json({
    success: true,
    username: user.username,
    isAdmin: user.role === "admin"
  });
});

app.get("/api/user/me", userOnly, (req, res) => {
  res.json({
    success: true,
    username: req.user.username,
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
  res.clearCookie("yexio_admin");
  res.json({ success: true });
});

app.get("/api/admin/check", adminOnly, (_req, res) => {
  res.json({ success: true });
});

// Produits
app.get("/api/products", (_req, res) => {
  const rows = db.prepare(
    "SELECT * FROM products ORDER BY created_at DESC"
  ).all().map(productRow);

  res.json(rows);
});

app.get("/api/products/:id", (req, res) => {
  const p = productRow(
    db.prepare("SELECT * FROM products WHERE id=?")
      .get(Number(req.params.id))
  );

  if (!p) {
    return res.status(404).json({
      error: "Article introuvable."
    });
  }

  const reviews = db.prepare(
    "SELECT id,author,rating,comment,photo,created_at FROM reviews WHERE product_id=? AND status='approved' ORDER BY created_at DESC"
  ).all(p.id);

  res.json({ ...p, reviews });
});

app.post("/api/upload", adminOnly, upload.single("image"), (req, res) => {
  if (!req.file) {
    return res.status(400).json({
      error: "Image invalide."
    });
  }

  res.json({
    url: "/uploads/" + req.file.filename
  });
});

app.post("/api/products", adminOnly, (req, res) => {
  const b = req.body || {};

  if (!clean(b.title, 120) || !categories.includes(b.category)) {
    return res.status(400).json({
      error: "Titre et catégorie valides obligatoires."
    });
  }

  const weight = Number(b.weight_g);
  const weightValue = Number.isFinite(weight) && weight > 0
    ? weight
    : null;

  const info = db.prepare(`
    INSERT INTO products(
      title,category,price,product_url,image,description,
      qc_images,weight_g,weight_source
    )
    VALUES(?,?,?,?,?,?,?,?,?)
  `).run(
    clean(b.title, 120),
    b.category,
    clean(b.price, 40),
    clean(b.product_url, 1000),
    clean(b.image, 1000),
    clean(b.description, 3000),
    JSON.stringify(Array.isArray(b.qc_images) ? b.qc_images.slice(0, 30) : []),
    weightValue,
    clean(b.weight_source, 30)
  );

  res.json({
    success: true,
    id: info.lastInsertRowid
  });
});

app.put("/api/products/:id", adminOnly, (req, res) => {
  const b = req.body || {};

  if (!clean(b.title, 120) || !categories.includes(b.category)) {
    return res.status(400).json({
      error: "Titre et catégorie valides obligatoires."
    });
  }

  const weight = Number(b.weight_g);
  const weightValue = Number.isFinite(weight) && weight > 0
    ? weight
    : null;

  const info = db.prepare(`
    UPDATE products
    SET title=?,category=?,price=?,product_url=?,image=?,description=?,
        qc_images=?,weight_g=?,weight_source=?
    WHERE id=?
  `).run(
    clean(b.title, 120),
    b.category,
    clean(b.price, 40),
    clean(b.product_url, 1000),
    clean(b.image, 1000),
    clean(b.description, 3000),
    JSON.stringify(Array.isArray(b.qc_images) ? b.qc_images.slice(0, 30) : []),
    weightValue,
    clean(b.weight_source, 30),
    Number(req.params.id)
  );

  if (!info.changes) {
    return res.status(404).json({
      error: "Article introuvable."
    });
  }

  res.json({ success: true });
});

app.delete("/api/products/:id", adminOnly, (req, res) => {
  db.prepare("DELETE FROM reviews WHERE product_id=?")
    .run(Number(req.params.id));

  db.prepare("DELETE FROM products WHERE id=?")
    .run(Number(req.params.id));

  res.json({ success: true });
});

// Avis
app.post("/api/reviews", userOnly, (req, res) => {
  const b = req.body || {};
  const productId = Number(b.product_id);
  const rating = Number(b.rating);

  if (!db.prepare("SELECT id FROM products WHERE id=?").get(productId)) {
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

  db.prepare(
    "INSERT INTO reviews(product_id,author,rating,comment,photo,status) VALUES(?,?,?,?,?,'pending')"
  ).run(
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
    db.prepare("SELECT * FROM reviews ORDER BY created_at DESC").all()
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

// Récupération de l'image principale Weidian
app.get("/api/product-image", async (req, res) => {
  const url = String(req.query.url || "");

  if (!isWeidianUrl(url)) {
    return res.status(400).json({
      error: "Seuls les liens Weidian HTTPS sont acceptés."
    });
  }

  try {
    const html = await getWeidianHtml(url);
    const image = extractMainImage(html, url);

    if (!image) {
      return res.status(404).json({
        error: "Aucune image principale trouvée sur cette page."
      });
    }

    res.json({
      success: true,
      image
    });
  } catch {
    res.status(502).json({
      error: "La récupération de l'image a échoué."
    });
  }
});

// Photos QC via RepsAPI
app.get("/api/qc", async (req, res) => {
  const url = String(req.query.url || "");

  if (!isWeidianUrl(url)) {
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
    const data = await repsApi("qc", url);
    res.json(data);
  } catch {
    res.status(502).json({
      error: "Impossible de contacter RepsAPI."
    });
  }
});

// Prix et poids via RepsAPI
app.get("/api/lookup", async (req, res) => {
  const url = String(req.query.url || "");

  if (!isWeidianUrl(url)) {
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
    const data = await repsApi("lookup", url);

    res.json({
      success: true,
      ...parseLookupData(data),
      raw: data
    });
  } catch {
    res.status(502).json({
      error: "Impossible de contacter RepsAPI."
    });
  }
});

// IMPORT AUTOMATIQUE D'UNE BOUTIQUE WEIDIAN
app.get("/api/store-products", adminOnly, async (req, res) => {
  const storeUrl = String(req.query.url || "");

  if (!isWeidianUrl(storeUrl)) {
    return res.status(400).json({
      error: "Lien Weidian invalide."
    });
  }

  let parsedUrl;

  try {
    parsedUrl = new URL(storeUrl);
  } catch {
    return res.status(400).json({
      error: "Adresse de boutique invalide."
    });
  }

  const userId = parsedUrl.searchParams.get("userid");

  if (!userId || !/^\d+$/.test(userId)) {
    return res.status(400).json({
      error: "Identifiant de boutique introuvable dans le lien."
    });
  }

  try {
    const html = await getWeidianHtml(storeUrl, 20000);
    const ids = extractWeidianProductIds(html);

    if (!ids.length) {
      return res.status(422).json({
        error: "Weidian ne fournit pas les identifiants des produits dans cette page. L'import automatique ne peut pas lire cette boutique."
      });
    }

    const urls = ids.map(id =>
      "https://weidian.com/item.html?itemID=" + encodeURIComponent(id)
    );

    const products = await mapLimit(urls, 3, async productUrl => {
      return await enrichWeidianProduct(productUrl);
    });

    const validProducts = products.filter(Boolean);

    res.json({
      success: true,
      count: validProducts.length,
      products: validProducts,
      message: "Import terminé. Vérifie les articles avant de les enregistrer."
    });
  } catch (error) {
    console.error("Erreur import Weidian:", error.message);

    res.status(502).json({
      error: "Impossible de récupérer cette boutique Weidian."
    });
  }
});

// IMPORT D'UNE FICHE PRODUIT CHINAGRAILS
function decodeHtml(value) {
  return String(value || "")
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&nbsp;/gi, " ")
    .trim();
}

function getChinaGrailsMeta(html, key) {
  const tags = html.match(/<meta\b[^>]*>/gi) || [];

  for (const tag of tags) {
    const keyMatch = tag.match(
      /\b(?:property|name)\s*=\s*["']([^"']+)["']/i
    );

    const contentMatch = tag.match(
      /\bcontent\s*=\s*["']([^"']*)["']/i
    );

    if (
      keyMatch &&
      contentMatch &&
      keyMatch[1].toLowerCase() === key.toLowerCase()
    ) {
      return decodeHtml(contentMatch[1]);
    }
  }

  return "";
}

function extractChinaGrailsImages(html, pageUrl) {
  const found = new Set();

  const patterns = [
    /<meta\b[^>]*>/gi,
    /<img\b[^>]*>/gi
  ];

  for (const pattern of patterns) {
    const tags = html.match(pattern) || [];

    for (const tag of tags) {
      const isMeta = /^<meta/i.test(tag);

      const match = isMeta
        ? tag.match(/\bcontent\s*=\s*["']([^"']+)["']/i)
        : tag.match(/\b(?:src|data-src)\s*=\s*["']([^"']+)["']/i);

      if (!match) continue;

      if (
        isMeta &&
        !/(og:image|twitter:image)/i.test(tag)
      ) {
        continue;
      }

      try {
        const image = new URL(decodeHtml(match[1]), pageUrl);

        if (
          image.protocol === "https:" &&
          !/logo|icon|avatar/i.test(image.pathname)
        ) {
          found.add(image.toString());
        }
      } catch {}
    }
  }

  return [...found].slice(0, 30);
}

app.get("/api/chinagrails-import", adminOnly, async (req, res) => {
  const url = String(req.query.url || "").trim();

  if (!isChinaGrailsUrl(url)) {
    return res.status(400).json({
      error: "Entre un lien HTTPS valide provenant de chinagrails.com."
    });
  }

  try {
    const response = await fetch(url, {
      signal: AbortSignal.timeout(15000),
      redirect: "error",
      headers: {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120 Safari/537.36",
        "Accept": "text/html,application/xhtml+xml"
      }
    });

    if (!response.ok) {
      throw new Error("ChinaGrails n'a pas répondu correctement.");
    }

    const contentType = response.headers.get("content-type") || "";

    if (!contentType.includes("text/html")) {
      throw new Error("La page reçue ne contient pas de HTML.");
    }

    const html = (await response.text()).slice(0, 5000000);

    const title =
      getChinaGrailsMeta(html, "og:title") ||
      getChinaGrailsMeta(html, "twitter:title") ||
      decodeHtml(
        (html.match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [])[1] || ""
      );

    const description =
      getChinaGrailsMeta(html, "og:description") ||
      getChinaGrailsMeta(html, "description");

    const images = extractChinaGrailsImages(html, url);

    const image =
      getChinaGrailsMeta(html, "og:image") ||
      getChinaGrailsMeta(html, "twitter:image") ||
      images[0] ||
      "";

    let safeImage = "";

    try {
      const parsedImage = new URL(image, url);

      if (parsedImage.protocol === "https:") {
        safeImage = parsedImage.toString();
      }
    } catch {}

    const priceMatch = html.match(
      /(?:€|EUR|CNY|¥)\s*([0-9]+(?:[.,][0-9]{1,2})?)|([0-9]+(?:[.,][0-9]{1,2})?)\s*(?:€|EUR|CNY|¥)/i
    );

    const price = priceMatch
      ? (priceMatch[1] || priceMatch[2]).replace(",", ".")
      : "";

    const weightMatch = html.match(
      /(?:weight|poids)\s*[:：]?\s*([0-9]+(?:[.,][0-9]+)?)\s*(g|grammes?|kg)\b/i
    );

    let weight_g = null;

    if (weightMatch) {
      const amount = Number(weightMatch[1].replace(",", "."));

      if (Number.isFinite(amount) && amount > 0) {
        weight_g = weightMatch[2].toLowerCase().startsWith("kg")
          ? amount * 1000
          : amount;
      }
    }

    if (!title && !safeImage && !description && !price && !images.length) {
      return res.status(422).json({
        error: "Aucune information produit exploitable trouvée sur cette fiche."
      });
    }

    res.json({
      success: true,
      product: {
        title: title.slice(0, 120),
        category: "Autre",
        price,
        image: safeImage,
        product_url: url,
        description: description.slice(0, 3000),
        qc_images: images.filter(item => item !== safeImage),
        weight_g,
        weight_source: weight_g === null ? "" : "manual"
      }
    });
  } catch (error) {
    console.error("Erreur import ChinaGrails:", error.message);

    res.status(502).json({
      error: "Impossible de lire cette fiche ChinaGrails. Le site peut bloquer la récupération automatique."
    });
  }
});

// Fichiers envoyés
app.use("/uploads", express.static(uploadDir));

// Page administrateur protégée
app.get("/admin.html", (req, res) => {
  try {
    const token = req.cookies.yexio_admin;

    const payload = token
      ? jwt.verify(token, process.env.JWT_SECRET)
      : null;

    const user = payload &&
      db.prepare("SELECT id,role FROM users WHERE id=?")
        .get(payload.userId);

    if (!user || user.role !== "admin") {
      return res.redirect("/");
    }

    return res.sendFile(path.join(root, "admin.html"));
  } catch {
    return res.redirect("/");
  }
});

// Fichiers du site
app.use(express.static(root, { index: false }));

app.get("*", (_req, res) => {
  res.sendFile(path.join(root, "index.html"));
});

// Démarrage du serveur
const port = process.env.PORT || 3000;

app.listen(port, () => {
  console.log("YEXIO démarré sur le port " + port);
});
