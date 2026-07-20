# 🐝 BeeHiveApp — Frontend

> **React Native (Expo) mobile application for the BeeSafe IoT hive monitoring platform.**  
> Built with Expo SDK 54, React 19, and React Native 0.81.5.

---

## Table of Contents

- [Overview](#overview)
- [Tech Stack](#tech-stack)
- [Project Structure](#project-structure)
- [App Entry & Boot Flow](#app-entry--boot-flow)
- [Screens](#screens)
  - [LoginScreen](#loginscreen)
  - [RucherListScreen](#rucherlistscreen)
  - [RucherFormScreen](#rucherformscreen)
  - [RucherDetailScreen](#rucherdetailscreen)
  - [RuchesOverview](#ruchesoverview)
  - [VueGlobale](#vueglobale)
  - [InterventionScreen](#interventionscreen)
  - [ApiculteurListScreen](#apiculteurlistscreen)
  - [DetectionScreen](#detectionscreen)
  - [FrameAnalysisScreen](#frameanalysisscreen)
- [Components](#components)
- [Context Providers](#context-providers)
- [src/ Layer (API, Theme, Utils)](#src-layer)
- [Key Unique Features](#key-unique-features)
- [Installation & Running](#installation--running)
- [Environment Variables](#environment-variables)
- [Build & Deployment (EAS)](#build--deployment-eas)

---

## Overview

BeeHiveApp is the mobile frontend of the **BeeSafe** project — an IoT-based smart beehive monitoring system. The app lets beekeepers (apiculteurs) remotely monitor their apiaries (ruchers) and individual hives (ruches) in real time, visualize sensor data (temperature, humidity, weight), receive ML-based hive state predictions (swarming, missing queen, etc.), perform on-device queen bee detection using an ONNX model, and log inspection interventions with voice-to-form support.

---

## Tech Stack

| Library | Version | Purpose |
|---|---|---|
| Expo | ~54.0.33 | Build toolchain & native modules |
| React | 19.1.0 | UI framework |
| React Native | 0.81.5 | Mobile rendering |
| @react-navigation/native-stack | ^7.14.11 | Screen navigation |
| onnxruntime-react-native | ^1.24.3 | On-device ONNX inference (queen detection) |
| expo-camera | ~17.0.10 | Live camera access for detection |
| expo-image-picker | ~17.0.10 | Gallery image selection |
| expo-speech-recognition | ^3.1.3 | Voice-to-form input |
| expo-speech | ~14.0.8 | Text-to-speech feedback |
| expo-location | ~19.0.8 | GPS coordinates for apiaries |
| expo-maps | ~0.12.10 | Map view for apiary locations |
| expo-secure-store | ~15.0.8 | Secure JWT token storage |
| react-native-svg | 15.12.1 | SVG sparklines & bar charts |
| @expo-google-fonts/dm-sans | ^0.4.2 | Custom typography |

---

## Project Structure

```
BeeHiveApp/
├── App.js                     # Entry point — boot flow, auth, navigation
├── index.js                   # Expo registerRootComponent
├── app.config.js              # Expo dynamic config (plugins, icons, permissions)
├── eas.json                   # EAS Build profiles (development, preview, production)
├── screens/                   # Full-page screens (one per route)
│   ├── LoginScreen.js
│   ├── RucherListScreen.js
│   ├── RucherFormScreen.js
│   ├── RucherDetailScreen.js
│   ├── RuchesOverview.js
│   ├── VueGlobale.js
│   ├── InterventionScreen.js
│   ├── ApiculteurListScreen.js
│   ├── DetectionScreen.js
│   └── FrameAnalysisScreen.js
├── components/                # Reusable UI components
│   ├── ActionCard.js
│   ├── ApiaryMap.js / ApiaryMap.native.js
│   ├── ConnectionStatusBanner.js
│   ├── DataRow.js
│   ├── InspectionGrid.js
│   ├── InterventionFormModal.js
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
│   ├── dashboard/             # Dashboard-specific sub-components
│   ├── hive/                  # Hive-specific sub-components
│   ├── interventions/         # Intervention-specific sub-components
│   ├── map/                   # Map sub-components
│   ├── navigation/            # Navigation-specific sub-components
│   └── ui/                    # Generic UI primitives
├── context/
│   ├── HiveDataContext.js     # Global hive data store
│   └── MqttContext.js         # SSE real-time stream + connection state
├── src/
│   ├── api.js                 # Centralized HTTP client (JWT, base URL, auto-logout)
│   ├── theme.js               # Design tokens (colors, typography, spacing)
│   ├── transitions.js/.css    # Animated screen transition helpers
│   ├── hooks/                 # Custom React hooks
│   ├── services/              # Frontend service layer
│   └── utils/
│       └── scaling.js         # Responsive scaling (s() helper)
├── assets/                    # Images, splash screen, icons
└── hooks/                     # Legacy hooks directory
```

---

## App Entry & Boot Flow

`App.js` orchestrates a **three-stage boot sequence** before entering the main navigator:

### Stage 1 — Token check (instant)
On mount, the app reads the JWT token from `expo-secure-store`. If found, `isAuthenticated` is set to `true` and stages 2–3 are skipped. A loading spinner is shown while this check runs.

### Stage 2 — Server selector
If no valid session exists, the user is prompted to pick a network endpoint:
- **Réseau Campus** — internal private IP (for on-site use at ESIEA / apiary)
- **IP Publique** — the VM's public IP (for remote access)

The selected IP is stored globally via `setServerIP()` from `src/api.js`. All subsequent API calls use this base URL.

### Stage 3 — Login
`LoginScreen` handles email/password authentication against the backend JWT endpoint. On success, the token is saved to secure storage and `isAuthenticated` flips to `true`.

### Main App
Once authenticated, the app wraps everything in:
```
SafeAreaProvider
  └── ErrorBoundary         ← catches JS crashes, shows a styled error screen
        └── StreamProvider  ← manages SSE connection to backend /api/stream
              ├── ConnectionStatusBanner  ← global SSE status pill (top of screen)
              └── HiveDataProvider
                    └── NavigationContainer
                          └── Stack.Navigator (9 screens)
```

### Auto-logout
`setOnUnauthorized()` registers a global callback — if any API call returns `401`, `isAuthenticated` is automatically set to `false` and the user is dropped back to login without any extra logic in individual screens.

---

## Screens

### LoginScreen
`screens/LoginScreen.js`

Handles user authentication. Features:
- Email + password form with inline validation
- JWT token stored securely via `expo-secure-store`
- "Back to server picker" button to switch network
- Branded BeeSafe logo and honeycomb-themed UI
- Keyboard-aware layout (no content hidden by the soft keyboard)

---

### RucherListScreen
`screens/RucherListScreen.js`

The **home screen** after login. Lists all apiaries (ruchers) belonging to the authenticated user.

Features:
- Pull-to-refresh with live API polling
- Each card shows: apiary name, location, hive count, and status summary
- Swipe-to-delete with confirmation
- FAB (Floating Action Button) to create a new apiary
- Navigation to `RucherDetail` on tap, `RucherForm` on create
- Header links to `ApiculteurList` for user management

---

### RucherFormScreen
`screens/RucherFormScreen.js`

Create or edit an apiary (rucher).

Features:
- Form fields: name, location, GPS coordinates (auto-filled via `expo-location`)
- Date picker for founding date (`@react-native-community/datetimepicker`)
- Apiary type selector (profesionnel, amateur, etc.)
- Map preview shows selected GPS pin via `expo-maps`
- Supports both **create** and **edit** modes (pre-fills from navigation params)
- Submit triggers `POST /api/ruchers` or `PUT /api/ruchers/:id`

---

### RucherDetailScreen
`screens/RucherDetailScreen.js`

Detail view for a single apiary.

Features:
- Lists all hives (ruches) within the apiary
- Per-hive sensor summary cards (latest temperature, humidity, weight)
- ML prediction badge per hive (Normal / Reine manquante / Essaimage, etc.)
- FAB to add a new hive (`RucheFormModal`)
- Tapping a hive navigates to `RuchesOverview`
- Weather widget at the top (`WeatherCard` component) using apiary GPS coordinates
- Interactive apiary map (`ApiaryMap.native.js`) with hive markers

---

### RuchesOverview
`screens/RuchesOverview.js`

Overview screen for a single hive (ruche), showing the full sensor dashboard.

Features:
- **Live data via SSE**: metrics update without refreshing when new MQTT batches arrive
- **Sensor tiles**: temperature (°C), humidity (%), weight (kg) with trend indicators
- **Sparkline charts** (`Sparkline.js`) for each metric over the last N measurements
- **LoRa signal quality**: RSSI and SNR displayed with color-coded health
- **ML prediction panel**: last predicted hive state with timestamp
- **Production card** (`ProductionCard.js`): estimated honey production from weight delta
- **Queen card** (`QueenCard.js`): queen status, last seen, and quick navigation to `DetectionScreen`
- Navigation to `FrameAnalysisScreen` for per-frame image analysis
- Navigation to `InterventionScreen` to log or view interventions

---

### VueGlobale
`screens/VueGlobale.js`

Alternative global dashboard view for a hive, with historical charts and multi-metric comparison.

Features:
- Time-range selector (1h, 6h, 24h, 7d, 30d)
- Multi-series line charts rendered via `react-native-svg`
- Toggle between temperature, humidity, and weight channels
- Historical batch data fetched from `GET /api/mesures?rucheId=&limit=`
- Intervention timeline embedded in the same scroll view
- Clean tabbed navigation (Données / Interventions / Analyse)

---

### InterventionScreen
`screens/InterventionScreen.js`

View and log hive inspections (interventions).

Features:
- Chronological intervention list with type badges and notes
- **InterventionFormModal** to log a new inspection with:
  - Type (visite de contrôle, traitement, récolte, etc.)
  - Free-text notes
  - **Voice input**: tap mic button → `expo-speech-recognition` transcribes directly into the notes field
  - Date/time picker
  - Photo attachment via `expo-image-picker`
- Delete existing interventions with confirmation

---

### ApiculteurListScreen
`screens/ApiculteurListScreen.js`

Admin screen to manage beekeepers (apiculteurs) linked to the platform.

Features:
- Lists all registered apiculteurs with name, email, and apiary count
- Create new apiculteur (name + email)
- Edit and delete existing profiles
- User assignment to specific ruchers

---

### DetectionScreen
`screens/DetectionScreen.js` — **The crown feature (39 KB)**

On-device **queen bee detection** using a bundled ONNX model via `onnxruntime-react-native`.

Features:
- **Live camera mode**: uses `expo-camera` to capture frames for real-time inference
- **Gallery mode**: pick an image from the device gallery via `expo-image-picker`
- **ONNX inference on-device**: the YOLOv11 model (`.onnx` format) runs locally — no server round-trip needed for detection
- **Detection overlay**: bounding boxes drawn over detected bees, queens, and drones using `react-native-svg`
- **Class labels**: bee / queen / drone with confidence scores
- **Detection stats panel**: count of each class detected, inference latency (ms)
- **Save result**: saves the annotated image to the device gallery
- **Prediction integration**: detection results can be synced to the backend as a formal queen observation

---

### FrameAnalysisScreen
`screens/FrameAnalysisScreen.js` — **Largest screen (56 KB)**

Advanced per-frame honeycomb analysis screen.

Features:
- Upload or capture photos of individual hive frames
- Sends image to the backend for server-side analysis
- Displays annotated result image with bounding boxes
- Frame-level statistics: bee density, queen presence confidence, capped brood coverage
- History of past frame analyses per hive (stored in MongoDB)
- Swipe gallery of past analysis results
- Tabbed layout: **Analyse** / **Historique** / **Statistiques**

---

## Components

| Component | Description |
|---|---|
| `ActionCard.js` | Tappable action button card with icon, title, and subtitle |
| `ApiaryMap.js` | Web fallback map placeholder |
| `ApiaryMap.native.js` | Native `expo-maps` map component with hive markers and GPS pin |
| `ConnectionStatusBanner.js` | Global top banner showing SSE connection state (Connected / Reconnecting / Offline) |
| `DataRow.js` | Simple label–value row for data display tables |
| `InspectionGrid.js` | Grid of inspection checklist items (brood, queen seen, disease signs, etc.) |
| `InterventionFormModal.js` | Full-featured intervention logging modal (largest component, 31 KB) |
| `InterventionsView.js` | Timeline view of all interventions for a hive |
| `MetricTile.js` | Single KPI tile with icon, value, unit, and optional trend arrow |
| `MiniBarChart.js` | Compact SVG bar chart for weight history |
| `ProductionCard.js` | Honey production estimate card with weight delta calculation |
| `QueenCard.js` | Queen status card: present / missing / unverified with last detection date |
| `RucheFormModal.js` | Create/edit hive modal with nodeId assignment and hive type |
| `SectionCard.js` | Styled section container with title and border |
| `SensorCard.js` | Combined sensor metric card (temp + humidity + weight in one card) |
| `SideNav.js` | Slide-in side navigation drawer |
| `Sparkline.js` | SVG sparkline chart component with min/max highlighting |
| `StatusPill.js` | Colored pill badge for hive state (Normal, Alerte, Critique) |
| `ViewTransition.js` | Animated wrapper for smooth component mount/unmount |
| `WeatherCard.js` | Weather widget using OpenWeatherMap API, shows temp, rain, wind, humidity for apiary GPS |

---

## Context Providers

### HiveDataContext (`context/HiveDataContext.js`)
Provides a global store for hive data (ruches list, latest measurements). Used by screens to avoid redundant API calls and to share state between sibling components.

### MqttContext / StreamProvider (`context/MqttContext.js`)
Manages the **Server-Sent Events (SSE)** connection to `GET /api/stream`.

- Connects to the backend SSE endpoint on app start
- Listens for `new_batch` events — emitted by the backend the moment an MQTT message is processed
- Dispatches real-time sensor updates to all subscribed screens
- Tracks connection state: `connected`, `connecting`, `disconnected`
- Implements **exponential backoff reconnection** on SSE drop
- `ConnectionStatusBanner` reads from this context to show the live status pill

> This is what makes the app feel truly real-time — sensor data on the phone updates within ~1 second of the ESP32 node sending a batch over LoRa.

---

## src/ Layer

### `src/api.js`
Centralized HTTP client for all backend requests.

- Holds the dynamic `BASE_URL` (set at runtime by `setServerIP()`)
- Attaches `Authorization: Bearer <token>` header automatically from secure storage
- Intercepts `401` responses → calls the global `onUnauthorized` callback → auto-logout
- Exports typed helper functions: `apiGet`, `apiPost`, `apiPut`, `apiDelete`
- `IP_OPTIONS` object holds both the campus and public IP addresses

### `src/theme.js`
Design token system:
- `Colors`: primary `#00FF88`, background `#FFFFFF`, surface `#F5F5F5`, text/muted hierarchy
- Typography scale and font family (`DM Sans`)
- Spacing and radius constants

### `src/utils/scaling.js`
`s(size)` — responsive scaling helper. Scales numeric sizes relative to a 390px base width, ensuring consistent layout across iPhone SE → iPad.

### `src/transitions.js` + `transitions.css`
Animated transition utilities for smooth screen and component mount/unmount animations using `Animated` API and CSS transitions (for web via `expo start --web`).

---

## Key Unique Features

1. **On-device ONNX inference** — The queen bee detection model runs entirely on the phone via `onnxruntime-react-native`. No image is sent to a server; inference happens in milliseconds locally.

2. **Real-time SSE stream** — Instead of WebSockets or polling, the app uses a persistent HTTP SSE connection (`MqttContext`). The backend pushes `new_batch` events the instant MQTT data lands, giving sub-second UI updates.

3. **Voice-to-form interventions** — Beekeepers in the field can dictate inspection notes hands-free using `expo-speech-recognition`, transcribing directly into the intervention form.

4. **Dual-network server picker** — The boot screen lets the user switch between campus LAN and public IP without rebuilding the app, enabling seamless deployment across environments.

5. **Root Error Boundary** — A custom `ErrorBoundary` class component catches any unhandled JS exception and renders a styled crash report screen instead of a blank white screen, making production debugging easier.

6. **Platform-split map components** — `ApiaryMap.js` (web) and `ApiaryMap.native.js` (iOS/Android) are resolved automatically by Metro/Expo's platform-specific file resolution — native users get a full `expo-maps` integration while web gets a placeholder.

---

## Installation & Running

### Prerequisites
- Node.js >= 18
- Expo CLI (`npm install -g expo-cli`)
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

# 4. Start Expo dev server
npm start
# → scan QR with Expo Go, or press 'a' for Android / 'i' for iOS simulator
```

---

## Environment Variables

See `.env.example`:

```env
EXPO_PUBLIC_API_IP_PRIVATE=192.168.x.x:3000   # Campus / local network IP
EXPO_PUBLIC_API_IP_PUBLIC=your.vm.ip:3000      # Public VM IP
```

These are injected at build time by Expo's `app.config.js`.

---

## Build & Deployment (EAS)

The app uses **Expo Application Services (EAS)** for cloud builds.

```bash
# Install EAS CLI
npm install -g eas-cli

# Development build (with dev client)
eas build --profile development --platform android

# Preview APK build
eas build --profile preview --platform android

# Production build
eas build --profile production --platform android
```

Build profiles are defined in `eas.json`. The `.easignore` file excludes dev artifacts from the EAS build context to keep upload size minimal.
