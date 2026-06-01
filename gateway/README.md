# BeeTrack – Gateway

### **Vue d'ensemble**

Passerelle ESP32 qui reçoit les paquets LoRa des node-sensors, traduit l'indice de prédiction en libellé et publie sur MQTT. La stack Docker fournie démarre Home Assistant + Mosquitto.

### **Table des matières**

- [Vue d'ensemble](#vue-densemble)
- [Matériel requis](#matériel-requis)
- [Prérequis](#prérequis)
- [Installer Docker Desktop](#installer-docker-desktop)
- [Lancer l'Infrastructure Docker](#lancer-linfrastructure-docker)
- [Configuration et Flash du Gateway](#configuration-et-flash-du-gateway)
- [Pins](#pins)
- [Home Assistant](#home-assistant)
- [Chemins clés](#chemins-clés)
- [Topics MQTT (principaux)](#topics-mqtt-principaux)
- [Fonctionnement global](#fonctionnement-global)

### **Matériel requis**

| Composant            | Référence conseillée            | Qté | Remarques                            |
|----------------------|---------------------------------|-----|--------------------------------------|
| Carte ESP32          | ESP32 DevKit v1 (WROOM-32)      | 1   | Passerelle principale                |
| Module LoRa          | RA-02 / SX1278 433 MHz          | 1   | Compatible SPI (HSPI)                |
| Antenne 433 MHz      | SMA ou fil 433 MHz              | 1   | Longueur adaptée au 433 MHz          |
| Connexions           | Fils M-M               | ~8  | Connexions LoRa ↔ ESP32              |
| Alimentation         | USB pour ESP32               | 1   | Depuis PC          |
| Breadboard  | Plaque d'essai                  | 1   | Pour un montage propre et stable     |

### **Prérequis**

- **VS Code + extension PlatformIO**
- **Docker Desktop installé et démarré**
- **Git**

### **Installer Docker Desktop**

- Télécharger Docker Desktop (Windows/Mac) sur docker.com et l’installer.
- Lancer Docker Desktop et vérifier :
	```bash
	docker --version
	docker compose --version
	```


### Lancer l'Infrastructure Docker

- Ouvrir un terminal dans le dossier `gateway`

- Démarrer tous les services :
	```bash
	docker compose -f HomeAssistant.yaml up -d
	```

- Vérifier que les 2 conteneurs sont lancés :
	```bash
	docker ps
	```
   
   Vous devriez voir :
   - `homeassistant` (port 8123)
   - `mqtt` (ports 1883, 9001)

- Attendre 2-3 minutes que Home Assistant démarre complètement

### Configuration et Flash du Gateway

- Modifier `gateway/src/wifi_config.h` avec vos identifiants :
	```cpp
	#define WIFI_SSID "VotreSSID"
	#define WIFI_PASSWORD "VotreMotDePasse"
	#define MQTT_SERVER "192.168.1.100"  // IP de votre PC
	#define MQTT_PORT 1883
	#define MQTT_USER ""     // Vide
	#define MQTT_PASSWORD "" // Vide
	```

- Trouver l'IP de votre PC :
	- **Windows :** Ouvrir PowerShell et taper `ipconfig`, noter l'adresse IPv4
	- **Mac/Linux :** Terminal et taper `ifconfig` ou `ip addr`

- Connecter l'ESP32 Gateway via USB

- Dans VS Code, ouvrir le dossier `gateway` et exécuter :
	```bash
	pio run -t upload -t monitor
	```

- Verifier dans le Serial Monitor :
	```
	===============================================
	GATEWAY - LORA TO MQTT
	===============================================
	LoRa initialisée à 433 MHz
    
	Connexion WiFi...
	WiFi connecté
	IP: 192.168.1.150
    
	Connexion MQTT...
	MQTT connecté
    
	En attente de paquets LoRa...
	```
   
### **Pins**

- **SCK** (`LORA_SCK`) → GPIO 5
- **MISO** (`LORA_MISO`) → GPIO 19
- **MOSI** (`LORA_MOSI`) → GPIO 27
- **NSS/CS** (`LORA_SS`) → GPIO 18
- **RESET** (`LORA_RST`) → GPIO 23
- **DIO0** (`LORA_DIO0`) → GPIO 26
- **GND** -> GND
- **VCC** -> 3v3


### **Home Assistant**

- Accès : `http://localhost:8123` (ou IP du host Docker).
- Intégration MQTT : Home Assistant lit Mosquitto défini dans `HomeAssistant.yaml`; les entités sont décrites dans `volumes/homeConfig/mqtt.yaml`.
- Si les entités n'apparaissent pas : redémarrer HA `docker restart homeassistant` puis vérifier les logs `docker logs homeassistant -f`.
- Outils de dev > MQTT dans HA pour écouter `ruche/#` et valider les publications.


### **Chemins clés**

- `src/main.cpp` — réception LoRa, parsing JSON, publication MQTT
- `src/wifi_config.h` — configuration WiFi/MQTT
- `volumes/homeConfig/mqtt.yaml` — capteurs MQTT Home Assistant
- `volumes/homeConfig/configuration.yaml` — configuration principale HA
- `volumes/config/mosquitto.conf` — configuration broker MQTT

### **Topics MQTT (principaux)**

- Prédiction (libellé) : `ruche/node/<id>/prediction`
- Batch complet : `ruche/node/<id>/batch`
- Mesure individuelle : `ruche/node/<id>/data/measurement_<n>`
- Température / Humidité : `ruche/node/<id>/temperature`, `ruche/node/<id>/humidity`
- RSSI / SNR : `ruche/node/<id>/rssi`, `ruche/node/<id>/snr`
- Statut passerelle : `ruche/gateway/status`


### **Fonctionnement global**

**Cycle radio → MQTT :**

1) Réception LoRa @ 433 MHz (SF7, BW 125 kHz, CR 4/5) via HSPI.
2) Vérification checksum XOR du `BatchPayload` (6 mesures packées).
3) Publication MQTT batch + mesures unitaires + libellé de prédiction.
