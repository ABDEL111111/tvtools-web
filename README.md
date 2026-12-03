# TVTools Web — Digital Signage

Plateforme d'affichage dynamique (digital signage) : gérez vos médias, playlists,
écrans TV et planning depuis un dashboard web, et diffusez le contenu en temps réel
sur vos écrans.

## Fonctionnalités

- **Médias** : upload d'images et vidéos (glisser-déposer), bibliothèque centralisée.
- **Playlists** : composez des séquences média par média avec une durée d'affichage.
- **Écrans** : enregistrez chaque TV (nom + groupe), obtenez une URL de player sécurisée
  par token, régénérez le token à tout moment.
- **Planning** : affectez une playlist à un écran ou à un groupe, avec jours de la
  semaine, horaires et priorité (la priorité la plus haute gagne).
- **Aperçu en temps réel** : statut en ligne/hors ligne de chaque écran, playlist active
  et média en cours de lecture, mis à jour instantanément via WebSocket.

## Démarrage

```bash
npm install
npm start
# → http://localhost:3000
```

## Utilisation d'un écran

1. Dans l'onglet **Écrans**, cliquez sur « Ajouter un écran ».
2. Copiez l'URL de player affichée (ex: `http://<serveur>:3000/player/<id>?token=<token>`).
3. Ouvrez cette URL dans le navigateur de la TV (mode plein écran recommandé).
4. Affectez une playlist à cet écran (ou à son groupe) dans l'onglet **Planning**.

## Architecture

- `server.js` — serveur Express (API REST + fichiers statiques) et WebSocket (`/ws`).
- `src/db.js` — persistance SQLite (`data/tvtools.db`), médias uploadés dans `uploads/`.
- `public/` — dashboard admin (`index.html`) et page player plein écran (`player.html`).

## API (extraits)

| Méthode | Route | Description |
| --- | --- | --- |
| POST | `/api/media/upload` | Upload multipart (champ `file`) |
| GET/POST/DELETE | `/api/playlists`, `/api/playlists/:id/items` | Playlists et items |
| GET/POST/DELETE | `/api/screens` | Écrans (+ `POST /api/screens/:id/rotate-token`) |
| GET/POST/DELETE | `/api/assignments` | Affectations playlist → écran/groupe |
| GET | `/api/player/:id/config?token=…` | Config courante pour un player |
| GET | `/api/overview` | État de tous les écrans |
| WS | `/ws?token=…` / `/ws?role=dashboard` | Player / dashboard temps réel |
