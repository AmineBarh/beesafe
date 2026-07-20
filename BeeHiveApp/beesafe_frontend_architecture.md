# BeeSafe Frontend Architecture Documentation

## 1. Navigation Flow
The application uses React Navigation (Native Stack) mapped out in `App.js`. 

**Navigation Stack:**
*   **`RucherList` (RucherListScreen.js):** The entry point/home screen. Displays all apiary sites (Ruchers).
    *   *Navigates to:* `Overview` (RuchesOverview.js) for a specific apiary, `RucherForm` (RucherFormScreen.js) to create a new apiary.
*   **`RucherForm` (RucherFormScreen.js):** A form screen to add a new apiary. 
    *   *Navigates to:* Goes back (`goBack()`) to `RucherList` after save or cancel.
*   **`RucherDetail` (RucherDetailScreen.js):** Displays details about a specific apiary, its quick stats, and its associated hives.
    *   *Navigates to:* `DetailsRuche` (VueGlobale.js) for a specific hive, `Overview` (RuchesOverview.js) to add hives.
*   **`Overview` (RuchesOverview.js):** Acts as the primary dashboard for viewing active hives in a selected apiary. Features a BentoGrid layout.
    *   *Navigates to:* `DetailsRuche` (VueGlobale.js) when a specific hive is tapped.
*   **`DetailsRuche` (VueGlobale.js):** The "Digital Apiary" detailed view of a specific hive, displaying telemetry data, queen info, and history. 
    *   *Navigates to:* `Intervention` (InterventionScreen.js) to manage inspections.
*   **`Intervention` (InterventionScreen.js):** A screen dedicated to the intervention (inspection) history and logging for a specific hive.

## 2. Screens and Pages

### `RucherListScreen` (RucherListScreen.js)
*   **What it does:** Displays a list of all apiaries (ruchers) belonging to the user. Shows high-level stats like number of hives, coordinates, and creation date. Allows deleting an apiary.
*   **Data consumed:** 
    *   *API Calls:* `GET /ruchers`, `DELETE /ruchers/:id`.
    *   *Local State:* `ruchers`, `loading`, `refreshing`.

### `RucherFormScreen` (RucherFormScreen.js)
*   **What it does:** Provides a form to create a new apiary site, asking for identity (name, date) and localization (city/address).
*   **Data consumed:**
    *   *API Calls:* `POST /ruchers`.
    *   *Local State:* `nom`, `lieu`, `dateCreation`, `saving`, `errors`.

### `RucherDetailScreen` (RucherDetailScreen.js)
*   **What it does:** Shows stats for a specific apiary (weather, alert counts) and lists its hives with their statuses (OK or ALERTE).
*   **Data consumed:**
    *   *API Calls:* `GET /ruchers/:id`, open-meteo API for weather.
    *   *Local State:* `rucher`, `weather`, `loading`, `refreshing`.

### `RuchesOverview` (RuchesOverview.js)
*   **What it does:** The main dashboard displaying hives across apiaries. Uses `HiveCard`s to show individual hive statuses. Includes a weather card and a production/harvest card.
*   **Data consumed:**
    *   *API Calls:* `GET /ruches/overview`, `GET /ruchers`, `POST /ruches`, `DELETE /ruchers/:id`.
    *   *Context:* `useMqtt()` for real-time hive sensor data.
    *   *Local State:* `ruches`, `ruchers`, `filteredRuches`, `selectedRucherId`, `showAddModal`.

### `VueGlobale` (VueGlobale.js - Registered as `DetailsRuche`)
*   **What it does:** A comprehensive, single-hive dashboard utilizing a `BentoGrid` to show live sensor telemetry, queen information, and other alerts.
*   **Data consumed:**
    *   *Props:* `nodeId` from routing parameters.
    *   *Context:* `useHiveData()` derived from MQTT telemetry.
    *   *Local State:* `activeTab` (Vue globale, Intervention, Détection), `backgroundImage`, `showForm` (for interventions).

### `InterventionScreen` (InterventionScreen.js - Registered as `Intervention`)
*   **What it does:** Focuses exclusively on the inspection history of a hive. It embeds the `InterventionsView` component.
*   **Data consumed:**
    *   *Props:* `nodeId` from routing parameters.
    *   *Context:* `useHiveData()`.
    *   *Local State:* `backgroundImage`, `activeTab`.

## 3. Components Inventory

*   **`BentoGrid` (BentoGrid.js):** 
    *   *Purpose:* The main masonry/grid layout for the `VueGlobale` screen. Dynamically renders sensor widgets, queen info, and alerts based on telemetry.
    *   *Used in:* `VueGlobale.js`.
*   **`ActionCard` (ActionCard.js):** 
    *   *Purpose:* A button/card component used within grids to trigger actions (like "Add Intervention").
    *   *Used in:* `VueGlobale.js`.
*   **`SensorCard` (SensorCard.js):** 
    *   *Purpose:* Displays a single metric (e.g., Temperature, Humidity, Weight) along with a historical `Sparkline` or `MiniBarChart`.
    *   *Used in:* `BentoGrid.js`.
*   **`QueenCard` (QueenCard.js):** 
    *   *Purpose:* Displays information about the queen bee (breed, birth year, international marking color). Contains a 3D bee image.
    *   *Used in:* `BentoGrid.js`.
*   **`WeatherCard` (WeatherCard.js):** 
    *   *Purpose:* Fetches and displays real-time weather data (temperature, wind, precipitation) based on the apiary's coordinates using Open-Meteo.
    *   *Used in:* `RuchesOverview.js`.
*   **`HiveCard` (HiveCard.js):** 
    *   *Purpose:* Represents a single hive in the `RuchesOverview` grid, showing its name, status, and brief real-time metrics.
    *   *Used in:* `RuchesOverview.js`.
*   **`ProductionCard` (ProductionCard.js):** 
    *   *Purpose:* Displays honey production estimates/harvest data for a given apiary.
    *   *Used in:* `RuchesOverview.js`.
*   **`InterventionFormModal` (InterventionFormModal.js):** 
    *   *Purpose:* A complex, multi-section form (Cadres, Santé, Observations) to record hive inspections. Accessible with `aria-modal`.
    *   *Used in:* `VueGlobale.js`, `InterventionsView.js`.
*   **`RucheFormModal` (RucheFormModal.js):** 
    *   *Purpose:* Modal form for adding a new hive, capturing type (Dadant, Ruchette), frames, queen data, and hardware Node ID.
    *   *Used in:* `RuchesOverview.js`.
*   **`SideNav` (SideNav.js):** 
    *   *Purpose:* A staggered circular navigation menu on the left side of `VueGlobale` and `InterventionScreen` to switch between views and change the background photo.
    *   *Used in:* `VueGlobale.js`, `InterventionScreen.js`.
*   **`InterventionsView` / `InspectionGrid`:** 
    *   *Purpose:* Manages and displays the list of past interventions.
    *   *Used in:* `VueGlobale.js`, `InterventionScreen.js`.
*   **`SectionCard` (SectionCard.js) & `DataRow` (DataRow.js):** 
    *   *Purpose:* Foundational layout components to display grouped key-value pairs cleanly.
*   **`StatusPill` (StatusPill.js):** 
    *   *Purpose:* A compact header badge showing colony age, temperature, and condition.
    *   *Used in:* `VueGlobale.js`, `InterventionScreen.js`.
*   **`Sparkline` (Sparkline.js) & `MiniBarChart` (MiniBarChart.js):** 
    *   *Purpose:* SVG-based mini-charts for visualizing sensor history trends inside `SensorCard`s.
*   **`MetricTile` (MetricTile.js) & `ViewTransition` (ViewTransition.js):** 
    *   *Purpose:* UI utilities for displaying small metrics and handling shared element transitions on Native/Web.

## 4. State Management and Data Layer

### Real-Time Data (MQTT)
*   **`MqttContext` (MqttContext.js):** Manages a global WebSocket connection to an MQTT broker. Listens to batch payloads from hive sensor nodes, parses timestamps, applies prediction logic (e.g., Swarming, Missing Queen), and stores the latest telemetry in its state.
*   **`HiveDataContext` (HiveDataContext.js):** Wraps `MqttContext` to transform the raw MQTT data into a structured UI-friendly format (e.g., formatting values to strings with units like "°C" or "%", maintaining arrays for sparklines). 

### REST API
*   REST calls are made directly within screens using `fetch()` pointing to `BASE_URL` defined in `src/api.js`.
*   Endpoints utilized:
    *   `/ruchers` (GET, POST, DELETE)
    *   `/ruchers/:id` (GET, DELETE)
    *   `/ruches/overview` (GET)
    *   `/ruches` (POST)
    *   Intervention endpoints are managed inside `InterventionFormModal` / `InterventionsView`.

## 5. Design System

The application strictly enforces a centralized design system located in `src/theme.js`.

**Colors:**
*   `primary`: `#00FF88` (Vibrant green for active elements)
*   `secondary`: `#1a1a1a` (Dark slate for contrast)
*   `background`: `#fcfbf9` / `#F5F5F5` (Off-white backgrounds)
*   `surface`: `#ffffff` (White for cards)
*   `brandTertiary` / `brandForest`: `#795548` / `#32573f` (Earthy, apiary-themed accents)
*   `error`: `#F44336` / `#E64A19` (For alerts and destructive actions)

**Typography:**
*   Uses `expo-google-fonts/dm-sans`.
*   `FontFamily.body`: `'DMSans_400Regular'`
*   `FontFamily.bold`: `'DMSans_700Bold'`

**Layout & Spacing:**
*   Utilizes a Bento Grid aesthetic.
*   Heavy use of large border radii (`Radius.md: 16`, `Radius.lg: 24`, `Radius.full: 9999`).
*   Generous padding and gaps (`Spacing.sm: 8`, `Spacing.md: 16`, `Spacing.lg: 24`).
*   Designed for "glove-friendly" interactions with large touch targets.

## 6. Incomplete or Placeholder Sections

1.  **MQTT Broker URL Hardcoding:** 
    *   The `MqttContext.js` currently connects to a hardcoded local IP: `ws://172.20.10.11:9001/mqtt`. This must be updated to an environment variable or configuration file before production deployment.
2.  **API Base URL Hardcoding:** 
    *   `src/api.js` defines `BASE_URL = 'http://localhost:3000/api'`. This works for simulators but will fail on physical devices unless replaced with a network IP or production domain.
3.  **Dummy Data Fallbacks:** 
    *   In `VueGlobale.js` and `InterventionScreen.js`, the `CREATION_DATE` used to calculate colony age is a hardcoded constant (`'22-04-2024'`). This should be dynamically fetched from the specific Hive/Ruche object data.
    *   The `StatusPill` component is fed static placeholders like `temp="18°C"` and `condition="Ciel dégagé"` in some screens, rather than using live Open-Meteo data or MQTT temperature data.
    *   In `WeatherCard.js`, the fallback image is a static Unsplash URL (`https://images.unsplash.com/photo-1524661135...`).
4.  **Production Card (`ProductionCard.js`):** 
    *   While the component exists and is referenced in `RuchesOverview.js`, its backend endpoints or real data integration might be incomplete or stubbed, requiring verification against the REST API schema.
5.  **`Sparkline` Dummy Rendering:**
    *   If `points` are missing or less than 2, `Sparkline.js` renders a placeholder animated-like bezier curve rather than an empty state.
6.  **Performance Optimization on BentoGrid:** 
    *   As the number of hives grows, the constant re-rendering from incoming MQTT bursts may impact performance on the dashboard. Memoization (`React.memo`) is recommended for the sensor cards and grids.
