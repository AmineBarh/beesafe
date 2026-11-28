# BeeTrack – Node-Sensor

### Vue d'ensemble

Firmware ESP32 qui lit l'audio (ICS-43434) et l'environnement (BME680), exécute MFCC + TensorFlow Lite Micro pour classer l'état de la ruche, puis envoie les mesures via LoRa vers la gateway.

### Table des matières

- [Vue d'ensemble](#vue-densemble)
- [Démarrage rapide](#démarrage-rapide)
- [Matériel requis](#matériel-requis)
- [Câblage (pins)](#câblage-pins)
- [Fichiers clés](#fichiers-clés)
- [Configuration](#configuration)
- [Configuration et Flash du Node Sensor](#configuration-et-flash-du-node-sensor)
- [Vérifier dans le Serial Monitor](#vérifier-dans-le-serial-monitor)
- [PlatformIO](#platformio)
- [Cycle d'exécution](#cycle-dexécution)
- [Prédictions (indices → libellés)](#prédictions-indices--libellés)
- [Format des données (LoRa)](#format-des-données-lora)

### Démarrage rapide

- **Prérequis** : VS Code + extension PlatformIO.

### Matériel requis

| Composant              | Référence              | Qté | Remarques                                |
|------------------------|------------------------|-----|------------------------------------------|
| Microcontrôleur        | ESP32 DevKit v1        | 1   | Nœud capteur principal                   |
| Microphone I2S         | ICS-43434              | 1   | Numérique, canal mono                    |
| Capteur env.           | BME680                 | 1   | Température, humidité          |
| Module LoRa            | RA-02 / SX1278 433 MHz | 1   | Compatible SPI (HSPI)                    |
| Alimentation           | USB 5V ou batterie     | 1   | 3.3V régulé pour les capteurs            |

### Câblage (pins)

ESP32 DevKit v1 → Capteurs et LoRa (référence `src/config.h`)

- ICS-43434
	- **BCLK** (`I2S_SCK`) → GPIO 32
	- **WS/LRCLK** (`I2S_WS`) → GPIO 25
	- **DOUT** (`I2S_SD`) → GPIO 33
	- **L/R** select → GND (utilisation du canal gauche uniquement)
	- **VDD** → 3V3, GND → GND

- BME680 (I2C)
	- **SDA** (`BME_SDA`) → GPIO 21
	- **SCL** (`BME_SCL`) → GPIO 22
	- **VDD** → 3V3, GND → GND

- LoRa Ra-02 (SPI HSPI)
	- **SCK** (`LORA_SCK`) → GPIO 14
	- **MISO** (`LORA_MISO`) → GPIO 12
	- **MOSI** (`LORA_MOSI`) → GPIO 13
	- **NSS/CS** (`LORA_SS`) → GPIO 15
	- **RESET** (`LORA_RST`) → GPIO 2
	- **DIO0** (`LORA_DIO0`) → GPIO 4
	- **VDD** → 3V3, GND → GND


### Fichiers clés

- `src/main.cpp` — boucle de mesure + deep sleep + envoi LoRa
- `src/bee_classifier.{h,cpp}` — inférence MFCC + TFLM
- `src/sensors/*` — pilotes audio et BME680
- `src/power/sleep_manager.*` — gestion basse consommation
- `BeeTrack_model.h` — modèle embarqué (INT8, TFLM)

### Configuration

Les paramètres principaux se trouvent dans `src/config.h`.

### Configuration et Flash du Node Sensor

- Ouvrir VS Code et ouvrir le dossier `node-sensor`
- Connecter l'ESP32 Node Sensor via USB

- Dans VS Code, exécuter :
	```bash
	pio run -t upload -t monitor
	```

- **Important** : si erreur MD5 pendant l'upload, maintenir le bouton BOOT de l'ESP32

**Notes** : Si vous utilisez plusieurs node-sensor, veuillez modifier la ligne : 
```cpp
#define NODE_ID 1  // à modifier
```

2 Breadboards RED : Ruche 1
1 Breadboard WHITE AND 1 Breadboard BLUE : Ruche 3
2 Breadboards GREEN : Ruche 2


Puis refaites l’upload sur la carte.

- **Vérifier** dans le Serial Monitor

Ouvrez le Moniteur Série à 115200 bauds. Exemple conforme au firmware actuel :

```
|  WAKE #1  |  BUFFER 1/6  |
+-------------------------------------+

INIT  [BME680] [ICS43434] [AI-Model]
DATA  T=23.5°C H=45.2%
A=Detected: Pre-Swarm (Conf:78%)
SAVE  [RTC] buffer[1] @ 5s
WAIT  1/6 measurements

+-------------------------------------+
|  DeepSleep 5s  |  Next wake soon  |
+-------------------------------------+
```

Au 6e réveil, l’envoi LoRa est déclenché :

```
|  WAKE #6  |  BUFFER 6/6  |
+-------------------------------------+

INIT  [BME680] [ICS43434] [AI-Model]
DATA  T=23.6°C H=45.0%
A=Detected: Normal (Conf:91%)
SAVE  [RTC] buffer[6] @ 30s

TX    [LoRa] Sending 6 measurements...
	OK

+-------------------------------------+
|  DeepSleep 5s  |  Next wake soon  |
+-------------------------------------+
```

Points à contrôler :
- L’en-tête affiche `WAKE #N` et `BUFFER x/6`.
- La ligne `INIT` liste les modules initialisés entre crochets quand OK.
- `DATA` montre Température/Humidité; la ligne suivante affiche la prédiction: `A=Detected: <Label> (Conf:xx%)`.
- `SAVE` confirme l’écriture en RTC; `WAIT x/6` jusqu’au 6e réveil.
- Au 6e réveil: bloc `TX [LoRa] ...` suivi de `OK` (ou `FAIL`).

### PlatformIO

- `platformio.ini` configure la partition `huge_app.csv` et les dépendances (LoRa, Adafruit BME680, Unified Sensor) ainsi que les includes pour MFCC/TensorFlow.
- Vitesse upload/monitor: 115200 bauds.

### Cycle d'exécution

Le node-sensor fonctionne en cycles répétés avec deep sleep pour économiser l'énergie.

**Chaque réveil (toutes les 5 secondes) :**
1. Acquisition BME680 : température, humidité
2. Capture audio 1 seconde via ICS-43434
3. Calcul MFCC : extraction de 16 coefficients × 96 frames
4. Inférence TFLM : modèle IA prédit la classe (0–4) et retourne la confiance
5. Stockage en RTC memory : timestamp, température, humidité, indice de classe
6. Retour en deep sleep pour 5 secondes

**Toutes les 6 mesures (≈30 secondes) :**
- Assemblage d'un batch LoRa : 6 mesures + NODE_ID + checksum XOR
- Transmission vers la gateway @ 433 MHz (SF7, BW 125 kHz, CR 4/5)

**À la gateway :**
- Réception du batch LoRa et vérification du checksum
- Conversion de l'indice de classe en libellé (Normal, Missing Queen, Hatching, Pre-Swarm, Swarm)
- Publication MQTT vers Home Assistant

### Prédictions (indices → libellés)

- 0: Normal
- 1: Missing Queen
- 2: Hatching
- 3: Pre-Swarm
- 4: Swarm