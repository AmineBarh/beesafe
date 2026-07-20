# Rapport Technique — Passerelle LoRa/WiFi/MQTT (Gateway)

**Projet** : BeeSafe — Système de surveillance connectée de ruches  
**Module** : Firmware Passerelle ESP32 (LoRa → WiFi → MQTT/HTTP)  
**Auteur** : Mohamed Amine Barhoumi  
**Établissement** : ESIEA Paris  
**Date** : Juillet 2026  

---

## Table des matières

1. [Introduction](#1-introduction)
2. [Rôle de la passerelle dans l'architecture BeeSafe](#2-rôle-de-la-passerelle-dans-larchitecture-beesafe)
3. [Environnement de développement — PlatformIO](#3-environnement-de-développement--platformio)
4. [Matériel et configuration physique](#4-matériel-et-configuration-physique)
5. [Protocole de communication LoRa](#5-protocole-de-communication-lora)
6. [Structures de données binaires](#6-structures-de-données-binaires)
7. [Mécanisme de vérification d'intégrité — Checksum XOR](#7-mécanisme-de-vérification-dintégrité--checksum-xor)
8. [Séquence de démarrage (Setup)](#8-séquence-de-démarrage-setup)
9. [Boucle principale (Loop)](#9-boucle-principale-loop)
10. [Publication duale MQTT + HTTP](#10-publication-duale-mqtt--http)
11. [Reconnexion automatique WiFi et MQTT](#11-reconnexion-automatique-wifi-et-mqtt)
12. [Synchronisation NTP et horodatage absolu](#12-synchronisation-ntp-et-horodatage-absolu)
13. [Intégration Home Assistant](#13-intégration-home-assistant)
14. [Diagnostics et statistiques en série](#14-diagnostics-et-statistiques-en-série)
15. [Problèmes rencontrés et solutions](#15-problèmes-rencontrés-et-solutions)
16. [Perspectives d'évolution](#16-perspectives-dévolution)
17. [Conclusion](#17-conclusion)

---

## 1. Introduction

Ce rapport présente la conception et l'implémentation du firmware de la **passerelle BeeSafe**, un composant ESP32 qui joue le rôle de pont entre le réseau radio LoRa des nœuds capteurs et l'infrastructure cloud du système (broker MQTT, backend Node.js, Home Assistant).

Contrairement aux nœuds capteurs qui sont optimisés pour la sobriété énergétique (veille profonde entre deux transmissions), la passerelle est un équipement **toujours actif** — branchée au secteur — dont la priorité est la **fiabilité de réception** et la transmission quasi-instantanée des données vers le backend.

---

## 2. Rôle de la passerelle dans l'architecture BeeSafe

La passerelle occupe une position centrale dans la chaîne de transmission :

```
┌────────────────────────────────┐
│    Nœud Capteur (ESP32)        │
│    • Température, Humidité, Poids │
│    • Prédiction IA embarquée   │
│    • Transmission LoRa 433 MHz │
└─────────────────┬──────────────┘
                  │
            Radio LoRa
            433 MHz
            SF7, BW125
            Pack. binaire 88 bytes
                  │
┌─────────────────▼──────────────┐
│    PASSERELLE (ce firmware)    │
│    • Réception LoRa            │
│    • Validation checksum XOR   │
│    • Décodage binaire → JSON   │
│    • Horodatage NTP            │
│    • Publication MQTT + HTTP   │
└─────┬──────────────┬───────────┘
      │              │
 MQTT/WiFi      HTTP/WiFi
      │              │
┌─────▼──────┐ ┌─────▼───────────┐
│ Mosquitto  │ │ Backend Node.js │
│ (Broker)   │ │ (POST /ingest)  │
└─────┬──────┘ └─────────────────┘
      │
┌─────▼─────────────┐
│ Home Assistant    │
│ (domotique)       │
└───────────────────┘
```

La passerelle remplit cinq responsabilités distinctes :

1. **Réception radio** : écoute en continu sur 433 MHz, mode réception passive
2. **Validation** : vérification de taille de paquet et de checksum XOR avant tout traitement
3. **Traduction de format** : conversion du payload binaire compact (économie radio) en JSON lisible (standard cloud)
4. **Horodatage** : application d'un timestamp NTP absolu pour corriger les timestamps relatifs des capteurs
5. **Diffusion duale** : publication simultanée sur MQTT (pour Home Assistant) et HTTP (pour le backend BeeSafe)

---

## 3. Environnement de développement — PlatformIO

Le firmware est développé avec **PlatformIO** (extension VS Code), qui remplace l'IDE Arduino classique pour les projets embarqués professionnels.

```ini
; gateway/platformio.ini
[env:esp32dev]
platform  = espressif32
board     = esp32dev
framework = arduino

lib_deps =
    sandeepmistry/LoRa @ ^0.8.0
    knolleary/PubSubClient @ ^2.8
    bblanchon/ArduinoJson @ ^7.0.0
```

**Avantages de PlatformIO pour ce projet :**

- **Gestion des dépendances déclarative** : les bibliothèques sont téléchargées et épinglées à la version exacte dans `platformio.ini`
- **Build reproductible** : n'importe quel développeur peut compiler avec `pio run` sans installer manuellement les bibliothèques
- **Monitor intégré** : `pio device monitor` ouvre un terminal série avec baudrate auto-configuré
- **Multi-environnement** : on peut définir des profils `[env:debug]` et `[env:production]` avec des flags de compilation différents

**Bibliothèques utilisées :**

| Bibliothèque | Version | Rôle |
|---|---|---|
| `sandeepmistry/LoRa` | ^0.8.0 | Driver SX1276 (module LoRa SPI) |
| `knolleary/PubSubClient` | ^2.8 | Client MQTT léger pour Arduino |
| `bblanchon/ArduinoJson` | ^7.0.0 | Sérialisation JSON efficace en mémoire limitée |

---

## 4. Matériel et configuration physique

### 4.1 Module ESP32 + LoRa

La passerelle repose sur un ESP32 couplé à un module radio **SX1276** connecté via bus SPI. Le bus SPI est initialisé manuellement pour éviter les conflits avec le bus SPI par défaut de l'ESP32 :

```cpp
#define LORA_SCK   5    // SPI Clock
#define LORA_MISO  19   // SPI MISO (Master In Slave Out)
#define LORA_MOSI  27   // SPI MOSI (Master Out Slave In)
#define LORA_SS    18   // Chip Select (NSS)
#define LORA_RST   23   // Reset matériel
#define LORA_DIO0  26   // Interruption "packet done"

#define LED_PIN    4    // LED de feedback (réception paquet)
```

La broche `DIO0` est l'interruption matérielle qui signale au processeur qu'un nouveau paquet a été reçu. La bibliothèque `sandeepmistry/LoRa` gère cette interruption en interne via `LoRa.parsePacket()`, qui retourne la taille du paquet disponible (0 si rien reçu).

### 4.2 LED de feedback

La broche `GPIO4` pilote une LED utilisée comme indicateur visuel :
- **Clignotement rapide (200 ms)** au démarrage en cas d'échec critique LoRa (mode panique)
- **Impulsion HIGH/LOW** à chaque paquet reçu et validé

Ce retour visuel est indispensable en déploiement terrain pour diagnostiquer si la passerelle reçoit bien les transmissions des nœuds, sans avoir besoin de brancher un ordinateur.

---

## 5. Protocole de communication LoRa

### 5.1 Paramètres radio

```
Fréquence        : 433 MHz (bande ISM, libre de licence en Europe)
Spreading Factor : SF7
Bandwidth        : 125 kHz
Coding Rate      : 4/5
CRC matériel     : activé
```

### 5.2 Justification des paramètres

**Fréquence 433 MHz** : La bande 433 MHz a été choisie plutôt que 868 MHz (standard LoRaWAN européen) pour sa **meilleure pénétration des matériaux** (bois des ruches, végétation dense du rucher) et sa plus grande longueur d'onde, favorisant la diffraction autour des obstacles naturels.

**Spreading Factor SF7** : Un facteur d'étalement élevé (SF12) améliore la sensibilité radio mais réduit le débit à 0,3 kbps et allonge le Time on Air jusqu'à plusieurs secondes. SF7 offre un débit de **5,5 kbps** et un Time on Air d'environ **140 ms** pour un paquet de 88 bytes — suffisant pour une portée de 1 à 2 km en milieu rural avec une sensibilité de -123 dBm.

**Coding Rate 4/5** : Ajoute 1 bit de redondance pour 4 bits de données (overhead 25%), permettant la correction des erreurs de bit aléatoires liées aux interférences radio. Il complète le **CRC matériel** du chip SX1276 et le **checksum XOR logiciel**.

**Double protection CRC + Checksum** : Le CRC matériel LoRa est appliqué au niveau radio et peut rejeter des paquets corrompus avant même qu'ils atteignent le firmware. Le checksum XOR applicatif offre une deuxième couche de validation sur le payload déjà reçu.

---

## 6. Structures de données binaires

Le protocole de communication entre les nœuds et la passerelle est entièrement **binaire et compact**. Ce choix est délibéré : un payload JSON équivalent occuperait plusieurs centaines d'octets là où la représentation binaire n'en occupe que 88.

### 6.1 Structure `Measurement` (une mesure)

```cpp
struct Measurement {
  uint32_t timestamp;   // 4 bytes : horloge relative du nœud (ms depuis démarrage)
  int16_t  temperature; // 2 bytes : température × 10 (ex: 345 = 34.5°C)
  uint16_t humidity;    // 2 bytes : humidité × 10   (ex: 652 = 65.2%)
  uint32_t weight;      // 4 bytes : poids en grammes (ex: 32500 = 32.5 kg)
  uint16_t audioLevel;  // 2 bytes : code prédiction IA (0-4)
} __attribute__((packed)); // 14 bytes total (pas de padding)
```

L'attribut `__attribute__((packed))` est critique : sans lui, le compilateur GCC insère du **padding** entre les champs pour aligner les structures en mémoire, ce qui modifie la taille réelle de la structure. Les deux côtés (nœud capteur et passerelle) doivent partager exactement la même disposition mémoire.

**Encodage en virgule fixe** : Les valeurs flottantes (température, humidité) sont encodées en entiers multipliés par 10, évitant l'utilisation du type `float` (4 bytes, précision excessive) et les problèmes de représentation IEEE 754 sur des microcontrôleurs sans FPU hardware.

### 6.2 Structure `BatchPayload` (un batch complet)

```cpp
struct BatchPayload {
  uint16_t    nodeId;     // 2 bytes : identifiant du nœud capteur
  uint8_t     count;      // 1 byte  : nombre de mesures dans ce batch (1-6)
  Measurement data[6];    // 84 bytes: jusqu'à 6 mesures (6 × 14 bytes)
  uint8_t     checksum;   // 1 byte  : XOR de tous les bytes précédents
} __attribute__((packed)); // 88 bytes total
```

**Carte mémoire du paquet (88 bytes) :**

```
Offset  Taille  Champ
------  ------  -----
0       2       nodeId
2       1       count
3       14      data[0] (Measurement #1)
17      14      data[1] (Measurement #2)
31      14      data[2] (Measurement #3)
45      14      data[3] (Measurement #4)
59      14      data[4] (Measurement #5)
73      14      data[5] (Measurement #6)
87      1       checksum
```

La validation de taille exacte (`packetSize == sizeof(BatchPayload)`) est la première ligne de défense : tout paquet d'une taille différente est immédiatement rejeté sans traitement.

---

## 7. Mécanisme de vérification d'intégrité — Checksum XOR

### 7.1 Principe

Le checksum XOR est calculé sur les 87 premiers octets du paquet (tous sauf le dernier byte qui contient le checksum lui-même) :

```cpp
uint8_t calculateChecksum(uint8_t *data, size_t len) {
  uint8_t checksum = 0;
  for (size_t i = 0; i < len; i++) {
    checksum ^= data[i];  // XOR cumulé
  }
  return checksum;
}
```

**Exemple concret :**
```
données  = [0x12, 0x34, 0x56, 0x78]
checksum = 0x12 ^ 0x34 = 0x26
         0x26 ^ 0x56 = 0x70
         0x70 ^ 0x78 = 0x08
→ checksum transmis : 0x08

Côté passerelle : recalcule 0x08, compare avec le byte reçu
→ Si égaux    : données intègres ✓
→ Si différents : corruption détectée, paquet rejeté ✗
```

### 7.2 Limites et justification

| Propriété | Valeur |
|---|---|
| Coût calcul | Très faible (XOR = opération la plus rapide sur CPU) |
| Détection erreur 1 bit | 100% garantie |
| Détection erreur 2 bits | Non garantie (peut s'annuler) |
| Overhead | 1 byte sur 88 (1,1%) |

Pour un système de surveillance agricole, la détection des erreurs 1 bit est suffisante. Les erreurs non détectées (2+ bits simultanés) sont statistiquement rares en conditions normales LoRa, et le CRC matériel du SX1276 (CRC-16 CCITT) constitue une première barrière plus robuste.

### 7.3 Traitement des paquets invalides

Si le checksum ne correspond pas :
1. Le compteur `packetsFailed` est incrémenté
2. Les deux checksums (reçu et calculé) sont affichés sur le port série pour diagnostic
3. Le batch est entièrement ignoré — aucune publication MQTT ou HTTP n'est effectuée
4. La LED ne s'allume pas (seuls les paquets valides allument la LED)

---

## 8. Séquence de démarrage (Setup)

La fonction `setup()` exécute les initialisations dans un ordre précis dictant des dépendances fonctionnelles :

```
1. Serial.begin(115200)
       ↓
2. pinMode(LED_PIN) → LED éteinte
       ↓
3. connectWiFi()
   ↓ MAX 10 secondes (20 × 500 ms)
   → En cas d'échec : poursuite sans WiFi
       ↓
4. mqttClient.setServer() + setBufferSize(2048)
   → Buffer agrandi pour accommoder les payloads JSON jusqu'à 2 Ko
       ↓
5. connectMQTT()
   → Publication du topic status "online" (retained=true)
       ↓
6. configTzTime() → Synchronisation NTP
   Pool : pool.ntp.org + time.nist.gov
   Fuseau : CET-1CEST (Europe/Paris)
   ↓ MAX 5 secondes (10 × 500 ms)
       ↓
7. SPI.begin(LORA_SCK, LORA_MISO, LORA_MOSI, LORA_SS)
       ↓
8. LoRa.begin(LORA_FREQUENCY)
   → En cas d'ÉCHEC FATAL : boucle infinie clignotement LED (mode panique)
       ↓
9. Configuration LoRa :
   - setSpreadingFactor(7)
   - setSignalBandwidth(125E3)
   - setCodingRate4(5)
   - enableCrc()
       ↓
10. LoRa.receive() → Mode réception continue
        ↓
[GATEWAY OPÉRATIONNELLE]
```

**Point critique : échec LoRa = erreur fatale.** Si le module LoRa ne répond pas au démarrage (mauvais câblage SPI, module absent ou défaillant), le firmware entre dans une boucle infinie qui fait clignoter la LED toutes les 200 ms. Ce comportement est intentionnel : une passerelle sans LoRa n'a aucune utilité, et le clignotement rapide est immédiatement identifiable par l'opérateur.

L'échec WiFi ou MQTT est en revanche **non fatal** : la passerelle continue d'écouter les transmissions LoRa et affiche les diagnostics sur le port série, dans l'espoir que la connectivité réseau soit rétablie lors du prochain cycle de la boucle principale.

---

## 9. Boucle principale (Loop)

La boucle `loop()` s'exécute en continu et exécute quatre tâches en pseudo-parallélisme coopératif :

```
loop() {

  ┌─────────────────────────────────────────────┐
  │ 1. Watchdog WiFi (toutes les 30 secondes)   │
  │    millis() - lastWifiCheck > 30 000 ms     │
  │    → Si déconnecté : connectWiFi()          │
  └─────────────────────────────────────────────┘

  ┌─────────────────────────────────────────────┐
  │ 2. Keepalive MQTT                           │
  │    mqttClient.loop()                        │
  │    → Traite les messages entrants           │
  │    → Envoie les pings de keepalive          │
  └─────────────────────────────────────────────┘

  ┌─────────────────────────────────────────────┐
  │ 3. Réception LoRa (non-bloquant)            │
  │    LoRa.parsePacket()                       │
  │    → 0 : rien reçu, continuer              │
  │    → N : paquet de N bytes disponible      │
  │           ↓                                │
  │       Validation taille == 88              │
  │           ↓                                │
  │       Lecture dans BatchPayload            │
  │           ↓                                │
  │       Checksum XOR                         │
  │           ↓                                │
  │       publishBatch() → MQTT + HTTP         │
  └─────────────────────────────────────────────┘

  ┌─────────────────────────────────────────────┐
  │ 4. Rapport statistiques (toutes les 60 s)  │
  │    millis() - lastStatusPrint > 60 000 ms  │
  │    → batchs reçus / échoués / uptime       │
  │    → état WiFi (RSSI) + état MQTT          │
  └─────────────────────────────────────────────┘

  delay(10);  ← Cède 10 ms au scheduler FreeRTOS
}
```

L'appel `LoRa.parsePacket()` est **non-bloquant** : si rien n'est reçu, il retourne immédiatement 0. Le `delay(10)` en fin de boucle cède du temps CPU au noyau FreeRTOS embarqué dans l'ESP32 (WiFi stack, TCP/IP).

---

## 10. Publication duale MQTT + HTTP

Quand un batch valide est reçu, la passerelle le publie systématiquement via **deux canaux** indépendants.

### 10.1 Publication MQTT (`publishBatch`)

La publication MQTT est effectuée sur une arborescence de topics structurée :

```
ruche/node/{nodeId}/batch        ← JSON complet du batch (consommé par le backend)
ruche/node/{nodeId}/temperature  ← dernière valeur scalaire
ruche/node/{nodeId}/humidity     ← dernière valeur scalaire
ruche/node/{nodeId}/weight       ← dernière valeur scalaire
ruche/node/{nodeId}/prediction   ← libellé de la prédiction IA
ruche/node/{nodeId}/rssi         ← qualité signal LoRa
ruche/node/{nodeId}/snr          ← rapport signal/bruit
ruche/gateway/status             ← "online" (retained)
```

Les topics scalaires sont publiés en plus du batch complet pour **compatibilité native avec Home Assistant**, qui fonctionne mieux avec des topics simples qu'avec du JSON à parser en template.

**Mapping des prédictions IA :**

| Code | Libellé MQTT |
|---|---|
| 0 | `Normal` |
| 1 | `Missing Queen` |
| 2 | `Hatching` |
| 3 | `Pre-Swarm` |
| 4 | `Swarm` |

### 10.2 Publication HTTP (`sendHttpBatch`)

En parallèle du MQTT, la même donnée est envoyée via `POST` HTTP vers le backend BeeSafe :

```
POST http://{BACKEND_HOST}:{BACKEND_PORT}/api/ingest
Content-Type: application/json
x-api-key: {INGEST_API_KEY}

{
  "node_id": 1,
  "rssi": -85,
  "snr": 7.5,
  "count": 6,
  "received_at": 3600,
  "received_time": "14:30:00",
  "measurements": [
    {
      "timestamp_node": 3590,
      "timestamp_abs": "14:29:50",
      "temperature": 34.5,
      "humidity": 65.2,
      "weight": 32500,
      "prediction": 0
    }
  ]
}
```

Le timeout HTTP est fixé à **5 secondes** pour éviter un blocage TCP qui paralyserait la boucle principale lors d'un backend inaccessible.

### 10.3 Logique de fallback

```
Batch valide reçu
       ↓
┌──────────────────┐
│ MQTT connecté ?  │
│ → OUI : publish  │  ← Topics batch + scalaires + Home Assistant
│ → NON : skip     │  ← Log d'avertissement
└──────────────────┘
       ↓ (toujours)
┌──────────────────┐
│ WiFi connecté ?  │
│ → OUI : HTTP POST│  ← Vers backend Node.js
│ → NON : skip     │  ← Log d'avertissement
└──────────────────┘
```

Si le broker MQTT est temporairement hors ligne, le backend reçoit quand même les données via HTTP, et vice versa.

---

## 11. Reconnexion automatique WiFi et MQTT

### 11.1 Watchdog WiFi

La reconnexion WiFi est pollée toutes les `WIFI_RECONNECT_INTERVAL` ms (typiquement 30 secondes) :

```cpp
if (millis() - lastWifiCheck > WIFI_RECONNECT_INTERVAL) {
  lastWifiCheck = millis();
  if (WiFi.status() != WL_CONNECTED) {
    connectWiFi();
  }
}
```

`connectWiFi()` vérifie d'abord si la connexion est déjà active (condition de sortie rapide) avant de tenter un `WiFi.begin()`. La tentative est limitée à 20 essais (10 secondes maximum).

### 11.2 Keepalive MQTT

`mqttClient.loop()` est appelé à chaque itération de boucle. Cette fonction interne de PubSubClient gère le keepalive MQTT (envoi de pings au broker). Sans cet appel, le broker détecterait la passerelle comme déconnectée après le timeout keepalive.

**Note sur la reconnexion MQTT** : le code contient un bloc de reconnexion MQTT automatique **commenté intentionnellement** :

```cpp
/*
if (millis() - lastMqttCheck > MQTT_RECONNECT_INTERVAL) {
    lastMqttCheck = millis();
    if (WiFi.status() == WL_CONNECTED && !mqttClient.connected()) {
        connectMQTT();
    }
}
*/
```

Cette désactivation est une décision pragmatique : dans certaines versions de PubSubClient, une reconnexion MQTT trop fréquente peut provoquer des fuites mémoire sur ESP32 lors de sessions longues. Le keepalive `mqttClient.loop()` suffit généralement à maintenir la connexion active sur un réseau local stable.

---

## 12. Synchronisation NTP et horodatage absolu

### 12.1 Problématique des timestamps relatifs

Les nœuds capteurs n'ont pas de module RTC et n'ont pas accès au réseau. Leurs timestamps sont des valeurs **relatives en millisecondes depuis le démarrage** (`millis()`). Transmis tels quels, ces timestamps seraient inutilisables pour l'horodatage absolu des mesures en base de données.

### 12.2 Solution : NTP à la passerelle

```cpp
configTzTime(
  "CET-1CEST,M3.5.0,M10.5.0/3",  // Fuseau Europe/Paris avec heure été
  "pool.ntp.org",                   // Pool NTP principal
  "time.nist.gov"                   // Serveur de secours
);
```

### 12.3 Reconstruction des timestamps absolus

Pour reconstruire le timestamp absolu de chaque mesure dans un batch :

```
Raisonnement :
- Le batch est reçu à l'instant T_now (heure NTP absolue)
- La dernière mesure du batch a le timestamp relatif T_last
- La mesure i a le timestamp relatif T_i
- Le décalage de la mesure i par rapport à la réception = T_last - T_i

Donc : T_abs(i) = T_now - (T_last - T_i)
```

Ce calcul permet de reconstituer des timestamps absolus **cohérents** pour toutes les mesures du batch, sans que les nœuds capteurs n'aient besoin de connaître l'heure absolue.

> **Note** : Le backend Node.js horodate indépendamment à la réception MQTT et reste la référence d'horodatage finale pour la base de données.

---

## 13. Intégration Home Assistant

### 13.1 Configuration YAML

Le fichier `gateway/HomeAssistant.yaml` définit des entités de type `sensor` qui s'abonnent aux topics MQTT scalaires publiés par la passerelle :

```yaml
mqtt:
  sensor:
    - name: "BeeSafe Node 1 - Température"
      state_topic: "ruche/node/1/temperature"
      unit_of_measurement: "°C"
      device_class: temperature

    - name: "BeeSafe Node 1 - Humidité"
      state_topic: "ruche/node/1/humidity"
      unit_of_measurement: "%"
      device_class: humidity

    - name: "BeeSafe Node 1 - Poids"
      state_topic: "ruche/node/1/weight"
      unit_of_measurement: "g"

    - name: "BeeSafe Node 1 - Prédiction IA"
      state_topic: "ruche/node/1/prediction"

    - name: "BeeSafe Node 1 - RSSI LoRa"
      state_topic: "ruche/node/1/rssi"
      unit_of_measurement: "dBm"
      device_class: signal_strength
```

### 13.2 Intérêt de l'intégration Home Assistant

Home Assistant offre des fonctionnalités complémentaires à l'application mobile BeeSafe :

- **Automatisations** : déclencher une alerte vocale quand la température dépasse 38°C
- **Historique long terme** : enregistrement indépendant dans sa propre base de données (SQLite ou InfluxDB)
- **Tableaux de bord** : visualisation sur des écrans d'affichage fixés dans le local apicole
- **Intégrations tierces** : connexion avec des systèmes de chauffage, éclairage, sécurité de la salle d'extraction

---

## 14. Diagnostics et statistiques en série

La passerelle fournit un diagnostic très détaillé via le port série (115 200 bauds) :

**À chaque paquet reçu :**
```
>>> Paquet reçu ! Taille: 88 bytes (attendu: 88)
    RSSI: -72 dBm, SNR: 8.25 dB

===============================================
   BATCH #42 REÇU !
===============================================

Qualité signal:
   RSSI: -72 dBm (Bon)
   SNR:  8.25 dB
   Taille: 88 bytes

Batch info:
   Node ID       : 1
   Nombre mesures: 6
   Checksum      : 0xA4 OK
   Reçu à        : 14:32:10 (14530s uptime)

Données capteurs (6 mesures avec timestamps absolus):
   #  | Temps Node | Temps Absolu | Temp   | Humid | Poids | Audio
   1  | 3560s      | 14:31:40     | 34.5°C | 65.2% | 32500g | 0
   2  | 3565s      | 14:31:45     | 34.6°C | 65.1% | 32500g | 0
   ...
```

**Toutes les 60 secondes :**
```
==================================================
STATISTIQUES GATEWAY
==================================================
Batchs reçus   : 42
Paquets échoués: 0
Uptime         : 242 min
WiFi           : Connecté (RSSI: -48 dBm)
MQTT           : Connecté
==================================================
```

Ces statistiques permettent de calculer en temps réel le **taux de réception** (`packetsReceived / (packetsReceived + packetsFailed)`) et d'évaluer la qualité de la liaison LoRa entre les nœuds et la passerelle.

---

## 15. Problèmes rencontrés et solutions

### 15.1 Blocage TCP lors des appels HTTP

**Problème** : La bibliothèque `HTTPClient` de l'ESP32 utilise par défaut un timeout TCP de 15 secondes. Lorsque le backend était inaccessible (en cours de redémarrage Docker), chaque appel `sendHttpBatch()` bloquait la boucle principale pendant 15 secondes, pendant lesquelles aucun paquet LoRa ne pouvait être reçu.

**Solution** : Deux ajustements complémentaires :
1. `wifiClient.setTimeout(3)` au démarrage (timeout TCP de 3 secondes)
2. `http.setTimeout(5000)` dans `sendHttpBatch()` (timeout HTTP de 5 secondes)

Avec ces paramètres, un backend inaccessible ne provoque plus qu'un blocage maximum de 5 secondes.

### 15.2 Buffer MQTT trop petit

**Problème** : PubSubClient utilise par défaut un buffer de 256 bytes. Le JSON d'un batch complet (6 mesures avec timestamps, RSSI, SNR) dépasse facilement 500 bytes. Les publications échouaient silencieusement sans message d'erreur.

**Solution** : `mqttClient.setBufferSize(2048)` dimensionne le buffer interne à 2 Ko, suffisant pour les payloads JSON les plus volumineux.

### 15.3 Padding des structures C++

**Problème** : Sans `__attribute__((packed))`, GCC insère du padding pour aligner les champs sur des frontières de 4 bytes. `sizeof(Measurement)` valait 16 bytes (avec padding) au lieu de 14 bytes. Le nœud capteur transmettait 84 bytes (6 × 14) mais la passerelle attendait 96 bytes (6 × 16), provoquant une validation de taille échouée systématique.

**Solution** : Ajout de `__attribute__((packed))` sur les deux structures dans les **deux firmwares** (nœud et passerelle). La taille effective est passée à 88 bytes (`sizeof(BatchPayload)`), cohérente entre les deux extrémités de la liaison.

### 15.4 NTP non synchronisé au démarrage rapide

**Problème** : Si un paquet LoRa arrive dans les premières secondes après le démarrage, avant que NTP soit synchronisé, `time(nullptr)` retourne une valeur proche de 0 (epoch Unix), produisant des timestamps aberrants (année 1970).

**Solution** : Une boucle d'attente NTP avec timeout de 5 secondes est implémentée dans `setup()`. Si NTP n'est pas disponible dans ce délai, le firmware continue avec des timestamps relatifs et un message d'avertissement sur le port série. Le backend Node.js reste la référence d'horodatage fiable.

---

## 16. Perspectives d'évolution

### 16.1 Support multi-gateway

Le système actuel suppose une seule passerelle. Pour couvrir de grands ruchers (rayon > 2 km), plusieurs passerelles pourraient être déployées. Le backend devrait alors dédupliquer les batches en se basant sur `(node_id, timestamp_nœud)` pour éviter les doublons si deux passerelles reçoivent le même paquet.

### 16.2 OTA (Over-the-Air Updates)

Aujourd'hui, la mise à jour du firmware nécessite un branchement USB. L'intégration d'ArduinoOTA ou de l'OTA via MQTT permettrait de mettre à jour la passerelle à distance — critique si elle est installée dans un endroit peu accessible.

### 16.3 Mise en file d'attente locale

Si la connexion WiFi est perdue, les batches LoRa reçus pendant l'interruption sont perdus. L'ajout d'une file d'attente en SPIFFS (mémoire flash interne de l'ESP32) permettrait de stocker les batches non-transmis et de les rejouer à la reconnexion.

### 16.4 Chiffrement du lien radio

La transmission LoRa est actuellement en clair. N'importe quel dispositif écoutant sur 433 MHz avec les mêmes paramètres peut intercepter les paquets. L'ajout d'un chiffrement **AES-128** protégerait les données agricoles de l'écoute passive.

### 16.5 Migration vers LoRaWAN

À terme, migrer vers **LoRaWAN** (The Things Network ou serveur ChirpStack privé) offrirait : gestion de la mobilité, chiffrement AES-128 intégré, acquittement des paquets (QoS), et élimination de la passerelle WiFi custom remplacée par une gateway LoRaWAN standard.

---

## 17. Conclusion

La passerelle BeeSafe remplit efficacement son rôle de pont entre le réseau radio contraignant (LoRa 433 MHz, paquets binaires compacts) et l'infrastructure cloud standard (MQTT, HTTP, JSON). Les problèmes rencontrés — blocages TCP, padding C++, NTP tardif, buffer MQTT insuffisant — illustrent les difficultés typiques de l'embarqué réseau : des détails d'implémentation qui n'existent pas dans le développement logiciel classique mais qui sont critiques en environnement de production.

La **publication duale MQTT + HTTP** est la décision architecturale la plus significative : elle garantit que les données atteignent le backend BeeSafe (via HTTP direct) et Home Assistant (via MQTT) de manière indépendante, sans point de défaillance unique entre les deux systèmes.

Le firmware est aujourd'hui stable en production continue (sessions de plusieurs jours sans redémarrage), avec un taux de réception de paquets valides supérieur à 98% en conditions normales.

---

*Document généré dans le cadre du stage de 4ème année — ESIEA Paris, 2026.*
