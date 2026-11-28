
const cors = require("cors");
const express = require("express");
const dotenv = require("dotenv");
const path = require("path");

dotenv.config();

const app = express();

app.use(cors());
app.use(express.json());

// API : vérifier que le serveur fonctionne
app.get("/api/status", (req, res) => {
  res.json({
    success: true,
    message: "YEXIO fonctionne !"
  });
});

// API : récupérer les photos QC
app.get("/api/qc", async (req, res) => {
  const productUrl = req.query.url;

  if (!productUrl) {
    return res.status(400).json({
      error: "Lien produit manquant"
    });
  }

  if (!process.env.REPSAPI_KEY) {
    return res.status(503).json({
      error: "Clé API manquante"
    });
  }

  try {
    const parsed = new URL(productUrl);

    if (
      parsed.protocol !== "https:" ||
      !["weidian.com", "www.weidian.com"].includes(parsed.hostname)
    ) {
      return res.status(400).json({
        error: "Lien Weidian HTTPS requis"
      });
    }

    const response = await fetch(
      "https://repsapi.pl/v1/qc?url=" +
      encodeURIComponent(productUrl),
      {
        headers: {
          Authorization:
            "Bearer " + process.env.REPSAPI_KEY
        }
      }
    );

    const data = await response.json();
    res.status(response.status).json(data);

  } catch (error) {
    console.error("Erreur RepsAPI :", error);

    res.status(500).json({
      error: "Erreur de connexion à RepsAPI"
    });
  }
});

// Ne pas exposer les fichiers du serveur
app.use("/server", (req, res) => {
  res.sendStatus(404);
});

// Servir les fichiers du site
const siteDirectory = path.join(__dirname, "..");

app.use(express.static(siteDirectory, {
  index: false,
  dotfiles: "deny"
}));

// Page d'accueil
app.get("/", (req, res) => {
  res.sendFile(path.join(siteDirectory, "index.html"));
});

// Démarrage du serveur
const PORT = process.env.PORT || 3000;

app.listen(PORT, () => {
  console.log("Serveur YEXIO démarré sur le port " + PORT);
});
