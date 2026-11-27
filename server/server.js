const cors = require("cors");
const express = require("express");
const dotenv = require("dotenv");

dotenv.config();

const app = express();
app.use(cors());
app.use(express.json());

app.get("/api/status", (req, res) => {
  res.json({ success: true, message: "YEXIO fonctionne !" });
});

app.get("/api/qc", async (req, res) => {
  const productUrl = req.query.url;

  if (!productUrl) {
    return res.status(400).json({ error: "Lien produit manquant" });
  }

  if (!process.env.REPSAPI_KEY) {
    return res.status(503).json({ error: "Clé API manquante" });
  }

  try {
    const parsed = new URL(productUrl);

    if (parsed.protocol !== "https:" ||
        !["weidian.com", "www.weidian.com"].includes(parsed.hostname)) {
      return res.status(400).json({ error: "Lien Weidian HTTPS requis" });
    }

    const response = await fetch(
      "https://repsapi.pl/v1/qc?url=" + encodeURIComponent(productUrl),
      {
        headers: {
          Authorization: "Bearer " + process.env.REPSAPI_KEY
        }
      }
    );

    const data = await response.json();
    res.status(response.status).json(data);

  } catch (error) {
    res.status(500).json({ error: "Erreur de connexion à RepsAPI" });
  }
});

app.listen(process.env.PORT || 3000, () => {
  console.log("Serveur YEXIO démarré !");
});
