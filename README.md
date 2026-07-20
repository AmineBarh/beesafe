# BeeSafe — Rapport Général du Projet

**Système de surveillance connectée de ruches d'abeilles**  
**Auteur** : Mohamed Amine Barhoumi  
**Établissement** : ESIEA Paris  
**Date** : Juillet 2026

---

## Table des matières

1. [Présentation du projet](#1-présentation-du-projet)
2. [Architecture générale du système](#2-architecture-générale-du-système)
3. [Matériel utilisé (Hardware)](#3-matériel-utilisé-hardware)
4. [Nœud capteur — Firmware ESP32](#4-nœud-capteur--firmware-esp32)
5. [Passerelle — Firmware Gateway ESP32](#5-passerelle--firmware-gateway-esp32)
6. [Infrastructure serveur — Docker](#6-infrastructure-serveur--docker)
7. [Backend — API Node.js](#7-backend--api-nodejs)
8. [Application mobile — React Native](#8-application-mobile--react-native)
9. [Flux de données de bout en bout](#9-flux-de-données-de-bout-en-bout)
10. [Structure du dépôt](#10-structure-du-dépôt)
11. [Déploiement rapide](#11-déploiement-rapide)
12. [Conclusion](#12-conclusion)

---

## 1. Présentation du projet

BeeSafe est un système IoT complet de surveillance de ruches d'abeilles, conçu pour fournir aux apiculteurs une vision en temps réel de l'état de leurs colonies depuis une application mobile, même en déplacement.

Le projet répond à un problème concret : les visites manuelles des ruches sont contraignantes (équipement, temps, dérangement des abeilles), et des événements critiques comme l'essaimage ou la perte de reine peuvent passer inaperçus entre deux visites. BeeSafe surveille en continu les indicateurs clés de chaque ruche :

- **Température intérieure** : reflète l'état thermique de la colonie (normale : 34–36°C)
- **Humidité** : indicateur de santé du couvain et de la qualité du miel
- **Poids** : suivi de la production de miel et détection d'essaimage (chute soudaine)
- **Son de la colonie** : analyse IA embarquée pour détecter des comportements anormaux (essaimage imminent, absence de reine, éclosion)

---

## 2. Architecture générale du système

Le système BeeSafe se compose de **5 couches distinctes** qui communiquent en cascade :

```
╔══════════════════════════════════════════════════════════════════╗
║                     COUCHE 1 — CAPTEURS                          ║
║                                                                  ║
║  ┌─────────────────┐     ┌─────────────────┐                    ║
║  │  Nœud Capteur 1 │     │  Nœud Capteur N │   (1 par ruche)    ║
║  │  ESP32 + DHT22  │     │  ESP32 + DHT22  │                    ║
║  │  + HX711 + Micro│     │  + HX711 + Micro│                    ║
║  │  + LoRa SX1276  │     │  + LoRa SX1276  │                    ║
║  └────────┬────────┘     └────────┬────────┘                    ║
╚═══════════╪══════════════════════╪═════════════════════════════╝
            │  Radio LoRa 433 MHz  │
            │  SF7, BW125, CR4/5   │
            │  Paquet binaire 88B  │
╔═══════════╪══════════════════════╪═════════════════════════════╗
║           ▼        COUCHE 2      ▼    PASSERELLE                ║
║                                                                  ║
║  ┌──────────────────────────────────────────┐                   ║
║  │  Passerelle (Gateway)                    │                   ║
║  │  ESP32 + LoRa SX1276 + WiFi              │                   ║
║  │  • Réception LoRa (433 MHz)              │                   ║
║  │  • Validation checksum XOR               │                   ║
║  │  • Conversion binaire → JSON             │                   ║
║  │  • Horodatage NTP (Europe/Paris)         │                   ║
║  │  • Publication MQTT + HTTP POST          │                   ║
║  └──────────────┬───────────────────────────┘                   ║
╚═════════════════╪═══════════════════════════════════════════════╝
                  │  WiFi LAN (TCP/IP)
        ┌─────────┴──────────┐
        │ MQTT (port 1883)   │  HTTP POST (port 3000)
        ▼                    ▼
╔═══════════════╗   ╔════════════════════════════════════════════╗
║  COUCHE 3     ║   ║             COUCHE 4 — BACKEND             ║
║  BROKER MQTT  ║   ║                                            ║
║               ║   ║  ┌──────────────────────────────────────┐ ║
║  Mosquitto    ║   ║  │  API Node.js (port 3000)             │ ║
║  (Docker)     ║──▶║  │  • POST /api/ingest/batch            │ ║
║  port 1883    ║   ║  │  • WebSocket SSE temps réel          │ ║
║               ║   ║  │  • Auth JWT                          │ ║
╚═══════════════╝   ║  │  • REST API complète                 │ ║
                    ║  └─────────────┬────────────────────────┘ ║
                    ║                │                            ║
                    ║  ┌─────────────▼────────────────────────┐ ║
                    ║  │  MongoDB (Docker)                    │ ║
                    ║  │  • ruches, mesures, utilisateurs     │ ║
                    ║  │  • interventions, ruchers            │ ║
                    ║  └──────────────────────────────────────┘ ║
                    ╚════════════════════════════════════════════╝
                                      │
                              HTTPS / WiFi / 4G
                                      │
╔═════════════════════════════════════▼══════════════════════════╗
║                   COUCHE 5 — APPLICATION MOBILE                 ║
║                                                                 ║
║  ┌─────────────────────────────────────────────────────────┐   ║
║  │  BeeHiveApp — React Native (Expo SDK 54)                │   ║
║  │  • Tableau de bord ruchers & ruches                     │   ║
║  │  • Graphiques temps réel via SSE                        │   ║
║  │  • Détection IA on-device (ONNX Runtime)                │   ║
║  │  • Analyse de cadres (caméra)                           │   ║
║  │  • Gestion des interventions (vocal)                    │   ║
║  └─────────────────────────────────────────────────────────┘   ║
╚═════════════════════════════════════════════════════════════════╝
```

---

## 3. Matériel utilisé (Hardware)

### 3.1 Composants du nœud capteur (1 exemplaire par ruche)

| Composant | Référence | Rôle |
|---|---|---|
| Microcontrôleur | **ESP32 DevKit v1** | Cerveau du nœud : gestion capteurs, IA, LoRa |
| Capteur temp/humidité | **DHT22** (AM2302) | Mesure T° (−40 à +80°C, ±0,5°C) et humidité (0–100%, ±2%) |
| Cellule de charge | **HX711 + Load Cell 120 kg** | Pesée de la ruche (résolution ~1 g, 24 bits ADC) |
| Microphone | **MAX4466** (ou INMP441) | Capture audio de la colonie pour analyse IA |
| Module radio | **SX1276 LoRa 433 MHz** | Transmission longue portée vers la passerelle |
| Alimentation | **5V continu (filaire)** | Alimentation permanente via câble depuis une source externe au rucher |
| Câblage capteurs | **Câble Ethernet RJ45** | Liaison entre la carte ESP32 (extérieure) et les capteurs dans le boitier 3D intérieur |
| Boitier capteur | **Pièce imprimée 3D** | Boitier sur-mesure vissé dans le réducteur d'entrée, inséré à l'intérieur de la ruche |

---

### 3.2 Boitier capteur imprimé en 3D

Un composant mécanique spécifique a été conçu et imprimé en 3D pour intégrer les capteurs (DHT22 + microphone) **à l'intérieur de la ruche** de manière non intrusive, sans aucune modification permanente de la structure.

```
Vue de côté — installation dans le réducteur d'entrée

  Extérieur          Réducteur d'entrée (planche)        Intérieur ruche
      │                          │                               │
      │   ┌──────────────────────┴───────────────────────────┐   │
      │   │              Planche d'entrée (ruche)            │   │
      │   │   ┌───────────────────────────────────────────┐  │   │
      │   │   │            BOITIER 3D                     │  │   │
      │   │   │  (vissé dans le réducteur d'abeilles)     │  │   │
      │   │   │                                           │  │   │
      │   │   │   ┌──────────┐      ┌──────────┐         │  │   │
      │   │   │   │  DHT22   │      │ MAX4466  │         │  │   │
      │   │   │   │ T° + HR  │      │  Micro   │         │  │   │
      │   │   │   └──────────┘      └──────────┘         │  │   │
      │   │   │                                           │  │   │
      │   │   │  [ouvertures calibrées air + acoustique]  │  │   │
      │   │   └───────────────────────┬───────────────────┘  │   │
      │   └───────────────────────────┼──────────────────────┘   │
      │                               │                           │
      │              Câble Ethernet (sort de la ruche)            │
      │                               │                           │
      │              ┌────────────────▼────────────┐             │
      │              │  Carte ESP32 + LoRa          │             │
      │              │  (fixée à l'extérieur)        │             │
      │              │  Alimentation 5V filaire      │             │
      │              └──────────────────────────────┘             │
```

**Conception du boitier 3D :**

- **Matériau** : PLA (résistance thermique jusqu'à ~60°C, suffisant pour l'intérieur d'une ruche)
- **Fixation** : vissé directement dans le **réducteur d'entrée** (planche standard présente sur toutes les ruches Langstroth) — aucune modification destructive de la ruche
- **Contenu** : loge le DHT22 et le microphone MAX4466, avec des ouvertures calibrées permettant la circulation d'air pour la mesure de température et l'entrée acoustique
- **Câblage sortant** : un câble Ethernet standard (4 paires tressées, 8 fils) sort du boitier et relie les capteurs à la carte ESP32 positionnée à l'extérieur de la ruche

**Avantages de cette conception :**
- Le boitier protège les composants électroniques des abeilles (propolis, cire) tout en restant perméable à l'air et au son
- La carte ESP32 et le module LoRa restent à l'extérieur : pas de contrainte thermique, meilleure qualité signal radio, accès facile pour maintenance
- Le réducteur d'entrée est un élément standard et amovible : le capteur peut être retiré sans déranger la colonie

---

### 3.3 Alimentation et câblage

**Alimentation 5V filaire (continu) :**

Le nœud capteur est alimenté par une **alimentation 5V continue filaire**, depuis une source externe permanente installée au rucher. Ce choix a été fait pour plusieurs raisons :

- **Continuité de service** : alimentation permanente garantie, aucun risque de panne par décharge de batterie
- **Simplicité de déploiement** : pas de gestion de charge, pas de surveillance de niveau de batterie à implanter dans le firmware
- **Coût réduit** : économie sur les composants de gestion d'énergie (TP4056, protection de cellule, LiPo)

L'alimentation est distribuée via le même câble Ethernet que le bus de données capteurs (2 fils dédiés VCC/GND sur les 8 disponibles).

**Utilisation du câble Ethernet comme bus de capteurs :**

Un câble Ethernet standard (Cat5e ou Cat6, paires tressées) relie le boitier 3D intérieur à la carte ESP32 extérieure, regroupant en un seul faisceau le **bus de données** des capteurs et **l'alimentation** électrique :

```
Paire 1 (Orange/Blanc-Orange)   → DHT22 DATA + GND
Paire 2 (Vert/Blanc-Vert)       → HX711 SCK + DOUT
Paire 3 (Bleu/Blanc-Bleu)       → MAX4466 OUT + GND
Paire 4 (Marron/Blanc-Marron)   → VCC 5V + GND (alimentation)
```

- **Avantages** : paires tressées = réduction des interférences électromagnétiques, câble robuste et souple, connecteurs RJ45 permettant un démontage/remplacement rapide, disponible en grande longueur
- **Longueur utilisée** : ~1–2 m (distance entre le boitier 3D intérieur et la carte ESP32 extérieure)

---

### 3.4 Brochage ESP32 — Nœud capteur

```
ESP32 GPIO    Composant       Fonction
─────────     ─────────       ────────
GPIO 4        DHT22 DATA      Température & Humidité
GPIO 5        HX711 SCK       Horloge pesée
GPIO 17       HX711 DOUT      Données pesée
GPIO 34       MAX4466 OUT     Signal audio (ADC)
GPIO 18       LoRa NSS        SPI Chip Select
GPIO 23       LoRa RST        Reset radio
GPIO 26       LoRa DIO0       Interruption TX done
GPIO 5        LoRa SCK        SPI Clock
GPIO 19       LoRa MISO       SPI MISO
GPIO 27       LoRa MOSI       SPI MOSI
3V3           DHT22 VCC       Alimentation capteur
VIN (5V)      HX711 VCC       Alimentation pont de jauge
GND           Tous            Masse commune
```

**Cycle de vie du nœud capteur :**

```
┌───────────────────────────────────────────────────────────┐
│ RÉVEIL (toutes les ~5 minutes)                            │
│   ↓                                                       │
│ Lecture DHT22 (via câble Ethernet, boitier 3D) → T°, HR  │
│   ↓                                                       │
│ Lecture HX711 (via câble Ethernet) → Poids (moy. 10 mes.)│
│   ↓                                                       │
│ Capture audio MAX4466 → FFT → Inférence IA               │
│   ↓                                                       │
│ Ajout mesure au buffer local (6 max)                      │
│   ↓                                                       │
│ Buffer plein ? ──Oui──▶ Transmission LoRa (88B)          │
│              └─Non──▶ Attente (alimentation filaire)      │
└───────────────────────────────────────────────────────────┘
```

---

### 3.5 Composants de la passerelle (1 exemplaire par rucher)

| Composant | Référence | Rôle |
|---|---|---|
| Microcontrôleur | **ESP32 DevKit v1** | Réception LoRa, WiFi, publication MQTT/HTTP |
| Module radio | **SX1276 LoRa 433 MHz** | Réception des batches des nœuds |
| Alimentation | **5V secteur** (USB ou bloc) | Toujours alimentée — pas de mode veille |
| LED indicateur | GPIO 4 | Feedback visuel réception paquet / erreur |

**Brochage ESP32 — Passerelle :**

```
ESP32 GPIO    Composant       Fonction
─────────     ─────────       ────────
GPIO 5        LoRa SCK        SPI Clock
GPIO 19       LoRa MISO       SPI MISO
GPIO 27       LoRa MOSI       SPI MOSI
GPIO 18       LoRa NSS        SPI Chip Select
GPIO 23       LoRa RST        Reset matériel
GPIO 26       LoRa DIO0       Interruption paquet reçu
GPIO 4        LED             Indicateur réception / panique
```

**Paramètres radio LoRa :**

```
Fréquence        : 433 MHz (bande ISM — libre en Europe)
Spreading Factor : SF7  → débit 5,5 kbps, portée ~1-2 km
Bandwidth        : 125 kHz
Coding Rate      : 4/5
CRC matériel     : activé
Taille paquet    : 88 bytes (BatchPayload)
```

---

### 3.6 Serveur / Machine hôte

| Composant | Spécification | Rôle |
|---|---|---|
| Machine hôte | PC / Raspberry Pi 4 / VPS Linux | Héberge les containers Docker |
| OS | Linux (Ubuntu 22.04 recommandé) | Stabilité Docker |
| RAM minimale | 2 Go | MongoDB + Node.js + Mosquitto |
| Réseau | WiFi 2,4 GHz (même réseau que la passerelle) | Accès MQTT et API |
| Port exposé | **3000** (API), **1883** (MQTT) | Accès depuis passerelle et app mobile |

---

## 4. Nœud capteur — Firmware ESP32

Le firmware du nœud capteur est développé avec **PlatformIO** (Arduino framework) et implémente un modèle d'inférence IA embarquée pour la classification audio des colonies.

**Responsabilités principales :**
- Lecture périodique des capteurs (DHT22, HX711, microphone) via les fils du câble Ethernet
- Inférence IA locale (modèle `.tflite` / ONNX) sur le signal audio pour classer l'état de la colonie en 5 catégories : `Normal`, `Missing Queen`, `Hatching`, `Pre-Swarm`, `Swarm`
- Accumulation de 6 mesures en mémoire (buffer circulaire)
- Transmission batch LoRa en un seul paquet binaire de 88 bytes

**Rapport technique détaillé** : [`sensor/RAPPORT_TECHNIQUE.md`](sensor/RAPPORT_TECHNIQUE.md)

---

## 5. Passerelle — Firmware Gateway ESP32

La passerelle est le pont entre le réseau radio LoRa et l'infrastructure IP. Elle fonctionne en écoute passive continue et publie chaque batch reçu via deux canaux indépendants.

**Responsabilités principales :**
- Écoute LoRa 433 MHz en mode réception continue (non-bloquant)
- Validation : taille exacte 88 bytes + checksum XOR
- Reconstruction des timestamps absolus via NTP (Europe/Paris)
- Publication MQTT vers le broker Mosquitto (topics structurés `ruche/node/{id}/...`)
- Publication HTTP POST vers le backend (`/api/ingest/batch`) avec clé API
- Watchdog WiFi (reconnexion auto toutes les 30 s)

**Configuration réseau** (`gateway/src/wifi_config.h`) :

```
WiFi SSID       : BeeSafe_WiFi
Serveur MQTT    : {SERVER_HOST}:1883
Backend API     : {SERVER_HOST}:3000/api/ingest/batch
Clé API ingest  : beesafe-ingest-2026-secret
Topic base MQTT : ruche/
```

**Rapport technique détaillé** : [`gateway/RAPPORT_TECHNIQUE.md`](gateway/RAPPORT_TECHNIQUE.md)

---

## 6. Infrastructure serveur — Docker

Tous les services serveur sont orchestrés avec **Docker Compose** depuis la racine du projet (`docker-compose.yml`).

### 6.1 Services

```yaml
# docker-compose.yml — résumé des services
services:
  mosquitto:       # Broker MQTT  — port 1883 (TCP) + 9001 (WebSocket)
  mongodb:         # Base de données — interne uniquement (non exposée)
  beehive-backend: # API Node.js   — port 3000
```

> **Note** : Un service `homeassistant` (image `2025.10.4`) est présent dans le compose mais non exposé publiquement (port 8123 interne uniquement).

### 6.2 Réseau interne

Tous les services partagent le réseau Docker `ha_network`. La communication interne (backend ↔ MongoDB, backend ↔ Mosquitto) se fait via les noms de service DNS Docker (`mongodb`, `mqtt`) sans passer par le réseau hôte.

### 6.3 Volumes persistants

```
./volumes/config/        → Configuration Mosquitto (mosquitto.conf)
./volumes/data/          → Données MQTT persistantes
./volumes/log/           → Logs Mosquitto
./volumes/mongodb_data/  → Données MongoDB (ruches, mesures, users)
./volumes/homeConfig/    → Configuration Home Assistant
```

### 6.4 Lancement

```bash
# Démarrer tous les services
docker-compose up -d

# Vérifier l'état
docker-compose ps

# Logs du backend
docker-compose logs -f beehive-backend

# Arrêt
docker-compose down
```

---

## 7. Backend — API Node.js

Le backend BeeSafe est une API REST + SSE développée en **Node.js / Express**, conteneurisée dans Docker.

**Fonctionnalités principales :**
- `POST /api/ingest/batch` — Point d'entrée des données capteurs (protégé par clé API `x-api-key`)
- `GET /api/ruches` / `POST /api/ruches` — CRUD des ruches
- `GET /api/ruchers` — Gestion des ruchers (groupes de ruches géolocalisés)
- `GET /api/measures/:rucheId` — Historique des mesures paginé
- `GET /api/stream/:rucheId` — Flux SSE temps réel (Server-Sent Events)
- Auth JWT — Login / register, tokens stockés côté client (React Native Keychain)
- Écoute MQTT — Subscribe au topic `ruche/#` pour ingérer les données publiées par la passerelle

**Rapport technique détaillé** : [`backend/RAPPORT_TECHNIQUE.md`](backend/RAPPORT_TECHNIQUE.md)

---

## 8. Application mobile — React Native

L'application **BeeHiveApp** est développée avec **React Native + Expo SDK 54** et cible iOS et Android.

**Écrans principaux :**

| Écran | Description |
|---|---|
| `RuchesOverview` | Liste de toutes les ruches avec dernière valeur en temps réel |
| `VueGlobale` | Graphiques historiques (T°, humidité, poids, prédiction) |
| `RucherFormScreen` | Création d'un rucher avec géolocalisation GPS |
| `InterventionScreen` | Saisie d'intervention par dictée vocale |
| `DetectionScreen` | Détection IA on-device via caméra (ONNX Runtime) |
| `FrameAnalysisScreen` | Analyse de cadres de ruche par photo |

**Technologies clés :**
- `@react-navigation/native-stack` — Navigation entre écrans
- `onnxruntime-react-native` — Inférence IA on-device (modèle YOLO11)
- `expo/fetch` + ReadableStream — Flux SSE avec buffer 750 ms
- `react-native-keychain` — Stockage sécurisé JWT (Keychain iOS / Keystore Android)
- `react-native-svg` + `victory-native` — Graphiques de mesures

**Rapport technique détaillé** : [`BeeHiveApp/RAPPORT_TECHNIQUE.md`](BeeHiveApp/RAPPORT_TECHNIQUE.md)

---

## 9. Flux de données de bout en bout

Voici le parcours complet d'une mesure depuis le capteur jusqu'à l'affichage dans l'application :

```
① Nœud capteur (ESP32) — toutes les ~5 min
   ├─ Lecture DHT22 (boitier 3D, via câble Ethernet) → température, humidité
   ├─ Lecture HX711 (via câble Ethernet) → poids en grammes
   ├─ Capture audio MAX4466 → inférence IA → code prédiction (0-4)
   └─ Ajout au buffer local

② Quand buffer = 6 mesures → Transmission LoRa
   └─ Paquet binaire 88 bytes :
      [nodeId:2][count:1][mesure×6:84][checksum:1]

③ Passerelle reçoit le paquet LoRa
   ├─ Validation : taille == 88 && checksum XOR OK
   ├─ Reconstruction timestamps absolus via NTP
   └─ Double publication :
      ├─ MQTT → ruche/node/{id}/batch  (JSON)
      └─ HTTP POST → /api/ingest/batch (JSON + x-api-key)

④ Backend Node.js reçoit les données
   ├─ Via MQTT subscribe (broker Mosquitto)
   │   └─ Ou via HTTP POST direct
   ├─ Validation clé API + format JSON
   ├─ Persistance MongoDB (collection mesures)
   └─ Diffusion SSE → tous les clients connectés sur /api/stream/{rucheId}

⑤ Application mobile (React Native)
   ├─ StreamProvider lit le SSE (ReadableStream, buffer 750ms)
   ├─ HiveDataProvider met à jour le state global
   └─ Composants re-render avec les nouvelles valeurs
      ├─ Graphiques temps réel (température, humidité, poids)
      └─ Badge de prédiction IA (Normal / Swarm / etc.)
```

**Latence totale estimée** (conditions normales) :
- LoRa transmission : ~140 ms (SF7, 88 bytes)
- Traitement passerelle + HTTP POST : ~200 ms
- Backend → MongoDB → SSE push : ~50 ms
- **Total capteur → écran : < 1 seconde**

---

## 10. Structure du dépôt

```
beesafe/
├── README.md                    ← Ce fichier
│
├── docker-compose.yml           ← Orchestration Docker (Mosquitto, MongoDB, Backend)
│
├── gateway/                     ← Firmware passerelle ESP32
│   ├── src/
│   │   ├── main.cpp             ← Logique principale (LoRa → MQTT/HTTP)
│   │   └── wifi_config.h        ← Configuration réseau (WiFi, MQTT, API)
│   ├── platformio.ini           ← Dépendances PlatformIO
│   ├── HomeAssistant.yaml       ← Config optionnelle Home Assistant
│   └── RAPPORT_TECHNIQUE.md    ← Rapport technique gateway
│
├── backend/                     ← API Node.js / Express
│   ├── src/
│   │   ├── routes/              ← Routes API REST (ruches, mesures, auth, ingest)
│   │   ├── models/              ← Schémas Mongoose (Ruche, Mesure, User...)
│   │   ├── services/            ← MqttService, SseService
│   │   └── server.js            ← Point d'entrée Express
│   ├── Dockerfile
│   └── RAPPORT_TECHNIQUE.md    ← Rapport technique backend
│
├── BeeHiveApp/                  ← Application mobile React Native
│   ├── src/
│   │   ├── screens/             ← 6 écrans principaux
│   │   ├── components/          ← 22+ composants réutilisables
│   │   ├── context/             ← StreamProvider, HiveDataProvider
│   │   └── utils/               ← Pipeline ONNX, client HTTP, design tokens
│   ├── app.json
│   └── RAPPORT_TECHNIQUE.md    ← Rapport technique frontend
│
└── volumes/                     ← Données persistantes Docker (gitignored)
    ├── config/                  ← mosquitto.conf
    ├── data/                    ← Données MQTT
    ├── log/                     ← Logs Mosquitto
    └── mongodb_data/            ← Base de données MongoDB
```

---

## 11. Déploiement rapide

### Prérequis
- Docker & Docker Compose installés
- Node.js 18+ (pour développement local du backend)
- Expo CLI (pour l'application mobile)
- PlatformIO (pour compiler les firmwares ESP32)

### 1. Démarrer les services serveur

```bash
# Cloner le dépôt
git clone https://github.com/AmineBarh/beesafe.git
cd beesafe

# Créer le fichier de configuration backend
cp backend/.env.example backend/.env
# Éditer backend/.env avec vos paramètres JWT_SECRET, etc.

# Lancer les services
docker-compose up -d
```

### 2. Flasher la passerelle

```bash
cd gateway
# Configurer l'adresse IP du serveur dans src/wifi_config.h
pio run --target upload
pio device monitor  # Surveiller les logs série
```

### 3. Flasher les nœuds capteurs

```bash
cd sensor  # (ou dossier équivalent)
pio run --target upload
```

### 4. Lancer l'application mobile

```bash
cd BeeHiveApp
npm install
npx expo start
# Scanner le QR code avec Expo Go (iOS/Android)
```

---

## 12. Conclusion

BeeSafe est un projet IoT bout en bout qui couvre l'ensemble du spectre technique : électronique embarquée et protocoles radio bas niveau (LoRa, SPI), traitement du signal et inférence IA sur microcontrôleur, infrastructure cloud conteneurisée (Docker, MQTT, MongoDB), API temps réel (SSE), et application mobile native (React Native, ONNX on-device).

Les choix techniques ont été guidés par des contraintes réelles du terrain apicole :
- **LoRa 433 MHz** pour la pénétration en milieu boisé et la portée > 1 km sans infrastructure réseau
- **Payload binaire compact** (88 bytes) pour minimiser le Time on Air et l'énergie radio
- **Alimentation 5V filaire** pour une continuité de service garantie sans contrainte de batterie
- **Boitier 3D vissé dans le réducteur d'entrée** pour une intégration non intrusive dans la ruche, sans modification permanente
- **Câble Ethernet recyclé** comme bus de capteurs : blindé (paires tressées), robuste, démontable rapidement via connecteurs RJ45
- **IA embarquée** pour la classification audio sans dépendance réseau
- **SSE** plutôt que WebSocket pour la compatibilité React Native et la robustesse réseau mobile

---

*Document généré dans le cadre du stage de 4ème année — ESIEA Paris, 2026.*
