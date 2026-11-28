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
 id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT NOT NULL, category TEXT NOT NULL,
 price TEXT DEFAULT '', agent TEXT DEFAULT '', product_url TEXT DEFAULT '',
 image TEXT DEFAULT '', description TEXT DEFAULT '', sizes TEXT DEFAULT '',
 colors TEXT DEFAULT '', qc_images TEXT DEFAULT '[]', created_at TEXT DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS reviews (
 id INTEGER PRIMARY KEY AUTOINCREMENT, product_id INTEGER NOT NULL, author TEXT NOT NULL,
 rating INTEGER NOT NULL, comment TEXT NOT NULL, photo TEXT DEFAULT '',
 status TEXT NOT NULL DEFAULT 'pending', created_at TEXT DEFAULT CURRENT_TIMESTAMP,
 FOREIGN KEY(product_id) REFERENCES products(id)
);
CREATE TABLE IF NOT EXISTS agents (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT UNIQUE NOT NULL);
CREATE TABLE IF NOT EXISTS users (
 id INTEGER PRIMARY KEY AUTOINCREMENT, username TEXT UNIQUE NOT NULL,
 password_hash TEXT NOT NULL, role TEXT NOT NULL DEFAULT 'user', created_at TEXT DEFAULT CURRENT_TIMESTAMP
);
`);
// Migration douce des anciennes bases : le premier compte créé devient administrateur.
try { db.prepare("ALTER TABLE users ADD COLUMN role TEXT NOT NULL DEFAULT 'user'").run(); } catch {}
if (db.prepare("SELECT COUNT(*) AS n FROM users WHERE role='admin'").get().n === 0) {
  const first = db.prepare("SELECT id FROM users ORDER BY id ASC LIMIT 1").get();
  if (first) db.prepare("UPDATE users SET role='admin' WHERE id=?").run(first.id);
}
["Nova", "Shadow", "Pixel"].forEach(n => db.prepare("INSERT OR IGNORE INTO agents(name) VALUES(?)").run(n));

const categories = ["Pull","Chaussure","T-shirt","Short","Pantalon","Casquette","Montre","Électronique","Doudoune","Veste","Accessoire","Autre"];
const authLimit = rateLimit({ windowMs: 15 * 60 * 1000, limit: 10, standardHeaders: true, legacyHeaders: false });
const upload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, uploadDir),
    filename: (_req, file, cb) => cb(null, crypto.randomBytes(16).toString("hex") + path.extname(file.originalname).toLowerCase())
  }),
  limits: { fileSize: 5 * 1024 * 1024, files: 1 },
  fileFilter: (_req, file, cb) => cb(null, ["image/jpeg","image/png","image/webp","image/gif"].includes(file.mimetype))
});

function adminOnly(req, res, next) {
  try {
    const token = req.cookies.yexio_admin;
    if (!token || !process.env.JWT_SECRET) return res.status(401).json({ error: "Connexion administrateur requise." });
    const payload = jwt.verify(token, process.env.JWT_SECRET);
    const admin = payload.userId ? db.prepare("SELECT id, username, role FROM users WHERE id=?").get(payload.userId) : null;
    if (!admin || admin.role !== "admin") return res.status(403).json({ error: "Accès réservé à l'administrateur." });
    req.admin = admin;
    next();
  } catch { res.status(401).json({ error: "Session expirée. Reconnecte-toi." }); }
}
function userOnly(req, res, next) {
  try {
    const token = req.cookies.yexio_user;
    if (!token || !process.env.JWT_SECRET) return res.status(401).json({ error: "Connecte-toi pour publier un avis." });
    const payload = jwt.verify(token, process.env.JWT_SECRET);
    const user = db.prepare("SELECT id, username, role FROM users WHERE id=?").get(payload.userId);
    if (!user) return res.status(401).json({ error: "Compte introuvable. Reconnecte-toi." });
    req.user = user;
    next();
  } catch { res.status(401).json({ error: "Session expirée. Reconnecte-toi." }); }
}
function clean(v, max=2000) { return String(v ?? "").trim().slice(0, max); }
function productRow(row) {
  return row && ({...row, qc_images: JSON.parse(row.qc_images || "[]")});
}

app.get("/api/status", (_req,res) => res.json({success:true, message:"YEXIO fonctionne !"}));
app.get("/api/categories", (_req,res) => res.json(categories));
app.get("/api/agents", (_req,res) => res.json(db.prepare("SELECT name FROM agents ORDER BY name").all().map(x=>x.name)));
app.post("/api/register", authLimit, async (req,res) => {
  const username=clean(req.body.username,24), password=String(req.body.password||"");
  if (!/^[a-zA-Z0-9_-]{3,24}$/.test(username)) return res.status(400).json({error:"Le pseudo doit contenir 3 à 24 caractères (lettres, chiffres, _ ou -)."});
  if (password.length<8 || password.length>100) return res.status(400).json({error:"Le mot de passe doit contenir au moins 8 caractères."});
  try {
    const hash=await bcrypt.hash(password,12);
    const createUser = db.transaction(() => {
      const isFirst = db.prepare("SELECT COUNT(*) AS n FROM users").get().n === 0;
      const info = db.prepare("INSERT INTO users(username,password_hash,role) VALUES(?,?,?)").run(username,hash,isFirst ? "admin" : "user");
      return { id: Number(info.lastInsertRowid), role: isFirst ? "admin" : "user" };
    });
    const created=createUser();
    const token=jwt.sign({userId:created.id,role:created.role},process.env.JWT_SECRET,{expiresIn:"30d"});
    res.cookie("yexio_user",token,{httpOnly:true,secure:process.env.NODE_ENV==="production",sameSite:"lax",maxAge:30*24*60*60*1000});
    if (created.role === "admin") res.cookie("yexio_admin",token,{httpOnly:true,secure:process.env.NODE_ENV==="production",sameSite:"strict",maxAge:30*24*60*60*1000});
    res.json({success:true,username,role:created.role,isAdmin:created.role === "admin"});
  } catch { res.status(409).json({error:"Ce pseudo est déjà utilisé."}); }
});
app.post("/api/user/login", authLimit, async (req,res) => {
  const username=clean(req.body.username,24), password=String(req.body.password||"");
  const user=db.prepare("SELECT * FROM users WHERE username=?").get(username);
  if (!user || !(await bcrypt.compare(password,user.password_hash))) return res.status(401).json({error:"Pseudo ou mot de passe incorrect."});
  const token=jwt.sign({userId:user.id,role:user.role},process.env.JWT_SECRET,{expiresIn:"30d"});
  res.cookie("yexio_user",token,{httpOnly:true,secure:process.env.NODE_ENV==="production",sameSite:"lax",maxAge:30*24*60*60*1000});
  if (user.role === "admin") res.cookie("yexio_admin",token,{httpOnly:true,secure:process.env.NODE_ENV==="production",sameSite:"strict",maxAge:30*24*60*60*1000});
  else res.clearCookie("yexio_admin");
  res.json({success:true,username:user.username,isAdmin:user.role === "admin"});
});
app.get("/api/user/me", userOnly, (req,res)=>res.json({success:true,username:req.user.username,isAdmin:req.user.role === "admin"}));
app.post("/api/user/logout", (_req,res)=>{res.clearCookie("yexio_user");res.json({success:true});});

app.get("/api/products", (_req,res) => {
  const rows = db.prepare("SELECT * FROM products ORDER BY created_at DESC").all().map(productRow);
  res.json(rows);
});
app.get("/api/products/:id", (req,res) => {
  const p = productRow(db.prepare("SELECT * FROM products WHERE id=?").get(Number(req.params.id)));
  if (!p) return res.status(404).json({error:"Article introuvable."});
  const reviews = db.prepare("SELECT id,author,rating,comment,photo,created_at FROM reviews WHERE product_id=? AND status='approved' ORDER BY created_at DESC").all(p.id);
  res.json({...p, reviews});
});

app.post("/api/login", (_req,res) => res.status(410).json({error:"Connecte-toi avec le premier compte YEXIO pour accéder à l'administration."}));
app.post("/api/logout", (_req,res) => { res.clearCookie("yexio_admin"); res.json({success:true}); });
app.get("/api/admin/check", adminOnly, (_req,res) => res.json({success:true}));

app.post("/api/upload", adminOnly, upload.single("image"), (req,res) => {
  if (!req.file) return res.status(400).json({error:"Image invalide (JPG, PNG, WEBP ou GIF, 5 Mo maximum)."});
  res.json({url:"/uploads/"+req.file.filename});
});
app.post("/api/products", adminOnly, (req,res) => {
  const b=req.body||{};
  if (!clean(b.title,120) || !categories.includes(b.category)) return res.status(400).json({error:"Titre et catégorie valides obligatoires."});
  const info=db.prepare(`INSERT INTO products(title,category,price,agent,product_url,image,description,sizes,colors,qc_images)
  VALUES(?,?,?,?,?,?,?,?,?,?)`).run(clean(b.title,120),b.category,clean(b.price,40),clean(b.agent,80),clean(b.product_url,1000),clean(b.image,1000),clean(b.description,3000),clean(b.sizes,300),clean(b.colors,300),JSON.stringify(Array.isArray(b.qc_images)?b.qc_images.slice(0,30):[]));
  res.json({success:true,id:info.lastInsertRowid});
});
app.put("/api/products/:id", adminOnly, (req,res) => {
  const b=req.body||{};
  if (!clean(b.title,120) || !categories.includes(b.category)) return res.status(400).json({error:"Titre et catégorie valides obligatoires."});
  const info=db.prepare(`UPDATE products SET title=?,category=?,price=?,agent=?,product_url=?,image=?,description=?,sizes=?,colors=?,qc_images=? WHERE id=?`)
  .run(clean(b.title,120),b.category,clean(b.price,40),clean(b.agent,80),clean(b.product_url,1000),clean(b.image,1000),clean(b.description,3000),clean(b.sizes,300),clean(b.colors,300),JSON.stringify(Array.isArray(b.qc_images)?b.qc_images.slice(0,30):[]),Number(req.params.id));
  if (!info.changes) return res.status(404).json({error:"Article introuvable."});
  res.json({success:true});
});
app.delete("/api/products/:id", adminOnly, (req,res) => {
  db.prepare("DELETE FROM reviews WHERE product_id=?").run(Number(req.params.id));
  db.prepare("DELETE FROM products WHERE id=?").run(Number(req.params.id));
  res.json({success:true});
});
app.post("/api/agents", adminOnly, (req,res) => {
  const name=clean(req.body.name,80);
  if (!name) return res.status(400).json({error:"Nom obligatoire."});
  try { db.prepare("INSERT INTO agents(name) VALUES(?)").run(name); res.json({success:true}); }
  catch { res.status(409).json({error:"Cet agent existe déjà."}); }
});
app.delete("/api/agents/:name", adminOnly, (req,res) => {
  db.prepare("DELETE FROM agents WHERE name=?").run(clean(req.params.name,80));
  res.json({success:true});
});

app.post("/api/reviews", userOnly, (req,res) => {
  const b=req.body||{}, productId=Number(b.product_id), rating=Number(b.rating);
  if (!db.prepare("SELECT id FROM products WHERE id=?").get(productId)) return res.status(404).json({error:"Article introuvable."});
  if (!Number.isInteger(rating) || rating<1 || rating>5 || clean(b.comment,1000).length<3) return res.status(400).json({error:"Choisis une note et écris un commentaire (3 caractères minimum)."});
  db.prepare("INSERT INTO reviews(product_id,author,rating,comment,photo,status) VALUES(?,?,?,?,?,'pending')").run(productId,req.user.username,rating,clean(b.comment,1000),"");
  res.json({success:true,message:"Avis envoyé. Il sera visible après validation."});
});
app.get("/api/admin/reviews", adminOnly, (_req,res) => res.json(db.prepare("SELECT * FROM reviews ORDER BY created_at DESC").all()));
app.patch("/api/admin/reviews/:id", adminOnly, (req,res) => {
  const status=req.body.status;
  if (!["approved","rejected"].includes(status)) return res.status(400).json({error:"Statut invalide."});
  db.prepare("UPDATE reviews SET status=? WHERE id=?").run(status,Number(req.params.id));
  res.json({success:true});
});

app.get("/api/qc", async (req,res) => {
  const url=String(req.query.url||"");
  let parsed;
  try { parsed=new URL(url); } catch { return res.status(400).json({error:"URL invalide."}); }
  if (parsed.protocol!=="https:" || !/(^|\.)weidian\.com$/i.test(parsed.hostname)) return res.status(400).json({error:"Seuls les liens Weidian HTTPS sont acceptés."});
  if (!process.env.REPSAPI_KEY) return res.status(503).json({error:"REPSAPI_KEY n'est pas configurée sur le serveur."});
  try {
    const response=await fetch("https://repsapi.pl/v1/qc?url="+encodeURIComponent(url),{headers:{Authorization:"Bearer "+process.env.REPSAPI_KEY}});
    const data=await response.json();
    res.status(response.status).json(data);
  } catch { res.status(502).json({error:"Impossible de contacter RepsAPI."}); }
});

app.use("/uploads", express.static(uploadDir));
app.get("/admin.html", (req,res) => {
  try {
    const token=req.cookies.yexio_admin;
    const payload=token && jwt.verify(token,process.env.JWT_SECRET);
    const user=payload && db.prepare("SELECT id, role FROM users WHERE id=?").get(payload.userId);
    if (!user || user.role !== "admin") return res.redirect("/");
    return res.sendFile(path.join(root,"admin.html"));
  } catch { return res.redirect("/"); }
});
app.use(express.static(root, { index: false }));
app.get("*", (_req,res) => res.sendFile(path.join(root,"index.html")));
const port=process.env.PORT||3000;
app.listen(port,()=>console.log("YEXIO démarré sur le port "+port));
