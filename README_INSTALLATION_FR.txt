YEXIO — VERSION AVEC CATALOGUE PARTAGÉ ET ADMINISTRATION
=======================================================

CONTENU
- Site public : accueil, catalogue, fiches produits.
- 12 catégories fixes.
- Avis visiteurs envoyés en attente de validation.
- Administration protégée côté serveur.
- Gestion des produits (ajouter, modifier, supprimer).
- Gestion des agents.
- RepsAPI : route /api/qc conservée dans le serveur.
- Base SQLite et dossier d'images.

TEST EN LOCAL
1. Installer Node.js 20 ou plus récent : https://nodejs.org/
2. Ouvrir un terminal dans le dossier YEXIO.
3. Exécuter : npm install
4. Copier .env.example vers .env
5. Modifier ADMIN_PASSWORD et JWT_SECRET dans .env.
   JWT_SECRET doit être une longue valeur aléatoire.
6. Ajouter ta clé RepsAPI dans REPSAPI_KEY si tu veux les photos QC.
7. Exécuter : npm start
8. Ouvrir http://localhost:3000
9. Administration : http://localhost:3000/admin.html

MISE EN LIGNE SUR RENDER
IMPORTANT : ne remplace pas ton service API RepsAPI déjà en ligne avant d'avoir
fait une sauvegarde et vérifié la configuration. Cette version est un serveur
complet qui sert aussi le site.

1. Envoyer le contenu de ce dossier dans un dépôt GitHub.
2. Sur Render, créer un service Web relié à ce dépôt.
3. Build Command : npm install
4. Start Command : npm start
   Root Directory : laisser vide (package.json est à la racine).
5. Ajouter les variables d'environnement :
   NODE_ENV = production
   JWT_SECRET = une longue clé aléatoire (obligatoire)
   REPSAPI_KEY = ta clé RepsAPI (ne la partage jamais)
   DB_PATH = /var/data/yexio.sqlite
   UPLOAD_DIR = /var/data/uploads
6. Ajouter un disque persistant Render monté sur /var/data.
   Sans disque persistant, les données et photos locales peuvent être perdues
   lors d'un redéploiement ou remplacement d'instance.
7. Déployer puis tester le site public et /api/status.

À SAVOIR
- Le mot de passe administrateur est configuré sur le serveur, jamais dans app.js.
- Les avis des visiteurs restent invisibles jusqu'à validation dans Admin.
- Les photos envoyées sont limitées à 5 Mo et aux formats image courants.
- La formule gratuite de certains hébergeurs peut dormir après inactivité.
- Un service Render avec disque persistant peut nécessiter une offre payante.
- Cette version stocke les images localement dans le dossier uploads. Pour un
  trafic important, un stockage objet dédié sera préférable.
- Avant de publier, teste les fonctions, sauvegarde tes données et ne publie
  pas de renseignements personnels dans les avis.


MODIFICATION DES AVIS :
- Les visiteurs doivent créer un compte avec un pseudo et un mot de passe (8 caractères minimum) ou se connecter.
- Seuls les comptes connectés peuvent envoyer un avis.
- Un avis contient une note et un commentaire uniquement : aucune photo n'est demandée ni acceptée.
- Les avis restent en attente de validation par l'administrateur avant affichage.

ADMINISTRATION PAR PREMIER COMPTE
- Le premier compte créé sur une base vide devient automatiquement administrateur.
- Les comptes créés ensuite sont des comptes clients.
- Le compte administrateur doit être créé avant de partager le site.
- L'accès /admin.html et toutes les actions admin sont vérifiés côté serveur.
- Si une ancienne base contient déjà des comptes, le compte ayant le plus petit ID est promu administrateur lors de la migration.
