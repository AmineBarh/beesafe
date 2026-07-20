# 🐝 BeeSafe — Backend API

Serveur Node.js/Express qui constitue le cœur du système **BeeSafe** : collecte des données des capteurs IoT via MQTT, persiste tout dans MongoDB, et expose une API REST sécurisée par JWT à destination de l'application mobile React Native.

---

## 📦 Stack technique

| Composant | Technologie |
|---|---|
| Serveur HTTP | Express 5 |
| Base de données | MongoDB (via Mongoose 5) |
| Messagerie IoT | MQTT (broker Eclipse Mosquitto) |
| Authentification | JWT + bcryptjs |
| Upload fichiers | Multer |
| Variables d'env | dotenv |
| Conteneurisation | Docker + Docker Compose |

---

## 🗂️ Structure du projet

```
backend/
├── index.js                    # Point d'entrée principal
├── db.js                       # Connexion MongoDB
├── Dockerfile
├── docker-compose.yml
├── .env.example
├── cleanup-future-mesures.js   # Script utilitaire de nettoyage des mesures
├── models/
│   ├── AuthUser.js             # Modèle utilisateur d'authentification
│   ├── User.js                 # Modèle apiculteur
│   ├── Rucher.js               # Modèle rucher (site apicole)
│   ├── Ruche.js                # Modèle ruche (colonie)
│   ├── Mesure.js               # Modèle mesure capteur
│   ├── Intervention.js         # Modèle inspection
│   └── Batch.js                # Modèle batch MQTT brut
├── routes/
│   ├── auth.js                 # Authentification (register/login)
│   ├── ruchers.js              # CRUD ruchers + stats
│   ├── ruches.js               # CRUD ruches + alertes + photo upload
│   ├── mesures.js              # Historique capteurs avec downsampling
│   ├── interventions.js        # CRUD interventions
│   ├── ingest.js               # Ingestion HTTP depuis passerelle LoRa
│   ├── batches.js              # Lecture des batches bruts
│   ├── stream.js               # Server-Sent Events (temps réel)
│   ├── weather.js              # Proxy météo (Open-Meteo)
│   ├── apiculteurs.js          # CRUD apiculteurs
│   ├── heartbeat.js            # Surveillance connectivité nœuds
│   └── health.js               # Healthcheck serveur
├── services/
│   ├── mqttIngestion.js        # Service d'ingestion MQTT
│   └── batchEmitter.js         # EventEmitter pour le streaming SSE
└── middleware/
    └── jwtAuth.js              # Middleware de protection JWT
```

---

## 🚀 Démarrage

### Prérequis

- Node.js 18+
- Docker & Docker Compose
- Un broker MQTT (Mosquitto inclus dans le `docker-compose.yml`)

### 1. Configuration de l'environnement

Copier le fichier d'exemple et le compléter :

```bash
cp .env.example .env
```

Variables obligatoires :

```env
PORT=3000
MONGO_URI=mongodb://mongodb:27017/beesafe
MQTT_BROKER_URL=mqtt://user:password@mqtt:1883

INGEST_API_KEY=votre-cle-api-ingestion

JWT_SECRET=votre-secret-jwt-32-caracteres-minimum

# Compte admin créé automatiquement au démarrage
SEED_EMAIL=admin@beesafe.app
SEED_PASSWORD=votre-mot-de-passe-fort
```

### 2. Lancement avec Docker Compose (recommandé)

Depuis la **racine du projet** (pas depuis `/backend`) :

```bash
docker-compose up -d
```

Cela démarre automatiquement :
- `mongodb` — base de données (accès interne uniquement, non exposé)
- `mosquitto` — broker MQTT sur les ports `1883` (MQTT) et `9001` (WebSocket)
- `beehive-backend` — ce serveur, exposé sur le port `3000`
- `homeassistant` — intégration domotique (accès interne uniquement)

### 3. Lancement en développement local

```bash
npm install
node index.js
```

---

## 🔐 Authentification

Toutes les routes `/api/*` (sauf `/api/auth` et `/api/ingest`) sont protégées par un middleware JWT.

### `POST /api/auth/register`

Crée un nouveau compte utilisateur.

```json
{
  "email": "user@example.com",
  "password": "monmotdepasse"
}
```

Retourne un token JWT valide 7 jours.

### `POST /api/auth/login`

Connexion avec email et mot de passe. Retourne un token JWT.

### Utilisation du token

Ajouter le header suivant à toutes les requêtes protégées :

```
Authorization: Bearer <token>
```

> **Seed automatique** : au démarrage, le serveur crée automatiquement un utilisateur admin si `SEED_EMAIL` et `SEED_PASSWORD` sont définis dans le `.env`. Pratique pour le premier déploiement.

---

## 📡 Ingestion des données capteurs

Les capteurs ESP32 envoient leurs données via **LoRa → Passerelle → MQTT** ou directement via **HTTP**.

### Voie MQTT (principale)

Le service `mqttIngestion.js` écoute le topic wildcard :

```
ruche/node/+/batch
```

**Format du payload attendu :**

```json
{
  "node_id": 1,
  "rssi": -85,
  "snr": 7.5,
  "count": 6,
  "received_at": "2026-07-20T12:00:00Z",
  "measurements": [
    {
      "temperature": 34.5,
      "humidity": 65.2,
      "weight": 32500,
      "prediction": 0
    }
  ]
}
```

**Prédictions IA (mapping automatique) :**

| Code | Signification |
|---|---|
| `0` | Normal |
| `1` | Reine manquante |
| `2` | Naissance de reine |
| `3` | Pré-essaimage |
| `4` | Essaimage |

> ⚠️ Le backend **ignore l'horloge des capteurs** et horodate les mesures avec l'heure de réception du serveur. Chaque mesure dans un batch reçoit un timestamp décalé de 5 secondes par rapport à la précédente, ce qui garantit un ordre chronologique cohérent même en cas de dérive d'horloge ESP32.

### Voie HTTP (`POST /api/ingest`)

Endpoint non-authentifié protégé par une **clé API** dans le header, pour les passerelles HTTP.

---

## 📊 Routes API

### Ruchers (`/api/ruchers`)

Gestion des sites apicoles (ruchers).

| Méthode | Route | Description |
|---|---|---|
| `GET` | `/api/ruchers` | Liste tous les ruchers avec le nombre de ruches |
| `GET` | `/api/ruchers/:id` | Détails d'un rucher avec ses ruches |
| `POST` | `/api/ruchers` | Créer un rucher |
| `PUT` | `/api/ruchers/:id` | Modifier un rucher |
| `DELETE` | `/api/ruchers/:id` | Supprimer un rucher (et toutes ses ruches + interventions) |
| `GET` | `/api/ruchers/:id/stats` | Stats de production (cadres hausse, récoltes, comportement) |

### Ruches (`/api/ruches`)

Gestion des colonies individuelles.

| Méthode | Route | Description |
|---|---|---|
| `GET` | `/api/ruches/overview` | Toutes les ruches avec données capteurs, dernière intervention et **niveau d'alerte** |
| `GET` | `/api/ruches/:id` | Détails d'une ruche |
| `POST` | `/api/ruches` | Créer une ruche (met à jour automatiquement le rucher parent) |
| `PATCH` | `/api/ruches/:id` | Modifier une ruche |
| `DELETE` | `/api/ruches/:id` | Supprimer une ruche et ses interventions |
| `POST` | `/api/ruches/:id/photo` | Uploader une photo (stockée dans `uploads/ruches/`) |

#### 🚨 Système d'alertes automatiques

L'endpoint `/overview` calcule en temps réel un **niveau d'alerte** pour chaque ruche basé sur les données capteurs :

| Niveau | Conditions déclenchantes |
|---|---|
| `normal` | Tout dans les normes (30–36°C, humidité 40–85%) |
| `warning` | Température 20–30°C ou 36–38°C · Humidité 85–90% |
| `critical` | Temp < 20°C ou > 38°C · Humidité < 40% ou > 90% · Chute de température > 2°C en < 60 min · Chute de poids > 2 kg en < 10 min (vol ou essaimage) |

### Mesures (`/api/mesures`)

Données historiques des capteurs avec **downsampling intelligent** selon la plage temporelle.

| Méthode | Route | Description |
|---|---|---|
| `GET` | `/api/mesures/history` | Données downsamplees (voir paramètres ci-dessous) |
| `GET` | `/api/mesures/:nodeId` | N dernières mesures brutes |
| `POST` | `/api/mesures` | Insérer un batch de mesures |
| `GET` | `/api/mesures/debug-coverage` | Diagnostic de couverture des données |

**Paramètres de `/history` :**

| Paramètre | Valeurs | Description |
|---|---|---|
| `nodeId` | *(obligatoire)* | Identifiant du nœud capteur |
| `field` | `temperature`, `humidity`, `weight`, `rssi`, `snr`, `prediction` | Mesure à récupérer |
| `range` | `day`, `week`, `month`, `all` | Plage temporelle |

**Résolution automatique du downsampling :**

| Plage | Granularité | Points max |
|---|---|---|
| `day` | Brut (raw) | ~8 640 |
| `week` | Moyenne 15 min | ~672 |
| `month` | Moyenne 1 heure | ~720 |
| `all` | Moyenne 6 heures | Borné |

> Le champ `weight` est automatiquement converti de grammes en kilogrammes (÷ 1000) dans la réponse.

### Interventions (`/api/interventions`)

Journal des inspections de ruches.

| Méthode | Route | Description |
|---|---|---|
| `GET` | `/api/interventions?rucheId=...` | Interventions d'une ruche |
| `POST` | `/api/interventions` | Enregistrer une nouvelle inspection |
| `PUT` | `/api/interventions/:id` | Mettre à jour une inspection (mise à jour partielle via `$set`) |

### Streaming temps réel (`/api/stream`)

| Méthode | Route | Description |
|---|---|---|
| `GET` | `/api/stream/batches` | Connexion SSE — reçoit les batches en temps réel |

Paramètre optionnel : `?nodeId=1` pour filtrer par nœud.

### Météo (`/api/weather`)

Proxy vers l'API gratuite Open-Meteo, évite les restrictions CORS côté mobile.

| Route | Description |
|---|---|
| `GET /api/weather/forecast` | Prévisions météo (latitude, longitude) |
| `GET /api/weather/geocoding` | Géocodage de villes |
| `GET /api/weather/air-quality` | Qualité de l'air |

---

## ⚡ Server-Sent Events (SSE) — Temps réel

L'architecture SSE permet à l'application mobile de recevoir les nouvelles mesures **instantanément** sans polling.

**Flux de données :**

```
ESP32 → LoRa → Passerelle → MQTT Broker
                                  ↓
                          mqttIngestion.js
                          (sauvegarde en DB)
                                  ↓
                          batchEmitter.emit('new_batch')
                                  ↓
                          stream.js → SSE → App Mobile
```

1. Le client ouvre **une seule connexion HTTP** persistante sur `/api/stream/batches`
2. Le serveur envoie un `ping` toutes les 25 secondes pour maintenir la connexion
3. Dès qu'un batch est sauvegardé en DB, il est transmis en `event: batch` au client
4. Le header `X-Accel-Buffering: no` désactive le buffering Nginx pour garantir la livraison immédiate

---

## 🗃️ Modèles de données

### `Rucher` — Site apicole
- `nom` — Nom du site
- `localisation.adresse` — Adresse géographique
- `proprietaireId` — Référence à l'apiculteur propriétaire
- `rucheIds` — Liste des ruches du site

### `Ruche` — Colonie individuelle
- `nom` — Nom/identifiant de la ruche
- `rucherId` — Rucher parent
- `typeRuche` — Type de ruche (Dadant, Langstroth…)
- `typeEssaim` — Origine de l'essaim
- `reine` — Informations sur la reine
- `nodeId` — Identifiant du nœud IoT associé
- `photo` — URL de la photo

### `Mesure` — Données capteur
- `rucheId` / `nodeId` — Identifiants de la ruche
- `temperature` — Température en °C
- `humidity` — Humidité en %
- `weight` — Poids en grammes
- `rssi` / `snr` — Qualité du signal LoRa
- `prediction` — Prédiction IA (état de la colonie)
- `timestamp` — Horodatage serveur

### `Intervention` — Inspection
- `rucheId` / `rucherId` — Ruche et rucher concernés
- `dateInspection` — Date de l'inspection
- `sante.comportement` — Comportement observé (Calme, Agressif…)
- `recolte.nbCadresHausse` — Cadres de miel récoltés
- `modifiedAt` — Date de dernière modification

### `Batch` — Batch MQTT brut
Conserve le payload complet reçu du capteur pour traçabilité et re-traitement éventuel.

---

## 🐳 Déploiement Docker

Le `docker-compose.yml` à la **racine du projet** orchestre toute l'infrastructure :

```yaml
services:
  homeassistant  # Intégration domotique (port 8123 interne uniquement)
  mosquitto      # Broker MQTT (ports 1883 + 9001 exposés)
  mongodb        # Base de données (interne uniquement — non exposé)
  beehive-backend # Ce serveur (port 3000 exposé)
```

Tous les services communiquent via le réseau Docker interne `ha_network`. MongoDB n'est **jamais exposé** à l'extérieur pour des raisons de sécurité.

---

## 📝 Scripts utilitaires

### `cleanup-future-mesures.js`

Script de maintenance qui supprime les mesures dont le timestamp est dans le futur (artefacts de dérive d'horloge ESP32). À exécuter manuellement si nécessaire :

```bash
node cleanup-future-mesures.js
```

---

## 🛠️ Développement

### Ajouter une nouvelle route

1. Créer le fichier dans `routes/`
2. L'enregistrer dans `index.js` après le middleware `jwtAuth` (ou avant pour les routes publiques)
3. Créer le modèle Mongoose correspondant dans `models/` si nécessaire

### Variables d'environnement complètes

| Variable | Description | Exemple |
|---|---|---|
| `PORT` | Port du serveur | `3000` |
| `MONGO_URI` | URI MongoDB | `mongodb://mongodb:27017/beesafe` |
| `MQTT_BROKER_URL` | URL du broker MQTT | `mqtt://user:pass@mqtt:1883` |
| `INGEST_API_KEY` | Clé pour l'ingestion HTTP | `secret-key-123` |
| `JWT_SECRET` | Secret de signature JWT (32+ chars) | `super-secret-key` |
| `SEED_EMAIL` | Email de l'admin initial | `admin@beesafe.app` |
| `SEED_PASSWORD` | Mot de passe admin (10+ chars) | `StrongPass123!` |
