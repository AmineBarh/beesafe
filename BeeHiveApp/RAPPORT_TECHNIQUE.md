# Rapport Technique — Frontend BeeHiveApp

**Projet** : BeeSafe — Système de surveillance connectée de ruches  
**Module** : Application Mobile React Native  
**Auteur** : Mohamed Amine Barhoumi  
**Établissement** : ESIEA Paris  
**Date** : Juillet 2026  

---

## Table des matières

1. [Introduction](#1-introduction)
2. [Contexte et objectifs](#2-contexte-et-objectifs)
3. [Architecture générale de l'application](#3-architecture-générale-de-lapplication)
4. [Choix technologiques](#4-choix-technologiques)
5. [Structure du projet et organisation du code](#5-structure-du-projet-et-organisation-du-code)
6. [Flux de démarrage (Boot Flow)](#6-flux-de-démarrage-boot-flow)
7. [Gestion de l'authentification](#7-gestion-de-lauthentification)
8. [Moteur temps réel — StreamProvider et SSE](#8-moteur-temps-réel--streamprovider-et-sse)
9. [Module de détection embarquée — ONNX sur appareil](#9-module-de-détection-embarquée--onnx-sur-appareil)
10. [Analyse des écrans principaux](#10-analyse-des-écrans-principaux)
11. [Bibliothèque de composants](#11-bibliothèque-de-composants)
12. [Système de design et tokens](#12-système-de-design-et-tokens)
13. [Client HTTP et gestion de la sécurité](#13-client-http-et-gestion-de-la-sécurité)
14. [Build et déploiement avec EAS](#14-build-et-déploiement-avec-eas)
15. [Problèmes rencontrés et solutions](#15-problèmes-rencontrés-et-solutions)
16. [Perspectives d'évolution](#16-perspectives-dévolution)
17. [Conclusion](#17-conclusion)

---

## 1. Introduction

Ce rapport présente la conception et l'implémentation de **BeeHiveApp**, l'application mobile React Native du projet BeeSafe. Cette application constitue l'interface principale entre l'apiculteur et l'infrastructure IoT de surveillance de ruches.

L'enjeu technique central était de concevoir une application capable de combiner trois flux de données de nature très différente : des **données capteurs en temps réel** via SSE, des **données historiques** agronomiques depuis une API REST, et des **résultats d'inférence IA locale** provenant d'un modèle ONNX embarqué — le tout dans une interface fluide et utilisable par des apiculteurs sur le terrain, souvent avec les mains chargées.

---

## 2. Contexte et objectifs

### 2.1 Contexte d'utilisation

BeeHiveApp est destinée à un usage terrain dans un environnement contraignant : l'apiculteur inspecte ses ruches en extérieur, parfois éloigné du réseau WiFi de son domicile, souvent avec des gants d'apiculture. L'application doit donc :

- Fonctionner à la fois sur réseau local (campus, rucher équipé) et via IP publique (accès distant)
- Permettre la saisie de données **sans frappe** (saisie vocale)
- Proposer une **détection de reine en temps réel** directement depuis la caméra du téléphone, sans envoyer d'images sur le réseau
- Afficher les données capteurs avec une latence imperceptible
- **Mémoriser le serveur et la session** entre les redémarrages — l'apiculteur ne doit pas re-saisir l'IP ni se reconnecter à chaque ouverture

### 2.2 Objectifs techniques

- **Temps réel** : afficher les nouvelles mesures capteurs en moins d'une seconde après la transmission ESP32
- **Embarqué** : exécuter l'inférence YOLO11 entièrement sur l'appareil, sans dépendance réseau
- **Robustesse** : gérer les déconnexions réseau, les crashs d'application et les transitions arrière-plan/premier plan
- **Ergonomie terrain** : saisie vocale, grandes zones tactiles, navigation intuitive
- **Multi-plateforme** : fonctionner sur Android, iOS et Web depuis une base de code unique
- **Persistance de session** : token JWT et IP serveur sauvegardés de manière sécurisée entre les sessions

---

## 3. Architecture générale de l'application

L'application est structurée en cinq couches fonctionnelles :

```
┌─────────────────────────────────────────────────────────┐
│              COUCHE PRÉSENTATION                         │
│   Screens (10) + Components (22+) + Thème               │
└────────────────────────────┬─────────────────────────────┘
                         │
┌────────────────────────▼────────────────────────────────┐
│              COUCHE ÉTAT (State)                         │
│   StreamProvider (SSE) + HiveDataContext                 │
└────────────────────────┬────────────────────────────────┘
                         │
┌────────────────────────▼────────────────────────────────┐
│              COUCHE SERVICE                              │
│   src/api.js (HTTP + Persistance) + ONNX + Speech        │
└────────────────────────┬────────────────────────────────┘
                         │
┌────────────────────────▼────────────────────────────────┐
│              COUCHE NATIVE (Expo SDK)                    │
│   expo-camera, expo-location, expo-maps,                 │
│   expo-speech-recognition, expo-secure-store             │
└────────────────────────┬────────────────────────────────┘
                         │
┌────────────────────────▼────────────────────────────────┐
│              COUCHE SYSTÈME                              │
│   Android / iOS / Web · Hermes JS Engine · OnnxRuntime   │
└─────────────────────────────────────────────────────────┘
```

L'arbre de composants React au lancement est le suivant :

```
SafeAreaProvider
  └── ErrorBoundary
        └── StreamProvider        ← SSE + état temps réel global
              ├── ConnectionStatusBanner
              └── HiveDataProvider   ← liste des ruches
                    └── NavigationContainer
                          └── Stack.Navigator (9 écrans)
```

---

## 4. Choix technologiques

### 4.1 React Native avec Expo SDK 54

React Native a été choisi pour sa capacité à partager l'essentiel du code entre Android et iOS depuis une seule base de code JavaScript. Expo SDK 54 apporte un accès simplifié aux modules natifs (caméra, GPS, stockage sécurisé, synthèse vocale, cartes) sans nécessiter d'écrire du code natif Swift ou Kotlin.

L'utilisation d'**Expo Development Client** (plutôt qu'Expo Go) est nécessaire dans ce projet car plusieurs dépendances (`onnxruntime-react-native`, `expo-maps`) nécessitent du code natif compilé non disponible dans Expo Go standard.

### 4.2 React Navigation (Native Stack)

Le navigateur de type `native-stack` de React Navigation a été retenu pour ses **transitions natives** (rendu via les primitives UINavigationController sur iOS et FragmentManager sur Android), contrairement au navigateur JavaScript pur qui simule les transitions en JS. Cela garantit des animations fluides même sur des appareils d'entrée de gamme.

### 4.3 onnxruntime-react-native

Pour exécuter le modèle YOLO11 sur l'appareil, `onnxruntime-react-native` a été retenu car c'est la seule bibliothèque d'inférence ONNX officiellement supportée sur React Native. Elle expose le moteur OnnxRuntime de Microsoft via un bridge natif, permettant d'exploiter les accélérateurs matériels (CPU optimisé NEON sur ARM) sans quitter le contexte JavaScript.

### 4.4 expo/fetch avec ReadableStream (Hermes)

Pour le flux SSE, `expo/fetch` (disponible depuis Expo SDK 52+) a été utilisé à la place du `fetch` standard de React Native. La différence fondamentale est que `expo/fetch` expose un vrai `ReadableStream` sur le moteur Hermes, permettant de lire la réponse HTTP de manière incrémentale (chunk par chunk) sans attendre la fin de la requête — comportement indispensable pour SSE.

### 4.5 react-native-svg pour la visualisation

Plutôt que d'embarquer une librairie de charts complète (Victory, Recharts, etc.), les graphiques sparklines et barres sont construits directement en SVG via `react-native-svg`. Cette approche réduit la taille du bundle, donne un contrôle total sur le rendu, et permet d'implémenter exactement les visualisations nécessaires (sparkline avec min/max mis en évidence, bar chart minimaliste) sans surcharge fonctionnelle.

### 4.6 Stockage persistant multi-plateforme

La persistance de la session (token JWT + IP serveur) utilise deux backends selon la plateforme :

- **iOS / Android** : `expo-secure-store` — données chiffrées dans le Keychain iOS ou le Keystore Android, inaccessibles aux autres applications
- **Web** : `localStorage` — stockage navigateur standard, adapté aux contraintes de la plateforme web où SecureStore n'est pas disponible

La sélection du backend est transparente pour les écrans : toute l'abstraction est centralisée dans `src/api.js`.

---

## 5. Structure du projet et organisation du code

```
BeeHiveApp/
├── App.js                   # Bootstrap : boot flow, auth, persistance, navigation
├── index.js                 # Expo registerRootComponent
├── app.config.js            # Configuration Expo dynamique
├── eas.json                 # Profils de build EAS
├── screens/                 # Écrans (10 fichiers, 6 à 56 Ko chacun)
│   ├── LoginScreen.js       # 8.9 Ko
│   ├── RucherListScreen.js  # ~20 Ko  ← bouton changement de serveur ajouté
│   ├── RucherFormScreen.js  # 15.3 Ko
│   ├── RucherDetailScreen.js# 15.0 Ko
│   ├── RuchesOverview.js    # 24.2 Ko
│   ├── VueGlobale.js        # 34.9 Ko  ← bouton queen_place supprimé
│   ├── InterventionScreen.js# 6.0 Ko
│   ├── ApiculteurListScreen.js # 23.1 Ko
│   ├── DetectionScreen.js   # ~18 Ko  ← simplifié : mode unique queen_drone
│   └── FrameAnalysisScreen.js # 56.6 Ko
├── components/             # Bibliothèque de 22+ composants réutilisables
├── context/
│   ├── HiveDataContext.js   # Store global des ruches
│   └── MqttContext.js       # StreamProvider SSE
├── src/
│   ├── api.js               # Client HTTP centralisé + persistance JWT + IP
│   ├── theme.js             # Design tokens
│   ├── transitions.js       # Helpers d'animation
│   └── utils/scaling.js     # Fonction s() de mise à l'échelle
└── assets/
    ├── splash-icon.png
    └── model.onnx           # Modèle YOLO11 exporté en ONNX
```

Les écrans les plus volumineux (`FrameAnalysisScreen.js` à 56.6 Ko, `VueGlobale.js` à 34.9 Ko) sont ceux qui intègrent les logiques les plus complexes : analyse d'image cadre et visualisation historique avec downsampling respectivement. `DetectionScreen.js` a été significativement simplifié suite à la suppression des modes `queen_place` et `frame_analysis`.

---

## 6. Flux de démarrage (Boot Flow)

L'application exécute une **séquence de démarrage en trois étapes** avant d'afficher l'interface principale. Depuis la dernière mise à jour, les étapes 1 et 2 tentent d'abord de **restaurer automatiquement** le serveur et la session depuis le stockage persistant, évitant à l'apiculteur de reconfigurer l'application à chaque ouverture.

```
Démarrage App.js
       │
       ▼
┌──────────────────────────────────────────────────────┐
│  Étape 1 : Restauration de l'IP serveur persistée    │
│  getPersistedServerIP() → SecureStore / localStorage │
│  Si trouvée → setServerIP() + setServerReady(true)   │
└──────────────────────────┬───────────────────────────┘
                           │ IP trouvée ?  
                   ┌───────┴────────┐
                  OUI              NON
                   │                ▼
                   │  ┌─────────────────────────────────────┐
                   │  │  Sélecteur de serveur               │
                   │  │  Campus (LAN) ou IP Publique         │
                   │  └─────────────────┬───────────────────┘
                   │                    │
                   └────────────────────┤
                                        ▼
┌──────────────────────────────────────────────────────┐
│  Étape 2 : Restauration du token JWT persisté        │
│  getToken() → SecureStore / localStorage             │
└──────────────────────────┬───────────────────────────┘
                           │ Token trouvé ?  
                   ┌───────┴────────┐
                  OUI              NON
                   │                ▼
                   │  ┌─────────────────────────────────────┐
                   │  │  LoginScreen                        │
                   │  │  POST /api/auth/login + save JWT    │
                   │  └─────────────────┬───────────────────┘
                   │                    │
                   └────────────────────┤
                                        ▼
┌──────────────────────────────────────────────────────┐
│  Navigateur principal                                │
│  StreamProvider + HiveDataProvider                   │
│  Stack.Navigator (9 écrans)                          │
└──────────────────────────────────────────────────────┘
```

**Particularité du sélecteur de serveur** : l'URL de base de l'API est configurée globalement à l'exécution via `setServerIP()` dans `src/api.js`. Tous les appels HTTP ultérieurs utilisent dynamiquement cette URL, et l'IP est désormais persistée entre les sessions. Ce mécanisme élimine le besoin de reconstruire l'application pour changer de réseau cible.

**Changement de serveur en cours d'utilisation** : depuis `RucherListScreen`, un bouton dédié (icône `swap-horizontal`) permet à l'utilisateur de se déconnecter et de changer de réseau à tout moment. L'action appelle `resetServer()` qui efface le token et l'IP persistés, puis redirige vers le sélecteur de serveur.

---

## 7. Gestion de l'authentification

### 7.1 Stockage sécurisé du token — Persistance multi-plateforme

Le token JWT est désormais persisté **entre les redémarrages de l'application** via deux mécanismes selon la plateforme :

| Plateforme | Backend de stockage | Niveau de sécurité |
|---|---|---|
| iOS | Keychain (expo-secure-store) | Chiffrement AES-256, isolement par app |
| Android | Keystore (expo-secure-store) | Chiffrement matériel ou logiciel |
| Web | localStorage | Stockage navigateur, persistant entre onglets |

Sur iOS et Android, les zones de stockage chiffrées sont inaccessibles aux autres applications et persistent entre les redémarrages. Sur Web, `localStorage` a été ajouté comme backend de fallback, car `expo-secure-store` n'est pas disponible sur cette plateforme.

### 7.2 Persistance de l'IP serveur

En parallèle du token, l'adresse IP du serveur sélectionné est également persistée dans le même backend de stockage (`SecureStore` ou `localStorage`). Au démarrage, `getPersistedServerIP()` est appelé avant la vérification du token : si une IP est trouvée, le serveur est configuré automatiquement et l'étape de sélection de serveur est sautée.

```js
// Séquence dans App.js au montage
const savedIp = await getPersistedServerIP();
if (savedIp) {
  setServerIP(savedIp);     // configure le BASE_URL dans api.js
  setSelectedIp(savedIp);   // met à jour l'affichage
  setServerReady(true);     // saute l'étape de sélection serveur
}
```

### 7.3 Réinitialisation de session — resetServer()

Une nouvelle fonction `resetServer()` est exposée par `src/api.js`. Elle efface simultanément le token JWT et l'IP serveur du stockage persistant, puis déclenche le callback `onResetServerCallback` enregistré par `App.js`, ce qui redirige l'utilisateur vers le sélecteur de serveur :

```js
export const resetServer = async () => {
    await setToken(null);      // efface JWT du stockage
    setServerIP(null);         // efface IP du stockage
    if (onResetServerCallback) {
        onResetServerCallback(); // → App.js : setServerReady(false)
    }
};
```

Cette fonction est appelée depuis `RucherListScreen` via le bouton de changement de serveur (icône `swap-horizontal` dans la barre de titre), et également automatiquement lors d'une erreur de connexion si l'utilisateur choisit de changer de réseau.

### 7.4 Auto-logout global

Un mécanisme d'auto-logout est implémenté via un callback global enregistré dans `src/api.js` :

1. `App.js` enregistre `setOnUnauthorized(() => setIsAuthenticated(false))` au montage
2. `apiFetch()` intercepte toutes les réponses HTTP `401`
3. Lors d'un 401, le callback global est appelé, `isAuthenticated` passe à `false`
4. React re-rend l'arbre et affiche le sélecteur de serveur, puis le login

Ce mécanisme garantit qu'un token expiré ou révoqué déconnecte l'utilisateur peu importe l'écran où il se trouve, sans avoir à gérer le cas d'erreur 401 dans chaque composant individuellement.

### 7.5 ErrorBoundary comme filet de sécurité

Un composant `ErrorBoundary` de classe enveloppe l'intégralité de l'arbre applicatif. Il intercepte toute exception JavaScript non gérée et affiche un écran de crash stylisé (fond sombre, titre doré, stack trace monospace) à la place de l'écran blanc natif. Cela est particulièrement critique pour un usage terrain où l'apiculteur ne peut pas brancher un débogueur.

---

## 8. Moteur temps réel — StreamProvider et SSE

### 8.1 Architecture du StreamProvider

Le `StreamProvider` (défini dans `context/MqttContext.js`) est le composant le plus techniquement complexe de l'application. Il maintient une **connexion SSE persistante** vers `/api/stream/batches` et redistribue les données reçues à l'ensemble de l'arbre React via le contexte.

### 8.2 Lecture incrémentale avec expo/fetch

La lecture du flux SSE repose sur l'API `ReadableStream` disponible dans `expo/fetch` sur le moteur Hermes :

```
const response = await expofetch(url, { headers: { Authorization: ... } });
const reader = response.body.getReader();
const decoder = new TextDecoder();

while (true) {
  const { done, value } = await reader.read();
  if (done) break;
  const chunk = decoder.decode(value);
  // Parser les événements SSE du chunk
  // Extraire les lignes 'data: {...}'
  // Pousser dans batchQueue
}
```

Cette boucle bloque jusqu'à l'arrivée du prochain chunk, sans jamais consommer le CPU entre deux événements.

### 8.3 Buffer et flush différé

Pour éviter de déclencher un re-render React à chaque batch reçu, un mécanisme de **buffer + flush différé** est utilisé :

- Les batches entrants sont poussés dans une `batchQueue` (ref React, non-réactive)
- Un `setInterval` tourne toutes les 750 ms et vide la queue en une seule mise à jour d'état `setHiveData()`
- Quel que soit le nombre de batches reçus pendant 750 ms, **un seul re-render** est déclenché

### 8.4 Amorçage depuis la base de données

Au premier montage du `StreamProvider`, avant même l'établissement de la connexion SSE, l'application charge les **50 derniers batches** par nœud depuis `GET /api/batches?nodeId=&limit=50`. Ces données historiques sont injectées dans l'état avant le premier re-render, garantissant que l'interface affiche immédiatement des données réelles plutôt qu'un état vide.

### 8.5 Reconnexion avec backoff exponentiel

| Tentative | Délai avant reconnexion |
|---|---|
| 1 | 2 secondes |
| 2 | 4 secondes |
| 3 | 8 secondes |
| 4 | 16 secondes |
| 5+ | 30 secondes (plafond) |
| > 10 | Échec définitif, statut `failed` |

### 8.6 Gestion du cycle de vie AppState

Sur mobile, les connexions réseau sont suspendues par l'OS quand l'application passe en arrière-plan. Le `StreamProvider` écoute l'événement `AppState` de React Native :

- `active` → connexion SSE ouverte ou rétablie
- `background` / `inactive` → connexion SSE fermée volontairement + nettoyage des listeners

Ce comportement évite la consommation inutile de batterie et de bande passante en arrière-plan.

### 8.7 Interface exposée

```js
const { hiveData, status, retryConnection } = useHiveStream();

// hiveData: { [nodeId]: { temperature, humidity, weight, prediction, rssi, snr, lastUpdated } }
// status: 'initializing' | 'connecting' | 'connected' | 'reconnecting' | 'failed'
// retryConnection: () => void  ← bouton "Réessayer" dans la bannière
```

---

## 9. Module de détection embarquée — ONNX sur appareil

### 9.1 Motivations du traitement on-device

La détection de reine abeille aurait pu être implémentée côté serveur (envoi de l'image via API). Cette approche a été écartée pour plusieurs raisons :

- **Confidentialité** : les images de cadres pourraient contenir des informations sensibles sur le matériel apicole
- **Latence** : l'envoi d'une image JPEG sur réseau mobile introduirait une latence incompatible avec la détection en temps réel (objectif <100 ms par frame)
- **Disponibilité hors-ligne** : l'apiculteur peut se trouver sans connexion suffisante pour envoyer des images
- **Coût serveur** : l'inférence YOLO11 sur CPU serveur pour plusieurs utilisateurs simultanés serait coûteuse

### 9.2 Pipeline d'inférence

Le pipeline complet d'une frame de détection est le suivant :

```
1. expo-camera capture une frame (JPEG, résolution native)
        ↓ (~5 ms)
2. Conversion JPEG → base64 (sur le thread JS)
        ↓ (~3 ms)
3. Décodage base64 → tableau de pixels RGB
        ↓ (~5 ms)
4. Normalisation [0,255] → [0.0, 1.0] + mise en forme NCHW [1, 3, 1280, 1280]
        ↓ (~8 ms)
5. Inférence OnnxRuntime (CPU, 8 threads, sequential execution)
        ↓ (~25–40 ms sur appareil milieu de gamme)
6. Post-traitement : décodage sorties, NMS, filtres de qualité
        ↓ (~3 ms)
7. Mise à jour du vote temporel k-sur-N
        ↓ (<1 ms)
8. Rendu des bounding boxes sur l'overlay caméra
        ↓ (prochain frame React Native)

Total : ~50–60 ms par frame → ~17 FPS
```

### 9.3 Post-traitement des sorties ONNX

Le modèle YOLO11 produit une sortie brute qu'il faut décoder. Deux formats de sortie sont gérés automatiquement :

- Format `[N, 4+C]` (row-major) : N détections, chaque ligne = [x, y, w, h, conf_class0, conf_class1, ...]
- Format `[4+C, N]` (transposé) : idem mais transposé, selon la version du modèle exporté

Le code détecte automatiquement le format en examinant les dimensions de la matrice de sortie.

**Filtres appliqués après décodage :**

| Filtre | Paramètre | Justification |
|---|---|---|
| Seuil de confiance reine | 0.25 | La reine est rare, seuil bas pour ne pas la manquer |
| Seuil de confiance bourdon | 0.40 | Les bourdons sont plus fréquents, seuil plus élevé pour réduire les faux positifs |
| NMS (IoU threshold) | 0.45 | Élimine les boîtes redondantes sur le même objet |
| Filtre de grande boîte | >90% frame | Élimine les détections parasites couvrant tout le cadre |
| Contrainte Top-1 reine | 1 seule boîte | Une seule reine par colonie — garder la plus confiante |

### 9.4 Vote temporel k-sur-N

Pour éviter les faux positifs ponctuels (un reflet ou une tache jaune détectée comme reine sur un seul frame), un **système de vote temporel** est implémenté :

```
historique = [frame1_a_reine, frame2_pas_reine, frame3_a_reine, ...]
                     ←────── fenêtre glissante N=7 frames ──────→

Reine confirmée si : count(True) >= K=4 parmi les 7 derniers frames
```

Avec N=7 et K=4, la reine doit être détectée dans plus de 57% des frames récents pour être confirmée. Ce paramétrage offre un bon équilibre entre réactivité (détection rapide) et stabilité (pas de clignotement).

### 9.5 Mode de détection unique — queen_drone

Suite à une simplification du module, `DetectionScreen` ne propose plus qu'un **unique mode de détection** : `queen_drone`.

Les modes `queen_place` (localisation secteur 3×3) et `frame_analysis` (statistiques de densité/composition) ont été retirés pour les raisons suivantes :
- Le sélecteur de mode (3 onglets glassmorphiques) ajoutait de la complexité d'interface sans valeur immédiate en conditions terrain
- Le mode `frame_analysis` nécessitait une calibration et des heuristiques non validées empiriquement
- Le mode `queen_place` doublonnait partiellement la fonctionnalité de `FrameAnalysisScreen`

**Mode queen_drone** (seul mode actif) : pipeline complet d'inférence ONNX, bounding boxes live sur le flux caméra, compteur FPS, badge de statut « Reine confirmée » via le vote temporel k-sur-N, compteur de bourdons détectés.

Le bouton **« Localisation de la Reine »** (qui naviguait vers `DetectionScreen` en mode `queen_place`) a également été retiré de l'écran `VueGlobale`.

---

## 10. Analyse des écrans principaux

### 10.1 RuchesOverview — Tableau de bord live (24.2 Ko)

C'est l'écran central de l'application. Il repose entièrement sur `useHiveStream()` pour ses données capteurs : aucune requête API n'est effectuée pour les métriques temps réel. Les composants `MetricTile` (température, humidité, poids) se mettent à jour automatiquement lorsque `hiveData[nodeId]` change dans le contexte SSE.

Les graphiques `Sparkline` affichent les 100 dernières mesures de chaque métrique avec mise en évidence du minimum et du maximum. La `QueenCard` indique l'état de la reine et propose un bouton de lancement rapide vers `DetectionScreen`.

### 10.2 VueGlobale — Analyse historique (34.9 Ko)

Cet écran requiert le downsampling adaptatif du backend. Selon la plage sélectionnée par l'utilisateur (1 jour, 1 semaine, 1 mois, tout), une requête `GET /api/mesures/history?nodeId=&field=&range=` est effectuée. Le résultat est rendu sous forme de graphique SVG via `react-native-svg`. Trois onglets organisent la vue : **Données**, **Interventions**, **Analyse**.

La section IA propose désormais un seul bouton d'accès à `DetectionScreen` (mode `queen_drone`). Le bouton « Localisation de la Reine » (mode `queen_place`) a été supprimé.

### 10.3 RucherListScreen — Liste des ruchers (~20 Ko)

En plus de la liste des ruchers et de la carte interactive, cet écran intègre désormais un **bouton de changement de serveur** dans la barre de titre (icône `swap-horizontal`, style rond identique au bouton apiculteur). Ce bouton appelle `handleSwitchServer()` qui affiche une confirmation native (`Alert.alert` sur mobile, `window.confirm` sur Web) avant de déclencher `resetServer()`.

La gestion des erreurs de connexion a également été améliorée : en cas d'échec du chargement des ruchers, l'alerte propose désormais deux actions — « Réessayer » et « Changer de réseau » — au lieu d'un simple message d'erreur sans action possible.

### 10.4 RucherFormScreen — Formulaire GPS (15.3 Ko)

La fonctionnalité remarquable de cet écran est l'**auto-complétion de l'adresse par GPS**. Un appui sur le bouton GPS déclenche `expo-location` pour obtenir les coordonnées, puis les envoie à `GET /api/weather/geocoding` (proxy Open-Meteo) pour les convertir en adresse lisible, qui est injectée automatiquement dans le champ d'adresse. Un aperçu carte inline (`expo-maps`) affiche en temps réel la position de l'épingle.

### 10.5 InterventionScreen — Saisie vocale (6.0 Ko)

Malgré sa taille réduite, cet écran intègre une fonctionnalité clé pour l'ergonomie terrain : la **saisie vocale** via `expo-speech-recognition`. L'apiculteur appuie sur le bouton micro dans `InterventionFormModal`, dicte ses observations, et la transcription s'insère en temps réel dans le champ de notes. Aucune frappe n'est nécessaire, ce qui est critique lors des inspections avec des gants.

### 10.6 DetectionScreen — Détection ONNX on-device (~18 Ko)

Simplifiée depuis la suppression des modes `queen_place` et `frame_analysis`, ce fichier contient désormais uniquement le pipeline d'inférence ONNX en mode `queen_drone` (détaillé en section 9), le vote temporel k-sur-N, le rendu des bounding boxes en SVG superposé au flux caméra, et la gestion du cycle de vie caméra (ouverture/fermeture propre pour libérer les ressources natives). Le mode est désormais fixé en constante (`const mode = 'queen_drone'`) sans interface de sélection.

### 10.7 FrameAnalysisScreen — Analyse par photo (56.6 Ko)

L'écran le plus volumineux. Il permet l'analyse de photos statiques de cadres de ruche. L'image peut être choisie dans la galerie (`expo-image-picker`) ou capturée sur le moment. L'analyse est envoyée au backend (contrairement à `DetectionScreen` qui est 100% on-device). Les résultats annotés sont affichés avec des statistiques et un historique des analyses passées pour la ruche concernée.

---

## 11. Bibliothèque de composants

L'application dispose d'une bibliothèque de **22+ composants réutilisables** organisée en plusieurs catégories :

**Composants de données capteurs**
- `MetricTile` : tuile KPI avec icône, valeur, unité et flèche de tendance
- `SensorCard` : carte combinée (T° + H% + Poids) pour les listes de ruches
- `Sparkline` : graphique linéaire SVG avec min/max mis en évidence
- `MiniBarChart` : histogramme SVG compact pour l'historique du poids

**Composants métier apicole**
- `QueenCard` : statut reine avec date de dernière détection
- `ProductionCard` : estimation de production miel par delta de poids
- `InspectionGrid` : grille de cases (couvain, santé, maladies…)
- `InterventionFormModal` : modal d'inspection avec saisie vocale

**Composants d'interface**
- `StatusPill` : badge Normal/Watch/Warning/Critical avec code couleur
- `ConnectionStatusBanner` : bannière globale d'état SSE
- `ActionCard` : carte d'action cliquable avec icône
- `SectionCard` : conteneur de section stylisé
- `ViewTransition` : wrapper d'animation montée/démontage

**Composants cartographiques**
- `ApiaryMap.js` (web fallback)
- `ApiaryMap.native.js` (expo-maps, résolu automatiquement par Metro)
- `WeatherCard` : widget météo proxifié

La convention de fichiers séparés `.js` / `.native.js` pour `ApiaryMap` est un exemple du **platform-specific file resolution** de Metro : l'import `./ApiaryMap` résout automatiquement vers `ApiaryMap.native.js` sur iOS/Android et `ApiaryMap.js` sur le web, sans conditionnel dans le code appelant.

---

## 12. Système de design et tokens

### 12.1 Design tokens (`src/theme.js`)

Tous les écrans et composants consomment les mêmes tokens de design définis dans `src/theme.js`, garantissant une cohérence visuelle globale :

| Catégorie | Token principal | Valeur |
|---|---|---|
| Couleur primaire | `Colors.primary` | `#00FF88` (vert BeeSafe) |
| Couleur d'erreur | `Colors.error` | Rouge vif |
| Fond principal | `Colors.background` | Noir profond |
| Surface de carte | `Colors.surface` | Gris foncé légèrement éclairé |
| Typographie body | `FontFamily.body` | DM Sans Regular |
| Typographie bold | `FontFamily.bold` | DM Sans Bold |
| Espacement base | `Spacing.md` | 16 px |
| Rayon de bordure | `Radius.lg` | 16 px |

### 12.2 Échelle responsive (`src/utils/scaling.js`)

La fonction `s(size)` met à l'échelle toutes les valeurs de dimension relatives à une **base de design de 390 px** (largeur iPhone 14) :

```js
const scale = Dimensions.get('window').width / 390;
export const s = (size) => Math.round(size * scale);
```

Tous les `fontSize`, `padding`, `margin`, `borderRadius` de l'application sont wrappés dans `s()`. Cela garantit une mise en page cohérente sur tous les formats d'écran, de l'iPhone SE (375 px) aux tablettes Android (600+ px), sans media queries ni breakpoints.

---

## 13. Client HTTP et gestion de la sécurité

`src/api.js` est le point d'entrée unique pour tous les appels réseau vers le backend. Il fournit :

- **`setServerIP(ip)`** : met à jour l'URL de base à l'exécution ET persiste l'IP dans SecureStore/localStorage
- **`getPersistedServerIP()`** : lit l'IP persistée au démarrage pour restaurer la session serveur
- **`resetServer()`** : efface token + IP du stockage persistant, puis déclenche le callback de réinitialisation
- **`apiFetch(path, options)`** : encapsule `fetch` avec l'injection automatique du header `Authorization: Bearer <token>` et l'interception des réponses 401
- **`getToken()` / `setToken()` / `clearToken()`** : lecture/écriture/suppression du JWT dans SecureStore (iOS/Android) ou localStorage (Web)
- **`setOnUnauthorized(cb)`** : enregistre le callback global de déconnexion sur 401
- **`setOnResetServer(cb)`** : enregistre le callback global de réinitialisation serveur

### 13.1 Architecture de la persistance dans api.js

```
┌─────────────────────────────────────────────────────┐
│                   src/api.js                        │
│                                                     │
│  Variables en mémoire :                             │
│  ┌─────────────────┐  ┌─────────────────────────┐  │
│  │ inMemoryToken   │  │ BASE_URL (IP courante)   │  │
│  └────────┬────────┘  └───────────┬─────────────┘  │
│           │  Synchronisé avec     │  Synchronisé avec│
│           ▼                       ▼                 │
│  ┌─────────────────────────────────────────────┐   │
│  │  Stockage persistant                        │   │
│  │  iOS/Android : expo-secure-store (Keychain) │   │
│  │  Web         : localStorage                 │   │
│  │  Clés : 'beesafe_jwt', 'beesafe_server_ip'  │   │
│  └─────────────────────────────────────────────┘   │
└─────────────────────────────────────────────────────┘
```

---

## 14. Build et déploiement avec EAS

L'application utilise **Expo Application Services (EAS)** pour la compilation et la distribution. Les profils de build sont définis dans `eas.json` :

| Profil | Environnement | Cible | Usage |
|---|---|---|---|
| `development` | dev | Device physique | Développement avec Expo Dev Client |
| `preview` | staging | APK interne | Tests QA sans passer par le store |
| `production` | prod | AAB / IPA | Publication Play Store / App Store |

La configuration dynamique dans `app.config.js` permet d'injecter les variables d'environnement (URL de l'API, etc.) au moment du build selon le profil, sans coder en dur les valeurs dans le code source.

---

## 15. Problèmes rencontrés et solutions

### 15.1 ReadableStream non disponible sur Hermes (résolu)

**Problème** : `fetch().body.getReader()` retournait `undefined` sur le moteur JS Hermes utilisé par React Native, rendant l'implémentation SSE impossible avec le `fetch` standard.

**Solution** : Migration vers `expo/fetch` (Expo SDK 52+) qui polyfille correctement `ReadableStream` sur Hermes, permettant la lecture incrémentale du flux SSE.

### 15.2 Taille du bundle ONNX (résolu)

**Problème** : Le modèle `model.onnx` (YOLO11) pèse plusieurs dizaines de Mo, ce qui augmente significativement la taille de l'APK/IPA.

**Solution** : Utilisation de `@expo/metro-config` avec un transformateur personnalisé pour que Metro traite les fichiers `.onnx` comme des assets binaires (non transpilés), et configuration de `.easignore` pour exclure les modèles des builds de développement.

### 15.3 Persistance sur Web (résolu)

**Problème** : `expo-secure-store` n'est pas disponible sur la plateforme Web, ce qui empêchait la persistance du token JWT et de l'IP serveur sur navigateur.

**Solution** : Ajout de `localStorage` comme backend de stockage pour la plateforme Web dans `src/api.js`, avec détection automatique via `Platform.OS === 'web'`. La logique est encapsulée dans les mêmes fonctions `getToken()`, `setToken()`, `setServerIP()`, `getPersistedServerIP()` — aucune modification n'est nécessaire dans les écrans.

### 15.4 Complexité du mode de détection (simplifié)

**Problème** : Le sélecteur de mode (3 onglets : Reine & Bourdons / Localisation / Analyse Cadre) ajoutait une complexité d'interface et de code difficile à maintenir, avec des modes reposant sur des heuristiques non validées.

**Solution** : Simplification à un mode unique `queen_drone`, le plus robuste et le plus utilisé. Les modes `queen_place` et `frame_analysis` ont été retirés. La localisation fine et l'analyse de composition restent disponibles via `FrameAnalysisScreen` (analyse photo statique).

---

## 16. Perspectives d'évolution

- **Modèle ONNX amélioré** : entraînement sur un dataset plus large et annoté, amélioration du rappel en conditions d'éclairage difficile
- **Notifications push** : alertes en cas de valeurs anormales de température, poids ou prédiction IA (essaimage imminent)
- **Mode hors-ligne** : mise en cache des données récentes avec `@react-native-async-storage/async-storage` pour consultation sans réseau
- **Ré-introduction conditionnelle des modes de détection** : si les heuristiques de localisation et d'analyse cadre sont validées empiriquement sur terrain
- **Tests automatisés** : couverture Jest + React Native Testing Library des composants critiques (StreamProvider, api.js)

---

## 17. Conclusion

BeeHiveApp illustre la convergence entre un objet métier très spécialisé (la ruche d'abeilles) et les capacités actuelles du développement mobile cross-platform : streaming de données IoT en temps réel, inférence IA embarquée sans réseau, ergonomie terrain avec saisie vocale, et déploiement multi-plateforme depuis une base de code unique.

Les évolutions récentes ont renforcé deux axes importants :
- **La robustesse de session** : la persistance automatique du token et de l'IP serveur supprime la friction de reconfiguration à chaque ouverture — essentielle pour un outil terrain
- **La simplicité d'interface** : la suppression des modes de détection non validés réduit la courbe d'apprentissage et améliore la fiabilité perçue

Le choix de React Native + Expo SDK 54 s'est avéré pertinent : une seule base de code supporte Android, iOS et Web, avec accès aux modules natifs critiques (ONNX, SecureStore, GPS, caméra) sans écrire une ligne de Swift ou Kotlin.

---

*Document généré dans le cadre du stage de 4ème année — ESIEA Paris, 2026.*
