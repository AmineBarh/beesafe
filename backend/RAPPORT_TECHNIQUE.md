# Rapport Technique — Backend BeeSafe

**Projet** : BeeSafe — Système de surveillance connectée de ruches  
**Module** : Serveur API / Infrastructure IoT  
**Auteur** : Mohamed Amine Barhoumi  
**Établissement** : ESIEA Paris  
**Date** : Juillet 2026  

---

## Table des matières

1. [Introduction](#1-introduction)
2. [Contexte et objectifs](#2-contexte-et-objectifs)
3. [Architecture générale du système](#3-architecture-générale-du-système)
4. [Choix technologiques](#4-choix-technologiques)
5. [Structure du projet et organisation du code](#5-structure-du-projet-et-organisation-du-code)
6. [Modélisation des données](#6-modélisation-des-données)
7. [Sécurité et authentification](#7-sécurité-et-authentification)
8. [Pipeline d'ingestion des données IoT](#8-pipeline-dingestion-des-données-iot)
9. [API REST — Conception et endpoints](#9-api-rest--conception-et-endpoints)
10. [Streaming temps réel par Server-Sent Events](#10-streaming-temps-réel-par-server-sent-events)
11. [Système d'alertes automatiques](#11-système-dalertes-automatiques)
12. [Traitement et agrégation des données historiques](#12-traitement-et-agrégation-des-données-historiques)
13. [Proxy météorologique](#13-proxy-météorologique)
14. [Infrastructure et déploiement Docker](#14-infrastructure-et-déploiement-docker)
15. [Problèmes rencontrés et solutions](#15-problèmes-rencontrés-et-solutions)
16. [Perspectives d'évolution](#16-perspectives-dévolution)
17. [Conclusion](#17-conclusion)

---

## 1. Introduction

Ce rapport présente la conception et l'implémentation du backend du projet **BeeSafe**, un système IoT de surveillance intelligente de ruches d'abeilles. Le backend constitue le nœud central de l'infrastructure : il orchestre la collecte des données provenant des capteurs embarqués (ESP32), assure leur persistance en base de données, expose une API REST sécurisée à l'application mobile, et diffuse les mesures en temps réel via un flux de données persistant.

L'enjeu principal était de concevoir un serveur capable d'absorber des flux de données hétérogènes (MQTT, HTTP), d'en garantir la cohérence temporelle, et de les restituer avec des latences compatibles avec un usage terrain par des apiculteurs.

---

## 2. Contexte et objectifs

### 2.1 Contexte du projet

BeeSafe est un système embarqué et connecté permettant la télésurveillance de colonies d'abeilles. Des capteurs IoT (nœuds ESP32) installés à l'intérieur des ruches mesurent en continu la **température**, l'**humidité**, le **poids** de la ruche et transmettent également des **prédictions d'état de la colonie** générées par un modèle de classification IA embarqué.

Ces données sont transmises par **radio LoRa** jusqu'à une passerelle, qui les relaie au serveur via le protocole **MQTT**. Le backend est responsable de la réception, la validation, le stockage et la diffusion de ces données.

### 2.2 Objectifs du backend

- **Fiabilité de l'ingestion** : recevoir et stocker les données capteurs sans perte, même en cas de transmission par rafales
- **Cohérence temporelle** : garantir un horodatage correct indépendamment des dérives d'horloge des capteurs
- **Temps réel** : propager les nouvelles mesures vers l'application mobile avec une latence minimale (<1 seconde)
- **Sécurité** : protéger l'accès à toutes les données par authentification JWT
- **Scalabilité** : architecturer les services de manière modulaire pour faciliter l'ajout de nouvelles fonctionnalités
- **Déployabilité** : conteneuriser l'ensemble de l'infrastructure pour un déploiement reproductible

---

## 3. Architecture générale du système

L'architecture du backend s'articule autour de quatre grandes couches fonctionnelles :

```
┌─────────────────────────────────────────────────────────┐
│                    COUCHE CAPTEURS                      │
│         ESP32 + Capteurs (T°, H%, Poids, IA)           │
└────────────────────────┬────────────────────────────────┘
                         │  LoRa
┌────────────────────────▼────────────────────────────────┐
│                   COUCHE TRANSPORT                      │
│         Passerelle LoRa → Broker MQTT (Mosquitto)       │
└────────────────────────┬────────────────────────────────┘
                         │  MQTT / HTTP
┌────────────────────────▼────────────────────────────────┐
│                  COUCHE BACKEND (Node.js)               │
│  ┌─────────────┐  ┌──────────────┐  ┌───────────────┐  │
│  │ mqttIngestion│  │  API REST    │  │  SSE Stream   │  │
│  │   Service   │  │  (Express 5) │  │   (stream.js) │  │
│  └──────┬──────┘  └──────┬───────┘  └───────┬───────┘  │
│         │                │                  │           │
│  ┌──────▼────────────────▼──────────────────▼───────┐  │
│  │              Base de données MongoDB              │  │
│  └───────────────────────────────────────────────────┘  │
└─────────────────────────────────────────────────────────┘
                         │  SSE / REST
┌────────────────────────▼────────────────────────────────┐
│                  APPLICATION MOBILE                     │
│              React Native (BeeHiveApp)                  │
└─────────────────────────────────────────────────────────┘
```

Cette architecture en couches garantit une séparation claire des responsabilités et permet de faire évoluer chaque composant indépendamment.

---

## 4. Choix technologiques

### 4.1 Node.js / Express 5

Node.js a été retenu pour sa nature **événementielle et non-bloquante**, particulièrement adaptée à un serveur IoT devant gérer simultanément des connexions MQTT persistantes, des connexions SSE longues durée et des requêtes HTTP classiques. Express 5 apporte une gestion des erreurs asynchrones améliorée par rapport à la version 4, supprimant le besoin d'enveloppes `try/catch` redondantes.

### 4.2 MongoDB / Mongoose

MongoDB a été privilégié pour sa **flexibilité de schéma**, bien adaptée aux données capteurs dont la structure peut évoluer (nouveaux types de capteurs, nouveaux champs de prédiction). Mongoose fournit une couche de validation et de typage au-dessus du driver natif. La collection `Mesure` accumule un volume important de documents (plusieurs mesures par minute par ruche) — MongoDB est nativement performant pour ce type de workload en écriture séquentielle.

### 4.3 MQTT / Eclipse Mosquitto

MQTT est le protocole standard de l'IoT pour les liaisons contraintes (bande passante réduite, pertes de connectivité fréquentes). Le broker Mosquitto, léger et éprouvé, est intégré directement dans la stack Docker du projet. Le topic wildcard `ruche/node/+/batch` permet d'écouter tous les nœuds avec un seul abonnement, simplifiant l'ajout de nouveaux capteurs sans modification du code serveur.

### 4.4 JWT (JSON Web Tokens)

L'authentification par token JWT sans état (stateless) a été choisie pour sa compatibilité naturelle avec les applications mobiles, qui doivent fonctionner en mode déconnecté intermittent. Le token est stocké côté client dans un stockage sécurisé (`expo-secure-store`) et envoyé dans le header `Authorization` à chaque requête. Sa durée de validité de 7 jours offre un équilibre entre sécurité et ergonomie.

### 4.5 Docker & Docker Compose

La conteneurisation garantit la **reproductibilité du déploiement** sur n'importe quelle machine Linux (serveur VM, Raspberry Pi, VPS cloud). Docker Compose orchestre l'ensemble des services avec un réseau interne isolé, éliminant les problèmes de configuration réseau entre services.

---

## 5. Structure du projet et organisation du code

Le code est organisé selon une architecture **MVC allégée** (Modèle-Contrôleur, sans couche Vue), complétée par une couche de services pour les logiques métier complexes :

```
backend/
├── index.js                    # Bootstrap : connexion DB, MQTT, routes, démarrage serveur
├── db.js                       # Singleton de connexion Mongoose
├── models/                     # Schémas Mongoose (couche Modèle)
│   ├── AuthUser.js             # Utilisateurs d'authentification
│   ├── User.js                 # Profils apiculteurs
│   ├── Rucher.js               # Sites apicoles
│   ├── Ruche.js                # Colonies individuelles
│   ├── Mesure.js               # Données capteurs time-series
│   ├── Intervention.js         # Registre d'inspections
│   └── Batch.js                # Batches MQTT bruts (traçabilité)
├── routes/                     # Contrôleurs Express (couche Contrôleur)
│   ├── auth.js                 # Authentification
│   ├── ruchers.js / ruches.js  # Gestion des entités apicoles
│   ├── mesures.js              # Historique et downsampling
│   ├── interventions.js        # Journal d'inspections
│   ├── stream.js               # Endpoint SSE
│   ├── ingest.js               # Ingestion HTTP externe
│   ├── weather.js              # Proxy Open-Meteo
│   ├── heartbeat.js            # Supervision des nœuds
│   └── health.js               # Healthcheck HTTP
├── services/                   # Logiques métier découplées
│   ├── mqttIngestion.js        # Abonnement MQTT + traitement des batches
│   └── batchEmitter.js         # EventEmitter partagé (bus interne)
└── middleware/
    └── jwtAuth.js              # Vérification et décodage du token JWT
```

Le fichier `index.js` joue le rôle de **point d'assemblage** : il initialise la connexion MongoDB, démarre le service d'ingestion MQTT, enregistre tous les routeurs Express et lance le serveur HTTP. Cette centralisation facilite la lecture du flux d'initialisation et le contrôle de l'ordre de démarrage des services.

---

## 6. Modélisation des données

### 6.1 Entités principales

La base de données BeeSafe s'articule autour de cinq collections principales :

**Rucher** (site apicole)
> Représente un emplacement physique regroupant plusieurs ruches. Contient les coordonnées GPS, l'adresse, le type d'exploitation (amateur/professionnel) et une référence vers le propriétaire apiculteur.

**Ruche** (colonie individuelle)
> Représente une ruche physique avec ses métadonnées (type Dadant/Langstroth, origine de l'essaim, informations sur la reine, photo). Le champ `nodeId` fait le lien entre l'entité logique et le nœud IoT physique qui l'équipe.

**Mesure** (donnée capteur — collection time-series)
> Document créé à chaque réception de mesure. Contient les valeurs brutes des capteurs (`temperature`, `humidity`, `weight` en grammes, `rssi`, `snr`), la prédiction IA (`prediction`), et un `timestamp` horodaté par le serveur.

**Intervention** (journal d'inspection)
> Registre structuré des visites apicoles. Chaque document capture l'état observé de la colonie (comportement, santé, présence de reine, signes de maladies), les opérations effectuées (traitement, récolte, nourrissement) et les données de récolte (cadres hausse, miel estimé).

**Batch** (batch MQTT brut)
> Archive du payload MQTT complet reçu de la passerelle. Permet la traçabilité complète et le re-traitement des données en cas d'anomalie de parsing.

### 6.2 Relations entre entités

```
Apiculteur (User)
    │
    └── possède → Rucher (1..N)
                     │
                     └── contient → Ruche (1..N)
                                       │
                                       ├── génère → Mesure (1..∞, time-series)
                                       ├── reçoit → Intervention (0..∞)
                                       └── associée à → Nœud IoT (nodeId)
```

---

## 7. Sécurité et authentification

### 7.1 Flux d'authentification

L'authentification suit un flux standard OAuth-like simplifié :

1. L'utilisateur soumet ses identifiants via `POST /api/auth/login`
2. Le serveur vérifie le hash bcrypt du mot de passe stocké en base
3. En cas de succès, un JWT signé avec `JWT_SECRET` (durée 7 jours) est retourné
4. Le client stocke ce token de manière sécurisée et l'envoie dans le header `Authorization: Bearer <token>` à chaque requête
5. Le middleware `jwtAuth.js` intercepte toutes les requêtes protégées, vérifie la signature et l'expiration du token, et injecte le payload utilisateur dans `req.user`

### 7.2 Endpoints publics vs protégés

| Catégorie | Endpoints | Protection |
|---|---|---|
| Authentification | `POST /api/auth/register`, `POST /api/auth/login` | Aucune |
| Ingestion IoT | `POST /api/ingest` | Clé API dans le header (`X-API-Key`) |
| Toutes les autres routes | `/api/ruchers/*`, `/api/ruches/*`, `/api/mesures/*`, etc. | JWT obligatoire |

Le choix d'une **clé API distincte** pour l'ingestion (plutôt que JWT) est délibéré : les passerelles LoRa n'ont pas de mécanisme de renouvellement de token. Une clé statique, configurée une fois dans l'environnement de la passerelle, est plus robuste pour ce cas d'usage.

### 7.3 Initialisation automatique de l'administrateur

Au démarrage, si les variables `SEED_EMAIL` et `SEED_PASSWORD` sont définies dans l'environnement et qu'aucun utilisateur avec cet email n'existe, le serveur crée automatiquement le compte administrateur. Ce mécanisme de **seed automatique** évite l'étape manuelle de création du premier compte lors d'un déploiement vierge.

---

## 8. Pipeline d'ingestion des données IoT

### 8.1 Flux MQTT (voie principale)

Le service `mqttIngestion.js` constitue le point d'entrée principal des données capteurs. Son fonctionnement se déroule en plusieurs étapes :

**Étape 1 — Abonnement**  
Au démarrage, le service se connecte au broker Mosquitto et souscrit au topic wildcard `ruche/node/+/batch`. Le `+` est un joker qui capture le `nodeId` de n'importe quel nœud, rendant le système extensible sans modification du code.

**Étape 2 — Parsing et validation**  
Chaque message MQTT est parsé en JSON. Le payload est attendu dans ce format :

```json
{
  "node_id": 1,
  "rssi": -85,
  "snr": 7.5,
  "measurements": [
    { "temperature": 34.5, "humidity": 65.2, "weight": 32500, "prediction": 0 }
  ]
}
```

**Étape 3 — Résolution de la ruche**  
Le service interroge MongoDB pour retrouver la ruche associée au `node_id` reçu. Si aucune ruche n'est configurée pour ce nœud, le batch est ignoré avec un message de log d'avertissement.

**Étape 4 — Horodatage serveur**  
Plutôt que d'utiliser le timestamp fourni par l'ESP32 (sujet à dérive d'horloge), chaque mesure est **horodatée à la réception par le serveur**. Les mesures d'un même batch reçoivent des timestamps décalés de 5 secondes chacune pour préserver l'ordre chronologique intra-batch.

**Étape 5 — Persistance**  
Les mesures sont insérées en base via `Mesure.insertMany()` pour optimiser les performances d'écriture. Le batch complet est également archivé dans la collection `Batch` pour traçabilité.

**Étape 6 — Émission de l'événement temps réel**  
Dès la sauvegarde confirmée, `batchEmitter.emit('new_batch', batchDoc)` notifie tous les clients SSE connectés via le bus d'événements interne.

### 8.2 Mapping des prédictions IA

Le modèle IA embarqué dans l'ESP32 retourne un code numérique (0 à 4) représentant l'état détecté de la colonie. Le backend effectue la traduction vers des libellés métier :

| Code | État détecté | Interprétation |
|---|---|---|
| 0 | Normal | Colonie saine, comportement standard |
| 1 | Reine manquante | Absence de ponte détectée, intervention recommandée |
| 2 | Naissance de reine | Présence de cellules royales, début de cycle de remplacement |
| 3 | Pré-essaimage | Surpopulation détectée, risque d'essaimage imminent |
| 4 | Essaimage | Départ d'un essaim en cours ou récent |

### 8.3 Voie d'ingestion HTTP

Un endpoint alternatif `POST /api/ingest` permet aux passerelles HTTP (alternatives à MQTT) d'envoyer des données directement au serveur. Il est protégé par une clé API statique dans le header `X-API-Key` et suit le même pipeline de traitement que la voie MQTT.

---

## 9. API REST — Conception et endpoints

### 9.1 Principes de conception

L'API suit les conventions REST classiques avec quelques adaptations pragmatiques :

- Les ressources sont nommées en français (`/ruchers`, `/ruches`, `/mesures`) pour maintenir la cohérence avec le domaine métier apicole
- Les suppressions en cascade (rucher → ruches → interventions) sont gérées côté serveur pour garantir l'intégrité référentielle, MongoDB n'ayant pas de contraintes de clé étrangère natives
- Le endpoint `PATCH` est utilisé pour les mises à jour partielles de ruches, `PUT` pour les mises à jour complètes de ruchers et interventions

### 9.2 Récapitulatif des endpoints

**Gestion des ruchers** (`/api/ruchers`)

| Méthode | Route | Description |
|---|---|---|
| GET | `/api/ruchers` | Liste tous les ruchers avec comptage de ruches |
| GET | `/api/ruchers/:id` | Détails d'un rucher et ses ruches associées |
| POST | `/api/ruchers` | Création d'un nouveau rucher |
| PUT | `/api/ruchers/:id` | Mise à jour complète d'un rucher |
| DELETE | `/api/ruchers/:id` | Suppression en cascade (rucher + ruches + interventions) |
| GET | `/api/ruchers/:id/stats` | Statistiques de production (récoltes, comportements, cadres) |

**Gestion des ruches** (`/api/ruches`)

| Méthode | Route | Description |
|---|---|---|
| GET | `/api/ruches/overview` | Tableau de bord global avec données capteurs et niveaux d'alerte |
| GET | `/api/ruches/:id` | Détails d'une ruche |
| POST | `/api/ruches` | Création avec mise à jour automatique du rucher parent |
| PATCH | `/api/ruches/:id` | Mise à jour partielle |
| DELETE | `/api/ruches/:id` | Suppression avec ses interventions |
| POST | `/api/ruches/:id/photo` | Upload de photo (stockage dans `uploads/ruches/`) |

**Données capteurs** (`/api/mesures`)

| Méthode | Route | Description |
|---|---|---|
| GET | `/api/mesures/history` | Historique avec downsampling adaptatif |
| GET | `/api/mesures/:nodeId` | N dernières mesures brutes |
| POST | `/api/mesures` | Insertion de batch de mesures |
| GET | `/api/mesures/debug-coverage` | Diagnostic de couverture temporelle |

**Autres ressources**

| Route | Méthode | Description |
|---|---|---|
| `/api/interventions` | GET, POST, PUT | Journal des inspections |
| `/api/stream/batches` | GET (SSE) | Flux temps réel |
| `/api/weather/forecast` | GET | Proxy prévisions météo |
| `/api/weather/geocoding` | GET | Proxy géocodage |
| `/api/weather/air-quality` | GET | Proxy qualité de l'air |
| `/api/heartbeat` | GET, POST | Supervision des nœuds IoT |
| `/api/health` | GET | Healthcheck du serveur |

---

## 10. Streaming temps réel par Server-Sent Events

### 10.1 Justification du choix SSE vs WebSocket

Plusieurs alternatives ont été évaluées pour le streaming temps réel :

| Technologie | Avantages | Inconvénients dans ce contexte |
|---|---|---|
| **Polling HTTP** | Simple, universel | Latence élevée, surcharge serveur |
| **WebSocket** | Bidirectionnel, faible latence | Complexe à implémenter et maintenir, problèmes avec certains proxies |
| **SSE (choisi)** | Simple, natif HTTP, unidirectionnel suffisant | Limité au sens serveur→client uniquement |

Dans le contexte BeeSafe, le flux de données est **strictement unidirectionnel** : les capteurs envoient des données que l'application affiche. Les SSE sont donc parfaitement adaptés : ils reposent sur une connexion HTTP standard, traversent les proxies sans configuration spéciale, et ne nécessitent aucune bibliothèque supplémentaire ni côté serveur ni côté client.

### 10.2 Architecture du flux SSE

Le flux de données temps réel suit ce chemin :

```
1. ESP32 mesure → encode → transmet via LoRa
       ↓
2. Passerelle LoRa reçoit → publie sur MQTT broker
       ↓
3. mqttIngestion.js reçoit → valide → insère en MongoDB
       ↓
4. batchEmitter.emit('new_batch', batchDoc)   ← bus interne Node.js
       ↓
5. stream.js écoute 'new_batch' → filtre par nodeId si requis
       ↓
6. Envoi SSE : res.write('event: batch\ndata: {...}\n\n')
       ↓
7. App mobile StreamProvider reçoit → met à jour l'état React
       ↓
8. Les écrans se re-rendent avec les nouvelles données
```

### 10.3 Détails d'implémentation

**Gestion de la connexion**  
Lors de la connexion d'un client SSE, le serveur :
1. Positionne les headers `Content-Type: text/event-stream`, `Cache-Control: no-cache`, `Connection: keep-alive` et `X-Accel-Buffering: no` (pour désactiver le buffering Nginx)
2. Envoie un événement `connected` de confirmation
3. Enregistre un listener sur `batchEmitter`
4. Configure un ping toutes les 25 secondes (`event: ping`) pour maintenir la connexion active à travers les proxies et load-balancers qui ferment les connexions inactives
5. Nettoie le listener à la déconnexion du client (événement `close` sur `req`)

**Bus d'événements interne**  
`batchEmitter.js` expose un singleton `EventEmitter` Node.js. Ce pattern de bus interne découple le service d'ingestion MQTT (`mqttIngestion.js`) du service de streaming (`stream.js`), évitant tout couplage direct entre ces deux modules.

---

## 11. Système d'alertes automatiques

### 11.1 Conception

L'endpoint `GET /api/ruches/overview` ne se contente pas de lister les ruches : il calcule en temps réel un **niveau d'alerte** pour chaque colonie en analysant les dernières mesures disponibles. Cette logique est exécutée côté serveur pour éviter de dupliquer des règles métier complexes dans le frontend mobile.

### 11.2 Règles d'alerte

Le calcul parcourt une hiérarchie de sévérité croissante. Le niveau le plus élevé atteint est retourné :

**Niveau `normal`**  
- Température comprise entre 30°C et 36°C (plage optimale pour une colonie saine)
- Humidité comprise entre 40% et 85%
- Pas de variation brutale détectée sur les 60 dernières minutes

**Niveau `warning`**  
- Température en dehors de la plage optimale mais dans une zone de vigilance (20–30°C ou 36–38°C)
- Humidité entre 85% et 90%

**Niveau `critical`** — Déclenche une alerte immédiate
- Température inférieure à 20°C ou supérieure à 38°C (risque pour la colonie)
- Humidité inférieure à 40% ou supérieure à 90%
- Chute de température supérieure à **2°C en moins de 60 minutes** (indicateur de perte de cluster ou de ventilation anormale)
- Chute de poids supérieure à **2 kg en moins de 10 minutes** (indicateur de vol de miel ou d'essaimage)

### 11.3 Détection des anomalies temporelles

La détection des chutes brutales (température et poids) repose sur la comparaison des mesures récentes avec des mesures antérieures dans une fenêtre glissante. Cet algorithme simple mais efficace permet de détecter des événements qui seraient invisibles sur des valeurs instantanées seules.

---

## 12. Traitement et agrégation des données historiques

### 12.1 Problématique du volume de données

Chaque nœud ESP32 envoie un batch de mesures toutes les quelques minutes. Sur une période d'un mois, cela représente des dizaines de milliers de points par ruche. Renvoyer l'intégralité de ces données à l'application mobile serait contre-productif : surcharge réseau, surcharge de rendu graphique, et perte de lisibilité visuelle.

### 12.2 Stratégie de downsampling adaptatif

L'endpoint `GET /api/mesures/history` implémente un **downsampling automatique** dont la granularité s'adapte à la plage temporelle demandée :

| Plage demandée | Granularité retournée | Nb de points typique |
|---|---|---|
| `day` (24h) | Données brutes | ~288 points (1 par 5 min) |
| `week` (7 jours) | Moyenne sur 15 minutes | ~672 points |
| `month` (30 jours) | Moyenne sur 1 heure | ~720 points |
| `all` (tout) | Moyenne sur 6 heures | Variable |

L'agrégation est réalisée par pipeline MongoDB Aggregation avec des opérateurs `$group` sur des intervalles de temps calculés à l'aide de `$dateTrunc`. Cette approche délègue le calcul au moteur de base de données, évitant de charger des millions de documents en mémoire Node.js.

### 12.3 Conversion des unités

Le poids est stocké en base en **grammes** (entier, précision maximale) mais retourné par l'API en **kilogrammes** (÷ 1000) pour l'affichage. Cette conversion est appliquée dans la réponse HTTP, préservant la précision en base de données tout en simplifiant l'affichage côté mobile.

---

## 13. Proxy météorologique

L'application mobile nécessite des données météorologiques liées aux coordonnées GPS de chaque rucher (températures, précipitations, vent, qualité de l'air) pour aider les apiculteurs à contextualiser les anomalies capteurs.

L'API publique Open-Meteo a été retenue pour sa **gratuité et l'absence de clé API requise**. Cependant, appeler cette API directement depuis l'application mobile poserait deux problèmes :
1. **Restrictions CORS** : les navigateurs et certains environnements mobiles bloquent les appels cross-origin non autorisés
2. **Exposition de l'URL backend** : si la logique de construction des URLs était côté client, il serait trivial de reverse-engineer l'infrastructure

Le backend expose donc trois endpoints proxy (`/api/weather/forecast`, `/api/weather/geocoding`, `/api/weather/air-quality`) qui transmettent les paramètres à Open-Meteo et retransmettent les réponses au client, résolvant les deux problèmes ci-dessus.

---

## 14. Infrastructure et déploiement Docker

### 14.1 Architecture des services

L'infrastructure complète est définie dans un `docker-compose.yml` unique à la racine du projet, orchestrant quatre services :

| Service | Image | Ports exposés | Rôle |
|---|---|---|---|
| `mongodb` | `mongo:latest` | Aucun (interne) | Base de données |
| `mosquitto` | `eclipse-mosquitto` | 1883 (MQTT), 9001 (WS) | Broker MQTT |
| `beehive-backend` | Build local | 3000 | Serveur API Node.js |
| `homeassistant` | `homeassistant/home-assistant` | Interne | Intégration domotique |

### 14.2 Isolation réseau et sécurité

Tous les services communiquent via un réseau Docker interne nommé `ha_network`. **MongoDB n'est jamais exposé sur un port public** : il n'est accessible que par le service `beehive-backend` au sein du réseau Docker. Cette décision de sécurité élémentaire protège les données contre tout accès non autorisé depuis l'extérieur.

Seuls les ports strictement nécessaires sont exposés à l'hôte :
- Port `3000` : API REST et SSE (consommés par l'app mobile)
- Ports `1883` et `9001` : MQTT (consommés par la passerelle LoRa et Home Assistant)

### 14.3 Script de maintenance

Le fichier `cleanup-future-mesures.js` est un script utilitaire conçu pour corriger les artefacts de données causés par les dérives d'horloge des capteurs ESP32. Si un capteur transmet un timestamp dans le futur (horloge mal synchronisée), les mesures correspondantes apparaissent dans l'interface comme futures et faussent les graphiques.

Ce script identifie et supprime ces documents anomaux. Il n'est pas exécuté automatiquement pour éviter toute suppression non contrôlée — il doit être lancé manuellement par un administrateur après vérification :

```bash
node cleanup-future-mesures.js
```

---

## 15. Problèmes rencontrés et solutions

### 15.1 Dérive d'horloge des capteurs ESP32

**Problème** : Les modules ESP32 sans synchronisation NTP (Network Time Protocol) dérivent rapidement dans le temps. Certains capteurs transmettaient des timestamps avec plusieurs heures ou jours d'écart par rapport à l'heure réelle, corrompant les graphiques historiques.

**Solution** : Le backend **ignore systématiquement le timestamp fourni par le capteur** et horodate chaque mesure à l'instant de sa réception par le serveur. Pour les batches contenant plusieurs mesures, un décalage artificiel de 5 secondes est appliqué entre chaque mesure pour préserver l'ordre intra-batch.

### 15.2 Thrashing de re-renders côté mobile lors des rafales MQTT

**Problème** : Lors de la reconnexion d'un nœud après une période hors-ligne, la passerelle envoyait plusieurs batches en rafale. Chaque batch déclenchait une mise à jour d'état React dans `StreamProvider`, causant des dizaines de re-renders en quelques secondes et dégradant les performances de l'interface.

**Solution** : Un mécanisme de **buffer + flush différé** a été implémenté côté application mobile : les batches entrants sont accumulés dans une file, puis appliqués à l'état React en une seule opération toutes les 750 ms via `setInterval`. Cette solution réduit le nombre de re-renders de plusieurs dizaines à un seul par intervalle, quelle que soit la cadence d'arrivée des batches.

### 15.3 Perte de connexion SSE en arrière-plan

**Problème** : Sur iOS et Android, les applications passant en arrière-plan voient leurs connexions réseau suspendues par le système d'exploitation pour économiser la batterie. La connexion SSE était ainsi régulièrement perdue, sans mécanisme de reconnexion.

**Solution** : Le `StreamProvider` écoute les événements `AppState` de React Native (`active`, `background`, `inactive`). Lorsque l'application passe en arrière-plan, la connexion SSE est **volontairement fermée** pour libérer les ressources. Lors du retour au premier plan, une reconnexion automatique est initiée avec un **backoff exponentiel** (2s → 4s → 8s → … → 30s max, 10 tentatives).

---

## 16. Perspectives d'évolution

### 16.1 Notifications push

L'ajout de notifications push (via Expo Notifications ou Firebase Cloud Messaging) permettrait d'alerter les apiculteurs même lorsque l'application est fermée. Le backend possède déjà la logique d'alerte — il suffirait d'y brancher un service d'envoi de notifications.

### 16.2 Authentification multi-rôles

La structure actuelle distingue les utilisateurs d'authentification (`AuthUser`) des profils apiculteurs (`User`), mais ne gère pas de hiérarchie de rôles. L'ajout d'un champ `role` (admin / apiculteur / lecteur) permettrait une gestion fine des permissions, utile dans un contexte multi-exploitations.

### 16.3 Agrégation avancée et export

L'ajout d'un endpoint d'export CSV ou PDF des données historiques faciliterait le travail des apiculteurs qui souhaitent analyser leurs données dans des outils tiers (tableur, logiciels apicoles).

### 16.4 Indexation MongoDB optimisée

Avec la croissance du volume de données, la collection `Mesure` bénéficierait d'index composites sur `(nodeId, timestamp)` pour accélérer les requêtes d'historique. L'utilisation de MongoDB Time Series Collections (disponible depuis MongoDB 5.0) pourrait également être envisagée pour optimiser le stockage et les performances des données capteurs.

### 16.5 Intégration d'un bus de messages

Pour une infrastructure plus robuste à grande échelle, le bus d'événements interne (`batchEmitter` basé sur `EventEmitter`) pourrait être remplacé par un système de messages distribué (Redis Pub/Sub, ou NATS) permettant de déployer plusieurs instances du backend en parallèle.

---

## 17. Conclusion

Le backend BeeSafe réalise l'objectif d'un serveur IoT complet, depuis la réception des données brutes des capteurs ESP32 jusqu'à leur diffusion en temps réel vers l'application mobile. Les choix architecturaux (Node.js événementiel, MongoDB schéma flexible, SSE plutôt que WebSocket, Docker Compose) se sont révélés cohérents avec les contraintes du projet : déploiement sur une VM à ressources limitées, données hétérogènes et évolutives, et nécessité de latences faibles pour un usage terrain.

Les problèmes rencontrés — dérive d'horloge des capteurs, thrashing de re-renders, gestion du cycle de vie réseau mobile — ont donné lieu à des solutions pragmatiques qui renforcent la robustesse du système dans des conditions d'utilisation réelles.

Le système est aujourd'hui opérationnel et testé en conditions réelles sur des ruches instrumentées. Les perspectives d'évolution identifiées (notifications push, multi-rôles, indexation avancée) constituent la feuille de route naturelle pour la prochaine phase de développement.

---

*Document généré dans le cadre du stage de 4ème année — ESIEA Paris, 2026.*
