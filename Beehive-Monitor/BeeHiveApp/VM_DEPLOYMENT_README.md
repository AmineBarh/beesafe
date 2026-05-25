# Guide de Déploiement : BeeHive Backend sur la VM Ubuntu

Ce guide détaille les étapes pas-à-pas pour migrer le backend Node.js et la base de données MongoDB sur votre VM Universitaire.
**État actuel de la VM :** Ne contient que Home Assistant et Mosquitto (MQTT).
**État futur :** Hébergera HA, MQTT, MongoDB, le Backend Node.js, et aura un lien public (nom de domaine).

---

## Étape 1 : Préparer le Dockerfile (En local sur votre PC)
Dans votre dossier `backend` sur votre PC (`d:\ESIEA_LAB\Beehive-Monitor\BeeHiveApp\backend`), créez un fichier nommé exactement `Dockerfile` et collez ce code :

```dockerfile
FROM node:18-alpine
WORKDIR /app
COPY package*.json ./
RUN npm install
COPY . .
EXPOSE 3000
CMD ["node", "index.js"]
```

## Étape 2 : Mettre à jour le fichier .env (En local)
Toujours dans votre dossier `backend`, ouvrez le fichier `.env` et modifiez les URLs pour qu'elles correspondent au réseau Docker :

```env
PORT=3000
MONGO_URI=mongodb://mongodb:27017/beesafe
MQTT_BROKER_URL=mqtt://beetrack:beetrack2026@mqtt:1883
```

## Étape 3 : Créer l'arborescence sur la VM
Connectez-vous à votre VM en SSH.
Placez-vous dans votre dossier de travail et créez un dossier pour le backend :

```bash
cd ~/beetrack-gateway
mkdir backend
```

## Étape 4 : Transférer les fichiers vers la VM
Transférez le contenu de votre dossier `backend` local vers le dossier `~/beetrack-gateway/backend/` de la VM.
*Outils possibles : FileZilla, WinSCP, ou la commande `scp`.*

**⚠️ IMPORTANT :** NE TRANSFÉREZ PAS le dossier `node_modules`. Il est lourd et sera recréé par Docker.

Votre dossier `backend` sur la VM doit ressembler à ça :
- `Dockerfile`
- `.env`
- `package.json`
- `package-lock.json`
- `index.js`
- `db.js`
- `models/` (dossier)
- `routes/` (dossier)

## Étape 5 : Mettre à jour le docker-compose.yml (Sur la VM)
Sur la VM, ouvrez le fichier `~/beetrack-gateway/docker-compose.yml` (par exemple avec `nano docker-compose.yml`) et remplacez tout son contenu par la configuration complète ci-dessous :

```yaml
version: '3.8'

services:
  homeassistant:
    image: homeassistant/home-assistant:2025.10.4
    container_name: homeassistant
    environment:
      - TZ=Europe/Paris
    ports:
      - 8123:8123
    volumes:
      - ./volumes/homeConfig:/config
    restart: unless-stopped
    networks:
      - ha_network

  mosquitto:
    image: eclipse-mosquitto
    container_name: mqtt
    restart: always
    volumes:
      - ./volumes/config:/mosquitto/config
      - ./volumes/data:/mosquitto/data
      - ./volumes/log:/mosquitto/log
    ports:
      - 1883:1883
      - 8883:8883   
      - 9001:9001
    networks:
      - ha_network

  mongodb:
    image: mongo:latest
    container_name: mongodb
    restart: unless-stopped
    ports:
      - 27017:27017
    volumes:
      - ./volumes/mongodb_data:/data/db 
    networks:
      - ha_network

  beehive-backend:
    container_name: beehive-backend
    build: 
      context: ./backend
    restart: unless-stopped
    ports:
      - 3000:3000
    depends_on:
      - mongodb
      - mosquitto
    env_file:
      - ./backend/.env
    environment:
      - PORT=3000
      - MONGO_URI=mongodb://mongodb:27017/beesafe
      - MQTT_BROKER_URL=mqtt://beetrack:beetrack2026@mqtt:1883
    networks:
      - ha_network

networks:
  ha_network:
```

## Étape 6 : Lancer les conteneurs
Sur la VM, lancez la construction et le démarrage de vos services :

```bash
cd ~/beetrack-gateway
docker-compose up -d --build
```

Docker va télécharger MongoDB, construire l'image de votre API Node.js, et démarrer les 4 services (Home Assistant, MQTT, MongoDB, Backend).

## Étape 7 : Vérification
Pour vous assurer que tout fonctionne, utilisez ces commandes sur la VM :

- Voir si tout tourne : `docker ps`
- Voir les logs du backend (s'il y a des erreurs) : `docker logs beehive-backend`
- Voir les logs de la base de données : `docker logs mongodb`

---

## Étape 8 (Optionnel) : Enregistrer l'historique MQTT dans MongoDB
Si vous souhaitez que votre backend enregistre automatiquement TOUT ce qui passe sur MQTT directement dans votre base de données MongoDB, vous pouvez ajouter ce bout de code dans votre fichier `backend/index.js` (nécessite d'installer `mqtt` via `npm install mqtt` en local avant de transférer) :

```javascript
// A AJOUTER DANS VOTRE index.js (Backend)
const mqtt = require('mqtt');
const Mesure = require('./models/Mesure'); // Votre modèle MongoDB

// Connexion au broker MQTT (le nom du conteneur dans docker-compose)
const mqttClient = mqtt.connect('mqtt://mqtt:1883');

mqttClient.on('connect', () => {
    console.log('Connecté au broker MQTT pour enregistrement en DB');
    mqttClient.subscribe('ruche/node/#'); // Ecoute tous les noeuds
});

// Variables temporaires pour regrouper les données d'un noeud
let nodeDataBuffer = {};

mqttClient.on('message', async (topic, message) => {
    // topic ressemble à: ruche/node/1/temperature
    const parts = topic.split('/');
    if(parts.length === 4) {
        const nodeId = parts[2];
        const sensorType = parts[3];
        const value = message.toString();

        if(!nodeDataBuffer[nodeId]) nodeDataBuffer[nodeId] = {};
        
        // On convertit en nombre si c'est possible
        nodeDataBuffer[nodeId][sensorType] = isNaN(value) ? value : parseFloat(value);
        
        // Exemple de sauvegarde (à adapter selon la logique de votre modèle Mesure)
        // Note: Votre MesureSchema requiert un 'rucheId' (ObjectId). Il faudra 
        // probablement faire une recherche de la Ruche correspondante au nodeId d'abord.
        console.log(`Donnée reçue - Noeud ${nodeId} | ${sensorType}: ${value}`);
    }
});
```

---

## Futur : Lien Public (Nom de Domaine)
Lorsque l'université vous attribuera un lien public, il faudra que les ports suivants soient accessibles depuis l'extérieur, ou qu'un "Reverse Proxy" (comme Nginx) soit mis en place sur la VM :
- **8123** (Home Assistant)
- **1883 / 9001** (Mosquitto MQTT)
- **3000** (API Backend Node.js)
