# 🐝 BeeHiveApp — Frontend

> **Application mobile React Native (Expo) pour la plateforme IoT de surveillance de ruches BeeSafe.**  
> Expo SDK 54 · React 19.1.0 · React Native 0.81.5

---

## Table des matières

- [Présentation](#présentation)
- [Stack technique](#stack-technique)
- [Structure du projet](#structure-du-projet)
- [Point d'entrée & Flux de démarrage](#point-dentrée--flux-de-démarrage)
- [Écrans](#écrans)
- [Composants](#composants)
- [Contextes (Providers)](#contextes-providers)
- [Couche src/ — API, Thème, Utilitaires](#couche-src)
- [Fonctionnalités clés & originalités](#fonctionnalités-clés--originalités)
- [Installation & Lancement](#installation--lancement)
- [Variables d'environnement](#variables-denvironnement)
- [Build & Déploiement (EAS)](#build--déploiement-eas)

---

## Présentation

BeeHiveApp est le frontend mobile du projet **BeeSafe** — un système intelligent de surveillance de ruches connectées. L'application se connecte à un backend Node.js/MongoDB via un flux **Server-Sent Events (SSE)** persistant et permet aux apiculteurs de :

- Surveiller les ruchers et les ruches individuelles en temps réel
- Visualiser les données capteurs : température, humidité, poids, RSSI/SNR LoRa
- Recevoir les prédictions IA sur l'état de la colonie (Normal, Reine manquante, Pré-essaimage, Essaimage…)
- Lancer une **détection de reine embarquée** via un modèle YOLO11 ONNX exécuté directement sur l'appareil
- Enregistrer les inspections (interventions) avec dictation vocale
- Gérer les emplacements de ruchers avec GPS et carte interactive
- Consulter les prévisions météo liées aux coordonnées GPS de chaque rucher

---

## Stack technique

| Bibliothèque | Version | Rôle |
|---|---|---|
| Expo | ~54.0.33 | Outillage de build & modules natifs |
| React | 19.1.0 | Framework UI |
| React Native | 0.81.5 | Rendu mobile |
| @react-navigation/native-stack | ^7.14.11 | Navigation entre écrans |
| onnxruntime-react-native | ^1.24.3 | Inférence ONNX embarquée (détection reine) |
| expo-camera | ~17.0.10 | Capture de frames caméra en temps réel |
| expo-image-picker | ~17.0.10 | Sélection de photos depuis la galerie |
| expo-speech-recognition | ^3.1.3 | Transcription vocale dans les formulaires |
| expo-speech | ~14.0.8 | Synthèse vocale (retour audio) |
| expo-location | ~19.0.8 | Coordonnées GPS pour les formulaires rucher |
| expo-maps | ~0.12.10 | Carte interactive avec marqueurs de ruches |
| expo-secure-store | ~15.0.8 | Stockage sécurisé du token JWT |
| react-native-svg | 15.12.1 | Sparklines & graphiques en barres SVG |
| @expo-google-fonts/dm-sans | ^0.4.2 | Typographie DM Sans |
| @react-native-async-storage/async-storage | 2.2.0 | Persistance locale légère |
| @react-native-community/datetimepicker | 8.4.4 | Sélecteur de date/heure pour les formulaires |

---

## Structure du projet

```
BeeHiveApp/
├── App.js                        # Point d'entrée — démarrage, auth, navigation
├── index.js                      # Expo registerRootComponent
├── app.config.js                 # Config Expo dynamique (plugins, icônes, permissions)
├── eas.json                      # Profils de build EAS (development, preview, production)
├── screens/
│   ├── LoginScreen.js            # Écran d'authentification (login JWT)
│   ├── RucherListScreen.js       # Accueil — liste de tous les ruchers
│   ├── RucherFormScreen.js       # Créer / modifier un rucher
│   ├── RucherDetailScreen.js     # Détail rucher avec liste de ruches + météo
│   ├── RuchesOverview.js         # Tableau de bord live d'une ruche
│   ├── VueGlobale.js             # Graphiques historiques & timeline d'interventions
│   ├── InterventionScreen.js     # Journal et saisie d'inspections
│   ├── ApiculteurListScreen.js   # Gestion des apiculteurs (admin)
│   ├── DetectionScreen.js        # Détection YOLO11 reine embarquée (caméra live)
│   └── FrameAnalysisScreen.js    # Analyse photo cadre (upload ou capture)
├── components/
│   ├── ActionCard.js
│   ├── ApiaryMap.js              # Carte de repli (web)
│   ├── ApiaryMap.native.js       # Carte native expo-maps (iOS/Android)
│   ├── ConnectionStatusBanner.js # Bannière de statut connexion SSE
│   ├── DataRow.js
│   ├── InspectionGrid.js
│   ├── InterventionFormModal.js  # Modal d'inspection avec saisie vocale
│   ├── InterventionsView.js
│   ├── MetricTile.js
│   ├── MiniBarChart.js
│   ├── ProductionCard.js
│   ├── QueenCard.js
│   ├── RucheFormModal.js
│   ├── SectionCard.js
│   ├── SensorCard.js
│   ├── SideNav.js
│   ├── Sparkline.js
│   ├── StatusPill.js
│   ├── ViewTransition.js
│   ├── WeatherCard.js
│   ├── dashboard/
│   ├── hive/
│   ├── interventions/
│   ├── map/
│   ├── navigation/
│   └── ui/
├── context/
│   ├── HiveDataContext.js        # Store global des données de ruches
│   └── MqttContext.js            # Provider du flux SSE temps réel (StreamProvider)
├── src/
│   ├── api.js                    # Client HTTP centralisé (JWT, auto-logout)
│   ├── theme.js                  # Design tokens (couleurs, typo, espacements)
│   ├── transitions.js / .css     # Helpers d'animations de transition
│   ├── hooks/
│   ├── services/
│   └── utils/
│       └── scaling.js            # Fonction s() de mise à l'échelle responsive
└── assets/
    ├── splash-icon.png
    └── model.onnx                # ← Votre modèle YOLO11 à placer ici
```

---

## Point d'entrée & Flux de démarrage

`App.js` exécute une **séquence de démarrage en 3 étapes** avant d'afficher le navigateur principal.

### Étape 1 — Vérification du token JWT
Au montage, l'application lit le JWT stocké dans `expo-secure-store`. S'il est présent, `isAuthenticated` passe directement à `true` et les étapes 2 et 3 sont ignorées. Un `ActivityIndicator` s'affiche pendant ce contrôle asynchrone.

Un callback global `setOnUnauthorized()` est enregistré : toute réponse API `401` remettra automatiquement `isAuthenticated` à `false` et renverra l'utilisateur vers l'écran de connexion.

### Étape 2 — Sélecteur de serveur
Si aucune session valide n'existe, l'utilisateur voit un **écran de sélection réseau** avec deux options préconfigurées sous forme de cartes :
- **Réseau Campus** — IP privée LAN (sur site au rucher ou au campus ESIEA)
- **IP Publique** — IP publique de la VM pour l'accès distant

L'IP sélectionnée est stockée globalement via `setServerIP()` depuis `src/api.js`. Tous les appels API suivants utilisent cette URL de base dynamiquement — **aucun rebuild n'est nécessaire** pour changer de réseau.

### Étape 3 — Connexion
`LoginScreen` gère l'authentification email + mot de passe via `POST /api/auth/login`. En cas de succès, le JWT est sauvegardé dans `expo-secure-store` et `isAuthenticated` passe à `true`.

### Navigateur principal
Une fois authentifié, l'arbre complet de l'application est monté :

```
SafeAreaProvider
  └── ErrorBoundary           ← capture les crashs JS → écran de crash stylisé
        └── StreamProvider    ← gère la connexion SSE /api/stream/batches
              ├── ConnectionStatusBanner
              └── HiveDataProvider
                    └── NavigationContainer
                          └── Stack.Navigator  (9 écrans, sans animation par défaut)
```

`DetectionScreen` et `FrameAnalysisScreen` utilisent l'animation `slide_from_bottom` pour se comporter comme des modals.

---

## Écrans

### LoginScreen
`screens/LoginScreen.js`

Gère l'authentification avec une interface BeeSafe sur-mesure.

- Champs email + mot de passe avec validation inline
- Token JWT sauvegardé via `expo-secure-store` en cas de succès
- Bouton « Retour au sélecteur » pour changer de réseau
- Mise en page adaptive au clavier logiciel

---

### RucherListScreen
`screens/RucherListScreen.js`

**Écran d'accueil** après connexion. Liste tous les ruchers.

- Pull-to-refresh via `GET /api/ruchers`
- Chaque carte affiche : nom, adresse, nombre de ruches, dernière mise à jour
- Glisser pour supprimer avec confirmation avant `DELETE /api/ruchers/:id`
- Bouton flottant (FAB) pour créer un rucher via `RucherFormScreen`
- Bouton en-tête pour accéder à `ApiculteurListScreen`
- Appui sur une carte → `RucherDetailScreen`

---

### RucherFormScreen
`screens/RucherFormScreen.js`

Créer ou modifier un rucher.

- Champs texte : nom, notes, adresse
- **Auto-complétion GPS** : appuyer sur le bouton GPS appelle `expo-location` et géocode les coordonnées en adresse
- Sélecteur de date (`@react-native-community/datetimepicker`) pour la date de création
- Sélecteur de type de rucher (amateur, professionnel…)
- Aperçu carte inline de l'épingle GPS via `expo-maps`
- Supporte les modes **création** (`POST /api/ruchers`) et **édition** (`PUT /api/ruchers/:id`)

---

### RucherDetailScreen
`screens/RucherDetailScreen.js`

Vue détaillée d'un seul rucher.

- Liste toutes les ruches avec résumé capteur par ruche (température, humidité, poids)
- Badge prédiction ML par ruche (Normal / Reine manquante / Essaimage…)
- Indicateurs de niveau d'alerte : `normal` → `watch` → `warning` → `critical` (calculés côté serveur)
- **Widget météo** en haut : récupère les prévisions depuis `GET /api/weather/forecast` avec le GPS du rucher
- **Carte interactive** (`ApiaryMap.native.js`) affiche les marqueurs de toutes les ruches
- FAB pour créer une ruche via `RucheFormModal`

---

### RuchesOverview
`screens/RuchesOverview.js`

Tableau de bord live d'une ruche individuelle.

- **Mises à jour en temps réel via SSE** : les métriques se rafraîchissent en moins d'une seconde après l'arrivée d'un batch ESP32, sans action de l'utilisateur
- Tuiles de métriques capteurs : température (°C), humidité (%), poids (kg) avec flèches de tendance
- **Graphiques Sparkline** par métrique sur les 100 dernières mesures
- Santé radio LoRa : RSSI (dBm) et SNR avec seuils colorés
- Panneau de prédiction ML avec l'état actuel de la colonie et horodatage
- `ProductionCard` : estimation de la production de miel par delta de poids
- `QueenCard` : présence / absence / non vérifiée, avec lancement rapide vers `DetectionScreen`
- Navigation vers `FrameAnalysisScreen` pour l'analyse photo de cadres
- Navigation vers `InterventionScreen` pour consulter ou saisir des inspections

---

### VueGlobale
`screens/VueGlobale.js`

Dashboard d'analyse historique d'une ruche.

- Sélecteur de plage temporelle : 1 jour, 1 semaine, 1 mois, tout
- Graphiques en courbe par métrique via `react-native-svg`
- **Agrégation par tranches de temps côté backend** : `day` → points bruts, `week` → moy. 15 min, `month` → moy. 1h, `all` → moy. 6h
- Bascule entre canaux : température, humidité, poids, prédiction
- Timeline d'interventions intégrée dans la même vue scrollable
- Trois onglets : **Données** / **Interventions** / **Analyse**

---

### InterventionScreen
`screens/InterventionScreen.js`

Consultation et saisie des inspections de ruche.

- Liste chronologique de toutes les interventions avec badges de type et notes
- `InterventionFormModal` pour enregistrer une nouvelle inspection :
  - Menu déroulant de type d'inspection (visite de contrôle, traitement, récolte…)
  - Champ de notes libre
  - **Saisie vocale** : appui sur le micro → `expo-speech-recognition` transcrit la parole directement dans le champ de notes, mains libres
  - Sélecteur de date/heure
  - Ajout de photo via `expo-image-picker`
- Glisser pour supprimer avec confirmation
- Données sauvegardées via `POST /api/interventions`

---

### ApiculteurListScreen
`screens/ApiculteurListScreen.js`

Écran d'administration pour la gestion des apiculteurs.

- Liste tous les apiculteurs enregistrés (nom, email, nombre de ruchers)
- Créer un nouvel apiculteur avec formulaire nom + email
- Modifier et supprimer des profils existants
- Assigner des apiculteurs à des ruchers spécifiques

---

### DetectionScreen
`screens/DetectionScreen.js` — **39 Ko · Pièce maîtresse technique**

Détection **embarquée de reine** via un modèle YOLO11 ONNX exécuté par `onnxruntime-react-native`. Le pipeline d'inférence complet tourne sur l'appareil — aucune image ne quitte le téléphone.

**Trois modes de détection** (contrôle segmenté glassmorphique en haut de l'écran) :

#### Mode 1 — Reine & Bourdons
- Flux caméra live capturant des frames toutes les 50 ms
- Pipeline : JPEG → base64 → tenseur Float32 NCHW
- Inférence ONNX sur CPU (8 threads, exécution séquentielle)
- Post-traitement sur mesure :
  - Seuils de confiance par classe (reine : 0.25, bourdon : 0.40)
  - Suppression non-maximale (NMS) gloutonne (seuil IoU : 0.45)
  - Filtre sur le cadre entier : supprime les boîtes couvrant >90% de la largeur/hauteur
  - **Contrainte Top-1 reine** : une seule boîte reine (la plus confiante) conservée par frame
- **Vote temporel k-sur-N** (K=4 sur N=7 frames) : la reine est « confirmée » seulement après détection stable sur plusieurs frames — élimine les faux positifs ponctuels
- Boîtes englobantes superposées sur la prévisualisation caméra avec étiquettes colorées (vert = bourdon, rose = reine) et pourcentage de confiance
- Compteur FPS live avec indicateur REC clignotant
- Carte récapitulative en bas : comptages par classe et statut reine confirmée

#### Mode 2 — Localisation (Grille de localisation de la reine)
- Superpose une **grille 3×3** (colonnes A/B/C, rangées 1/2/3) sur le flux caméra
- Quand la reine est confirmée temporellement, la grille surligne le secteur actif et affiche la position en langage naturel (ex. : « La reine est en zone centrale, milieu — secteur B2 »)
- Pratique pendant une inspection de cadre pour noter la position de la reine

#### Mode 3 — Analyse Cadre
- Affiche des guides d'angle pour aligner le téléphone face à un cadre
- Ne comptabilise que les détections à l'intérieur de la zone encadrée
- Panneau de statistiques temps réel :
  - Nombre de bourdons (abeilles visibles sur le cadre)
  - Densité estimée : Faible / Moyenne / Forte
  - Taux d'occupation du cadre en % avec barre de progression
  - Estimation de composition : Couvain / Miel / Cellules vides

**Détails techniques clés :**
- Entrée modèle : `[1, 3, 1280, 1280]` float32 NCHW
- Gère automatiquement les sorties `[4+C, N]` et `[N, 4+C]`
- Fichier modèle à placer dans `assets/model.onnx`
- Noms de classes modifiables en haut du fichier — facilement mis à jour après réentraînement

---

### FrameAnalysisScreen
`screens/FrameAnalysisScreen.js` — **56 Ko · Écran le plus volumineux**

Analyse photo avancée de cadres, complémentaire à la détection live.

- Uploader une photo depuis la galerie ou capturer avec la caméra
- Envoie l'image au backend pour analyse côté serveur
- Affiche l'image résultat annotée avec les boîtes de détection
- Statistiques par cadre : confiance reine, taux de couvain, densité
- Historique des analyses passées par ruche, stocké dans MongoDB
- Galerie scrollable des résultats antérieurs
- Mise en page à onglets : **Analyse** / **Historique** / **Statistiques**

---

## Composants

| Composant | Description |
|---|---|
| `ActionCard.js` | Carte cliquable avec icône, titre et sous-titre — utilisée pour les actions de navigation |
| `ApiaryMap.js` | Carte de repli pour le web |
| `ApiaryMap.native.js` | Carte native `expo-maps` avec marqueurs GPS des ruches. Résolution automatique par Metro selon la plateforme. |
| `ConnectionStatusBanner.js` | Bannière globale en haut de l'écran lisant l'état SSE depuis `StreamContext` (connecté · reconnexion · hors ligne) |
| `DataRow.js` | Ligne étiquette–valeur pour les tableaux de données |
| `InspectionGrid.js` | Grille de cases à cocher (couvain, reine vue, signes de maladie…) utilisée dans les interventions |
| `InterventionFormModal.js` | Modal complet d'enregistrement d'inspection — saisie vocale, photo, sélecteur de date, type |
| `InterventionsView.js` | Timeline scrollable de toutes les interventions d'une ruche |
| `MetricTile.js` | Tuile KPI : icône, valeur, unité et flèche de tendance optionnelle (▲▼) |
| `MiniBarChart.js` | Graphique en barres SVG compact pour la visualisation de l'historique du poids |
| `ProductionCard.js` | Estimation de la production de miel par delta de poids sur une fenêtre temporelle configurable |
| `QueenCard.js` | Carte d'état de la reine : présente / absente / non vérifiée avec date de dernière détection et raccourci vers DetectionScreen |
| `RucheFormModal.js` | Modal de création/édition de ruche avec assignation nodeId, type de ruche et statut reine |
| `SectionCard.js` | Conteneur de section stylisé avec titre, séparateur et bordure thématée |
| `SensorCard.js` | Carte métrique capteur combinée (température + humidité + poids dans une seule carte) |
| `SideNav.js` | Tiroir de navigation latérale déplaçable |
| `Sparkline.js` | Graphique sparkline SVG avec mise en évidence min/max et échelle responsive |
| `StatusPill.js` | Badge pill coloré : Normal (vert) / Watch (jaune) / Warning (orange) / Critical (rouge) |
| `ViewTransition.js` | Wrapper `Animated.View` pour des transitions fluides de montage/démontage des composants |
| `WeatherCard.js` | Widget météo proxifié via `GET /api/weather/forecast` — affiche température, pluie, vent pour les coordonnées GPS du rucher |

---

## Contextes (Providers)

### HiveDataContext (`context/HiveDataContext.js`)
Store global de la liste des ruches. Les écrans s'y abonnent pour éviter les appels API dupliqués et partager les données entre composants frères.

---

### StreamProvider / MqttContext (`context/MqttContext.js`)

C'est le **moteur temps réel** de l'application — l'une de ses pièces les plus sophistiquées techniquement.

#### Architecture
Utilise `expo/fetch` (SDK 52+ Hermes ReadableStream) pour maintenir une **connexion SSE persistante unique** vers `GET /api/stream/batches`. Contrairement aux WebSockets, SSE ne nécessite aucune bibliothèque externe et fonctionne à travers la plupart des proxies et pare-feux.

#### Flux de données
```
ESP32 → LoRa → MQTT Backend → MongoDB → batchEmitter → SSE /api/stream/batches → StreamProvider → setHiveData → Écrans
```

#### Comportements clés
- **Buffer + intervalle de flush** : les batches SSE entrants sont poussés dans un `batchQueue` ref et flushés dans l'état React toutes les 750 ms via `setInterval`. Évite les re-rendus React excessifs lors des rafales de données.
- **Amorçage DB au démarrage** : au lancement, le provider récupère les 50 derniers batches par ruche depuis `GET /api/batches?nodeId=&limit=50` et les rejoue dans l'état, permettant d'afficher un historique réel immédiatement même avant l'arrivée de données MQTT live.
- **Reconnexion avec backoff exponentiel** : si la connexion SSE tombe, elle retente avec des délais 2 s → 4 s → 8 s → … → 30 s max, jusqu'à 10 tentatives. Après 10 échecs le statut passe à `failed`.
- **Cycle de vie AppState** : le flux SSE est mis en pause quand l'application passe en arrière-plan et repris au retour au premier plan — évite la consommation de batterie inutile.
- **Auto-logout sur 401** : si le flux retourne un 401, le token est effacé et la reconnexion est interrompue.
- **Mapping des prédictions** : les prédictions numériques du payload MQTT (0–4) sont décodées en chaînes lisibles : `Active`, `Missing Queen`, `Queen Hatching`, `Pre Swarm`, `Swarm`.

#### Valeurs exposées via `useHiveStream()`
```js
const { hiveData, status, retryConnection } = useHiveStream();
// hiveData: { [nodeId]: { temperature, humidity, weight, prediction, rssi, snr, lastUpdated } }
// status: 'initializing' | 'connecting' | 'connected' | 'reconnecting' | 'failed'
// retryConnection: () => void
```

---

## Couche src/

### `src/api.js`
Client HTTP centralisé pour tous les appels backend.

- `setServerIP(ip)` — met à jour le `BASE_URL` dynamique à l'exécution (appelé depuis l'écran de démarrage)
- `apiFetch(path, options)` — encapsule `fetch` avec le header `Authorization: Bearer <token>` automatique et intercepte les `401`
- `getToken()` / `clearToken()` — lecture/écriture du JWT depuis `expo-secure-store`
- `setOnUnauthorized(cb)` — enregistre le callback global d'auto-logout
- `IP_OPTIONS` — deux IP codées en dur (campus privé + VM publique) pour le sélecteur de réseau au démarrage

### `src/theme.js`
Système de design tokens utilisé sur tous les écrans et composants :
- `Colors.primary` → `#00FF88` (vert signature BeeSafe)
- `Colors.error` → rouge pour les alertes et boutons d'arrêt
- Hiérarchie complète surface / fond / texte
- `FontFamily.bold` / `FontFamily.body` avec DM Sans
- Constantes `Spacing` (sm, md, lg, xl) et `Radius` (sm, md, lg, full)

### `src/utils/scaling.js`
`s(size)` — met à l'échelle les valeurs pixel par rapport à une base de design à 390 px. Garantit une mise en page cohérente de l'iPhone SE à l'iPad sans breakpoints manuels.

### `src/transitions.js` + `transitions.css`
Helpers d'animation pour le montage/démontage des écrans et composants via l'API `Animated` de React Native. Le fichier `.css` s'applique sur le web (via `expo start --web`).

---

## Fonctionnalités clés & originalités

### 1 · Inférence ONNX embarquée
Le modèle de détection de reine YOLO11 tourne **entièrement sur le téléphone** via `onnxruntime-react-native`. Aucune image n'est jamais envoyée à un serveur. Le pipeline complet (capture JPEG → tenseur float32 → inférence → NMS → superposition) s'exécute en ~50 ms sur un appareil Android milieu de gamme. Le modèle accepte une entrée `[1, 3, 1280, 1280]` NCHW et gère automatiquement les deux orientations de sortie.

### 2 · Flux SSE temps réel avec backoff
Plutôt que des WebSockets ou du polling, l'application utilise une connexion HTTP SSE persistante alimentée par `expo/fetch` et son vrai `ReadableStream` sur Hermes. Le backend pousse les événements `new_batch` dès que les données MQTT atterrissent dans MongoDB, donnant des **mises à jour UI en moins d'une seconde** sur le téléphone après la transmission ESP32 via LoRa.

### 3 · Vote temporel k-sur-N pour la confirmation de reine
Pour éliminer les faux positifs ponctuels lors de la détection, l'application maintient un tableau glissant des 7 derniers résultats d'inférence. La reine n'est marquée « confirmée » que si elle a été détectée dans au moins 4 de ces 7 frames. Cela évite le clignotement et donne des indicateurs de présence de reine stables et fiables.

### 4 · Saisie vocale pour les inspections
Les apiculteurs inspectant une ruche sur le terrain peuvent appuyer sur un bouton micro dans le `InterventionFormModal` et dicter leurs notes mains libres via `expo-speech-recognition`. La transcription s'effectue en temps réel et s'insère directement dans le champ de notes — aucune frappe nécessaire avec des gants sales.

### 5 · Écran de sélection de réseau au démarrage
L'application se lance avec un sélecteur de serveur permettant de choisir entre le LAN du campus et l'IP publique de la VM — **aucun rebuild requis**. L'URL de base est définie globalement à l'exécution, ce qui facilite le changement de cible de déploiement.

### 6 · Composants de carte dédiés par plateforme
`ApiaryMap.js` (web) et `ApiaryMap.native.js` (iOS/Android) sont résolus automatiquement par Metro via la convention de fichiers spécifiques à la plateforme de React Native. Les utilisateurs natifs bénéficient d'une intégration `expo-maps` interactive complète ; le web affiche un placeholder soigné.

### 7 · Error Boundary racine
Un `ErrorBoundary` de classe `React.Component` enveloppe tout l'arbre de l'application. Toute exception JS non gérée affiche un écran de crash stylisé (fond sombre, titre doré, stack trace monospace) au lieu d'un écran blanc vide — essentiel pour le débogage terrain sans débogueur attaché.

### 8 · Niveaux d'alerte intelligents (côté serveur)
Le backend calcule une alerte à 4 niveaux (`normal / watch / warning / critical`) pour chaque ruche à partir des seuils capteurs en temps réel : température hors de la plage 30–36°C, extrêmes d'humidité, chute de température >2°C en <60 min, chute de poids >2 kg en <10 min (vol ou essaimage possible). Ces raisons d'alerte sont surfacées dans l'UI de l'application.

---

## Installation & Lancement

### Prérequis
- Node.js ≥ 18
- Expo CLI : `npm install -g expo-cli`
- Application Expo Go sur votre téléphone **ou** un simulateur Android/iOS

### Étapes

```bash
# 1. Cloner le dépôt
git clone https://github.com/AmineBarh/beesafe.git
cd beesafe/BeeHiveApp

# 2. Installer les dépendances
npm install

# 3. Copier la configuration d'environnement
cp .env.example .env
# Éditer .env et renseigner vos IPs de serveur

# 4. Placer votre modèle ONNX (requis pour DetectionScreen)
cp /chemin/vers/votre/model.onnx assets/model.onnx

# 5. Démarrer le serveur Expo
npm start
# → Scanner le QR avec Expo Go, ou appuyer sur 'a' pour Android / 'i' pour simulateur iOS
```

---

## Variables d'environnement

Voir `.env.example` :

```env
EXPO_PUBLIC_API_IP_PRIVATE=192.168.x.x:3000   # IP campus / réseau local
EXPO_PUBLIC_API_IP_PUBLIC=votre.vm.ip:3000     # IP publique de la VM (ex. 51.x.x.x:3000)
```

Ces variables sont injectées au moment du build via `app.config.js` grâce au champ `extra` d'Expo et lues dans `src/api.js` via `Constants.expoConfig.extra`.

---

## Build & Déploiement (EAS)

L'application utilise **Expo Application Services (EAS)** pour les builds cloud.

```bash
# Installer EAS CLI
npm install -g eas-cli

# Build de développement (avec dev client — supporte expo-camera, ONNX, etc.)
eas build --profile development --platform android

# APK de prévisualisation (APK partageable pour les tests)
eas build --profile preview --platform android

# Build de production (.aab pour le Play Store)
eas build --profile production --platform android
```

Les profils de build sont définis dans `eas.json`. Le fichier `.easignore` exclut les fichiers de travail, artefacts de développement et journaux de crash du contexte d'upload EAS pour minimiser la taille du build.
