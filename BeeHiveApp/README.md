# 🐝 BeeHiveApp — Frontend

> **React Native (Expo) mobile application for the BeeSafe IoT hive monitoring platform.**  
> Built with Expo SDK 54 · React 19.1.0 · React Native 0.81.5

---

## Table of Contents

- [Overview](#overview)
- [Tech Stack](#tech-stack)
- [Project Structure](#project-structure)
- [App Entry & Boot Flow](#app-entry--boot-flow)
- [Screens](#screens)
- [Components](#components)
- [Context Providers](#context-providers)
- [src/ Layer — API, Theme, Utils](#src-layer)
- [Key Unique Features](#key-unique-features)
- [Installation & Running](#installation--running)
- [Environment Variables](#environment-variables)
- [Build & Deployment (EAS)](#build--deployment-eas)

---

## Overview

BeeHiveApp is the mobile frontend of the **BeeSafe** project — an IoT-based smart beehive monitoring system designed for beekeepers. The app connects to a Node.js/MongoDB backend over a persistent **Server-Sent Events (SSE)** stream and allows beekeepers to:

- Monitor apiaries (ruchers) and individual hives (ruches) in real time
- Visualize sensor data: temperature, humidity, weight, LoRa RSSI/SNR
- Receive AI/ML hive-state predictions (Normal, Reine manquante, Pré-essaimage, Essaimage…)
- Run **on-device queen bee detection** using a bundled YOLO11 ONNX model
- Log hive inspections (interventions) with voice dictation support
- Manage apiary locations with GPS and an interactive map
- View weather forecasts tied to the GPS coordinates of each apiary

---

## Tech Stack

| Library | Version | Purpose |
|---|---|---|
| Expo | ~54.0.33 | Build toolchain & native modules |
| React | 19.1.0 | UI framework |
| React Native | 0.81.5 | Mobile rendering |
| @react-navigation/native-stack | ^7.14.11 | Stack navigation between screens |
| onnxruntime-react-native | ^1.24.3 | On-device ONNX inference (queen detection) |
| expo-camera | ~17.0.10 | Live camera frames for real-time detection |
| expo-image-picker | ~17.0.10 | Gallery image selection |
| expo-speech-recognition | ^3.1.3 | Voice-to-form transcription |
| expo-speech | ~14.0.8 | Text-to-speech feedback |
| expo-location | ~19.0.8 | GPS coordinates for apiary forms |
| expo-maps | ~0.12.10 | Interactive map with hive markers |
| expo-secure-store | ~15.0.8 | Secure JWT token storage |
| react-native-svg | 15.12.1 | SVG sparklines & bar charts |
| @expo-google-fonts/dm-sans | ^0.4.2 | DM Sans typography |
| @react-native-async-storage/async-storage | 2.2.0 | Lightweight local persistence |
| @react-native-community/datetimepicker | 8.4.4 | Date/time picker for forms |

---

## Project Structure

```
BeeHiveApp/
├── App.js                        # Entry point — boot flow, auth, navigation
├── index.js                      # Expo registerRootComponent
├── app.config.js                 # Expo dynamic config (plugins, icons, permissions)
├── eas.json                      # EAS Build profiles (development, preview, production)
├── screens/
│   ├── LoginScreen.js            # Auth screen (JWT login)
│   ├── RucherListScreen.js       # Home — list of all apiaries
│   ├── RucherFormScreen.js       # Create / edit apiary
│   ├── RucherDetailScreen.js     # Apiary detail with hive list + weather
│   ├── RuchesOverview.js         # Single hive live dashboard
│   ├── VueGlobale.js             # Historical charts & intervention timeline
│   ├── InterventionScreen.js     # Log and view inspections
│   ├── ApiculteurListScreen.js   # Manage beekeepers (admin)
│   ├── DetectionScreen.js        # On-device YOLO11 queen detection (live camera)
│   └── FrameAnalysisScreen.js    # Per-frame photo analysis (upload or capture)
├── components/
│   ├── ActionCard.js
│   ├── ApiaryMap.js              # Web fallback map
│   ├── ApiaryMap.native.js       # Native expo-maps (iOS/Android)
│   ├── ConnectionStatusBanner.js # Global SSE status banner
│   ├── DataRow.js
│   ├── InspectionGrid.js
│   ├── InterventionFormModal.js  # Voice + form modal for interventions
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
│   ├── HiveDataContext.js        # Global hive data store
│   └── MqttContext.js            # SSE real-time stream provider (StreamProvider)
├── src/
│   ├── api.js                    # Centralized HTTP client (JWT, auto-logout)
│   ├── theme.js                  # Design tokens (colors, typography, spacing)
│   ├── transitions.js / .css     # Animated transition helpers
│   ├── hooks/
│   ├── services/
│   └── utils/
│       └── scaling.js            # s() responsive scaling helper
└── assets/
    ├── splash-icon.png
    └── model.onnx                # ← Your YOLO11 model goes here
```

---

## App Entry & Boot Flow

`App.js` runs a **three-stage boot sequence** before the main navigator is shown.

### Stage 1 — JWT token check
On mount, the app reads the stored JWT from `expo-secure-store`. If found, `isAuthenticated` is immediately set to `true` and stages 2–3 are skipped. An `ActivityIndicator` is shown during this async check.

A global `setOnUnauthorized()` callback is registered: any `401` API response at any point in the app will automatically flip `isAuthenticated` to `false` and return the user to the login screen.

### Stage 2 — Server picker
If no valid session exists, the user sees a **network selector screen** with two pre-configured options rendered as tappable cards:
- **Réseau Campus** — private LAN IP (on-site at the apiary or ESIEA campus)
- **IP Publique** — the VM's public IP for remote access

The selected IP is stored globally via `setServerIP()` from `src/api.js`. All subsequent API calls use this base URL dynamically, which means no rebuild is needed when switching networks.

### Stage 3 — Login
`LoginScreen` handles email + password authentication against `POST /api/auth/login`. On success the JWT is saved to `expo-secure-store` and `isAuthenticated` flips to `true`.

### Main navigator
Once authenticated, the full app tree mounts:

```
SafeAreaProvider
  └── ErrorBoundary           ← catches JS crashes → styled crash screen
        └── StreamProvider    ← manages SSE /api/stream/batches connection
              ├── ConnectionStatusBanner
              └── HiveDataProvider
                    └── NavigationContainer
                          └── Stack.Navigator  (9 screens, no animation by default)
```

The `DetectionScreen` and `FrameAnalysisScreen` use `slide_from_bottom` animation to feel like modals.

---

## Screens

### LoginScreen
`screens/LoginScreen.js`

Handles user authentication with a clean, branded BeeSafe UI.

- Email + password inputs with inline validation
- JWT token stored via `expo-secure-store` on success
- "Back to server picker" button to switch network endpoints
- Keyboard-aware layout — content stays visible when the soft keyboard appears

---

### RucherListScreen
`screens/RucherListScreen.js`

**Home screen** after login. Lists all apiaries (ruchers).

- Pull-to-refresh via live `GET /api/ruchers` polling
- Each card shows: name, location address, hive count, and last updated
- Swipe-to-delete with a confirmation dialog before `DELETE /api/ruchers/:id`
- Floating Action Button (FAB) opens `RucherFormScreen` in create mode
- Header button navigates to `ApiculteurListScreen`
- Tap any apiary card → `RucherDetailScreen`

---

### RucherFormScreen
`screens/RucherFormScreen.js`

Create or edit an apiary.

- Text fields: name, notes, location address
- **GPS auto-fill**: tapping the GPS button calls `expo-location` and reverse-geocodes the coordinates
- Date picker (`@react-native-community/datetimepicker`) for the founding date
- Apiary type selector (amateur, professionnel, etc.)
- Inline map preview of the GPS pin via `expo-maps`
- Supports both **create** (`POST /api/ruchers`) and **edit** (`PATCH /api/ruchers/:id`) modes

---

### RucherDetailScreen
`screens/RucherDetailScreen.js`

Detail view for a single apiary.

- Lists all hives with per-hive sensor summaries (temperature, humidity, weight)
- ML prediction badge per hive (Normal / Reine manquante / Essaimage…)
- Alert level indicators: `normal` → `watch` → `warning` → `critical` (computed server-side)
- **Weather widget** at the top: fetches forecast from `GET /api/weather/forecast` using the apiary GPS
- **Interactive map** (`ApiaryMap.native.js`) shows all hive markers
- FAB to create a new hive via `RucheFormModal`

---

### RuchesOverview
`screens/RuchesOverview.js`

Live dashboard for a single hive.

- **Real-time updates via SSE**: metrics update within ~1 second of a new ESP32 batch arriving, without any user-initiated refresh
- Sensor metric tiles: temperature (°C), humidity (%), weight (kg) with trend arrows
- **Sparkline charts** per metric showing the last 100 measurements
- LoRa radio health: RSSI (dBm) and SNR with color-coded thresholds
- ML prediction panel showing the latest hive state with timestamp
- `ProductionCard`: estimated honey production from weight delta over time
- `QueenCard`: queen present / missing / unverified, with quick-launch button to `DetectionScreen`
- Navigation to `FrameAnalysisScreen` for photo-based frame analysis
- Navigation to `InterventionScreen` to log or browse inspections

---

### VueGlobale
`screens/VueGlobale.js`

Historical analysis dashboard for a hive.

- Time-range selector: 1 day, 1 week, 1 month, all time
- Line charts per metric rendered via `react-native-svg`
- Backend-side **time-bucketed aggregation**: `day` → raw points, `week` → 15 min avg, `month` → 1 hr avg, `all` → 6 hr avg
- Toggle between temperature, humidity, weight, and prediction channels
- Intervention timeline embedded in the same scrollable view
- Three tabs: **Données** / **Interventions** / **Analyse**

---

### InterventionScreen
`screens/InterventionScreen.js`

View and log hive inspections.

- Chronological list of all interventions with type badges and notes
- `InterventionFormModal` to log a new inspection:
  - Inspection type dropdown (visite de contrôle, traitement, récolte…)
  - Free-text notes field
  - **Voice input**: tap microphone → `expo-speech-recognition` transcribes speech directly into the notes field, hands-free
  - Date/time picker
  - Photo attachment via `expo-image-picker`
- Swipe-to-delete with confirmation
- All data saved via `POST /api/interventions`

---

### ApiculteurListScreen
`screens/ApiculteurListScreen.js`

Admin screen for managing beekeepers on the platform.

- Lists all registered apiculteurs (name, email, rucher count)
- Create new apiculteur with name + email form
- Edit and delete existing profiles
- Assign apiculteurs to specific apiaries

---

### DetectionScreen
`screens/DetectionScreen.js` — **39 KB · The technical crown jewel**

On-device **queen bee detection** using a YOLO11 ONNX model running via `onnxruntime-react-native`. The entire inference pipeline runs on-device — no image leaves the phone.

**Three detection modes** (glassmorphic segmented control at the top):

#### Mode 1 — Reine & Bourdons (Queen & Drones)
- Live camera feed captures frames every 50 ms
- JPEG → base64 → Float32 NCHW tensor pipeline
- ONNX inference on CPU (8 threads, sequential execution)
- Custom post-processing:
  - Per-class confidence thresholds (queen: 0.25, drone: 0.40)
  - Greedy Non-Maximum Suppression (IOU threshold: 0.45)
  - Whole-frame filter: discard boxes covering >90% of frame width/height
  - **Top-1 queen constraint**: only the single highest-confidence queen box is kept per frame
- **k-of-N temporal voting** (K=4 out of N=7 frames): queen is marked "confirmed" only after stable detection across multiple frames — prevents false positives from single-frame noise
- Bounding boxes overlaid on the live camera preview with color-coded labels (green = drone, pink = queen) and confidence %
- Live FPS counter with a pulsing REC indicator
- Summary card at the bottom: class counts and queen confirmed status

#### Mode 2 — Localisation (Queen Grid Localization)
- Overlays a **3×3 grid** (columns A/B/C, rows 1/2/3) on the full camera view
- When the queen is temporally confirmed, the grid highlights the active sector and shows a human-readable position (e.g., "La reine est en zone centrale, milieu — secteur B2")
- Useful during a manual frame inspection to record the queen's position

#### Mode 3 — Analyse Cadre (Frame Analysis)
- Draws corner bracket guides to align the phone with a hive frame
- Only counts detections inside the bracketed area
- Real-time statistics panel:
  - Drone count (visible bees on the frame)
  - Estimated density: Faible / Moyenne / Forte
  - Frame occupancy % with a progress bar
  - Estimated composition breakdown: Couvain / Miel / Cellules vides

**Key technical details:**
- Model input: `[1, 3, 1280, 1280]` NCHW float32
- Handles both `[4+C, N]` and `[N, 4+C]` output layouts automatically
- Model file must be placed at `assets/model.onnx`
- Class names at the top of the file — easy to update for new training runs

---

### FrameAnalysisScreen
`screens/FrameAnalysisScreen.js` — **56 KB · Largest screen**

Advanced per-frame photo analysis, complementary to the live detection screen.

- Upload a photo from the gallery or capture a new one with the camera
- Sends the image to the backend for server-side analysis
- Displays the annotated result image with bounding boxes
- Frame-level statistics: queen confidence, brood coverage, density
- History of past frame analyses per hive, stored in MongoDB
- Swipe gallery of past results
- Tabbed layout: **Analyse** / **Historique** / **Statistiques**

---

## Components

| Component | Description |
|---|---|
| `ActionCard.js` | Tappable card with icon, title, and subtitle — used for navigation actions |
| `ApiaryMap.js` | Web fallback map placeholder |
| `ApiaryMap.native.js` | Native `expo-maps` map with GPS hive markers. Platform resolved automatically by Metro. |
| `ConnectionStatusBanner.js` | Global top banner reading SSE connection state from `StreamContext` (connected · reconnecting · offline) |
| `DataRow.js` | Label–value row for data display tables |
| `InspectionGrid.js` | Checklist grid (brood, queen seen, disease signs, etc.) used inside interventions |
| `InterventionFormModal.js` | Full-featured intervention logging modal — voice input, photo, date picker, type selector |
| `InterventionsView.js` | Scrollable timeline of all interventions for a hive |
| `MetricTile.js` | KPI tile: icon, value, unit, and optional trend arrow (▲▼) |
| `MiniBarChart.js` | Compact SVG bar chart for weight history visualization |
| `ProductionCard.js` | Honey production estimate from weight delta over a configurable time window |
| `QueenCard.js` | Queen status card: present / missing / unverified with last detection date and quick-launch to DetectionScreen |
| `RucheFormModal.js` | Create/edit hive modal with nodeId assignment, hive type, and queen status |
| `SectionCard.js` | Styled section container with title, separator, and themed border |
| `SensorCard.js` | Combined sensor metric card (temperature + humidity + weight in one card) |
| `SideNav.js` | Slide-in side navigation drawer |
| `Sparkline.js` | SVG sparkline chart with min/max highlighting and responsive scaling |
| `StatusPill.js` | Colored pill badge: Normal (green) / Watch (yellow) / Warning (orange) / Critical (red) |
| `ViewTransition.js` | Animated `Animated.View` wrapper for smooth component mount/unmount |
| `WeatherCard.js` | Weather widget proxied through `GET /api/weather/forecast` — shows temperature, rain, wind for apiary GPS coordinates |

---

## Context Providers

### HiveDataContext (`context/HiveDataContext.js`)
Global store for the list of ruches. Screens subscribe to avoid duplicate API calls and share data between siblings.

---

### StreamProvider / MqttContext (`context/MqttContext.js`)

This is the **real-time engine** of the app — one of its most technically sophisticated pieces.

#### Architecture
Uses `expo/fetch` (SDK 52+ Hermes ReadableStream) to maintain a **single persistent SSE connection** to `GET /api/stream/batches`. Unlike WebSockets, SSE requires no external library and works through most proxies and firewalls.

#### Data flow
```
ESP32 → LoRa → Backend MQTT → MongoDB → batchEmitter → SSE /api/stream/batches → StreamProvider → setHiveData → Screens
```

#### Key behaviors
- **Batch buffer + flush interval**: incoming SSE batches are pushed into a `batchQueue` ref and flushed into React state every 750 ms via `setInterval`. This prevents thrashing React re-renders when many batches arrive in a burst.
- **DB seeding on startup**: on init, the provider fetches the last 50 batches per hive from `GET /api/batches?nodeId=&limit=50` and replays them into the state, so the app shows real history data immediately even before any live MQTT data arrives.
- **Exponential backoff reconnect**: if the SSE connection drops, it retries with delays of 2 s → 4 s → 8 s → … → 30 s cap, up to 10 attempts. After 10 failures the status is set to `failed`.
- **AppState lifecycle**: SSE is paused when the app goes to background and resumed when it comes to foreground — avoids unnecessary battery usage and stale connections.
- **Auto-logout on 401**: if the stream returns a 401, the token is cleared and reconnection is halted.
- **Prediction map**: numeric predictions from the MQTT payload (0–4) are decoded to readable strings: `Active`, `Missing Queen`, `Queen Hatching`, `Pre Swarm`, `Swarm`.

#### Exposed values via `useHiveStream()`
```js
const { hiveData, status, retryConnection } = useHiveStream();
// hiveData: { [nodeId]: { temperature, humidity, weight, prediction, rssi, snr, lastUpdated } }
// status: 'initializing' | 'connecting' | 'connected' | 'reconnecting' | 'failed'
// retryConnection: () => void
```

---

## src/ Layer

### `src/api.js`
Centralized HTTP client for all backend calls.

- `setServerIP(ip)` — updates the dynamic `BASE_URL` at runtime (called from the boot screen)
- `apiFetch(path, options)` — wraps `fetch` with auto `Authorization: Bearer <token>` header and intercepts `401`
- `getToken()` / `clearToken()` — read/write JWT from `expo-secure-store`
- `setOnUnauthorized(cb)` — registers the global auto-logout callback
- `IP_OPTIONS` — two hardcoded IPs (campus private + public VM) for the boot server picker

### `src/theme.js`
Design token system used across all screens and components:
- `Colors.primary` → `#00FF88` (BeeSafe signature green)
- `Colors.error` → red for alerts and stop buttons
- Full surface / background / text color hierarchy
- `FontFamily.bold` / `FontFamily.body` using DM Sans
- `Spacing` (sm, md, lg, xl) and `Radius` (sm, md, lg, full) constants

### `src/utils/scaling.js`
`s(size)` — scales numeric pixel values relative to a 390 px design base width. Ensures consistent layout from iPhone SE to iPad without manual breakpoints.

### `src/transitions.js` + `transitions.css`
Animated transition helpers for screen and component mount/unmount using the React Native `Animated` API. The `.css` file applies on web (via `expo start --web`).

---

## Key Unique Features

### 1 · On-device ONNX Inference
The YOLO11 queen bee detection model runs **entirely on the phone** via `onnxruntime-react-native`. No image is ever sent to a server. The full pipeline (JPEG capture → float32 tensor → inference → NMS → overlay) runs in ~50 ms on a mid-range Android device. The model accepts `[1, 3, 1280, 1280]` NCHW input and handles both transposed and row-major output layouts automatically.

### 2 · SSE Real-Time Stream with Backoff
Instead of WebSockets or polling, the app uses a single persistent HTTP SSE connection powered by `expo/fetch`'s true `ReadableStream` on Hermes. The backend pushes `new_batch` events the instant MQTT data lands in MongoDB, giving **sub-second UI updates** on the phone after the ESP32 transmits over LoRa.

### 3 · k-of-N Temporal Voting for Queen Confirmation
To eliminate single-frame false positives during detection, the app maintains a rolling array of the last 7 inference results. The queen is marked "confirmed" only if she was detected in at least 4 of those 7 frames. This prevents flickering and gives stable, trustworthy queen presence indicators.

### 4 · Voice-to-Form Intervention Logging
Beekeepers inspecting a hive in the field can tap a microphone button inside the `InterventionFormModal` and dictate their notes hands-free using `expo-speech-recognition`. Speech is transcribed in real time and appended directly into the notes field — no typing required with dirty gloves.

### 5 · Dual-Network Boot Screen
The app launches with a server selector that lets the user choose between the campus LAN and the public VM IP — **no rebuild required**. The base URL is set globally at runtime, making it trivial to switch deployment targets.

### 6 · Platform-Split Map Components
`ApiaryMap.js` (web) and `ApiaryMap.native.js` (iOS/Android) are resolved automatically by Metro via React Native's platform-specific file convention. Native users get a full interactive `expo-maps` integration; web gets a graceful placeholder.

### 7 · Root Error Boundary
A `React.Component` `ErrorBoundary` wraps the entire app tree. Any unhandled JS exception renders a styled crash screen (dark background, gold title, monospace stack trace) instead of a blank white screen — critical for field debugging when you can't attach a debugger.

### 8 · Smart Alert Levels (Server-side)
The backend computes a 4-level alert (`normal / watch / warning / critical`) for each hive using real-time sensor thresholds: temperature out of the 30–36 °C cluster range, humidity extremes, sudden temperature drop >2 °C in <60 min, and sudden weight drop >2 kg in <10 min (possible theft or swarm event). These alert reasons are surfaced in the app UI.

---

## Installation & Running

### Prerequisites
- Node.js ≥ 18
- Expo CLI: `npm install -g expo-cli`
- Expo Go app on your phone **or** an Android/iOS simulator

### Steps

```bash
# 1. Clone the repo
git clone https://github.com/AmineBarh/beesafe.git
cd beesafe/BeeHiveApp

# 2. Install dependencies
npm install

# 3. Copy environment config
cp .env.example .env
# Edit .env and set your server IPs

# 4. Place your ONNX model (required for DetectionScreen)
cp /path/to/your/model.onnx assets/model.onnx

# 5. Start Expo dev server
npm start
# → Scan QR with Expo Go, or press 'a' for Android / 'i' for iOS simulator
```

---

## Environment Variables

See `.env.example`:

```env
EXPO_PUBLIC_API_IP_PRIVATE=192.168.x.x:3000   # Campus / local network IP
EXPO_PUBLIC_API_IP_PUBLIC=your.vm.ip:3000      # Public VM IP (e.g. 51.x.x.x:3000)
```

These are injected at build time via `app.config.js` using Expo's `extra` field and read in `src/api.js` via `Constants.expoConfig.extra`.

---

## Build & Deployment (EAS)

The app uses **Expo Application Services (EAS)** for cloud builds.

```bash
# Install EAS CLI
npm install -g eas-cli

# Development build (with dev client — supports expo-camera, ONNX, etc.)
eas build --profile development --platform android

# Preview APK (shareable .apk for testing)
eas build --profile preview --platform android

# Production build (.aab for Play Store)
eas build --profile production --platform android
```

Build profiles are defined in `eas.json`. The `.easignore` file excludes scratch files, dev artifacts, and crash logs from the EAS upload context to minimize build size.
