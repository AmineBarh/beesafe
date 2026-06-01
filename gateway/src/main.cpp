//==============================================================
//  GATEWAY - WiFi + MQTT + Home Assistant
//  Reception LoRa 433MHz -> Publication MQTT
//==============================================================

#include <Arduino.h>
#include <SPI.h>
#include <LoRa.h>
#include <WiFi.h>
#include <PubSubClient.h>
#include <ArduinoJson.h>
#include <time.h>
#include <HTTPClient.h>
#include "wifi_config.h"

//==============================================================
//  LORA PIN DEFINITIONS
//==============================================================

#define LORA_SCK  5
#define LORA_MISO 19
#define LORA_MOSI 27
#define LORA_SS   18
#define LORA_RST  23
#define LORA_DIO0 26

#define LORA_FREQUENCY 433E6
#define LORA_SPREADING_FACTOR 7
#define LORA_BANDWIDTH 125E3

#define LED_PIN 4

//==============================================================
//  DATA STRUCTURES
//==============================================================

struct Measurement {
    uint32_t timestamp;
    int16_t temperature;
    uint16_t humidity;
    uint32_t weight;    // New field (grams)
    uint16_t audioLevel;
} __attribute__((packed));

struct BatchPayload {
    uint16_t nodeId;
    uint8_t count;
    Measurement data[6];
    uint8_t checksum;
} __attribute__((packed));

//==============================================================
//  GLOBAL VARIABLES
//==============================================================

uint32_t packetsReceived = 0;
uint32_t packetsFailed = 0;
unsigned long lastStatusPrint = 0;
unsigned long lastWifiCheck = 0;
unsigned long lastMqttCheck = 0;

WiFiClient wifiClient;
PubSubClient mqttClient(wifiClient);

//==============================================================
//  CHECKSUM CALCULATION
//==============================================================

/**
 * Calcule le checksum XOR d'un buffer de données
 * 
 * Le XOR (Exclusive OR) est utilisé pour détecter les erreurs de transmission:
 * - Simple et rapide à calculer sur microcontrôleur
 * - Détecte erreurs d'1 bit avec 100% de certitude
 * - Checksum de 0 si données identiques des deux côtés
 * 
 * Principe: XOR cumulé de tous les octets
 * Exemple: data = [0x12, 0x34, 0x56] → checksum = 0x12 ^ 0x34 ^ 0x56 = 0x74
 * 
 * @param data Pointeur vers buffer à vérifier
 * @param len Nombre d'octets à inclure dans le calcul
 * @return Checksum XOR sur 8 bits (0x00 à 0xFF)
 */
uint8_t calculateChecksum(uint8_t* data, size_t len) {
    uint8_t checksum = 0;
    for (size_t i = 0; i < len; i++) {
        checksum ^= data[i];  // XOR cumulé
    }
    return checksum;
}

//==============================================================
//  WIFI CONNECTION
//==============================================================

/**
 * Établit la connexion WiFi au réseau local
 * 
 * Le gateway a besoin de WiFi pour:
 * - Publier données MQTT vers Home Assistant
 * - Synchroniser l'horloge via NTP
 * - Recevoir mises à jour OTA (si implémenté)
 * 
 * Mécanisme de retry: 20 tentatives max (10 secondes total)
 * Si échec: gateway continue d'écouter LoRa mais ne publie pas
 */
void connectWiFi() {
    // Si déjà connecté, ne rien faire
    if (WiFi.status() == WL_CONNECTED) return;
    
    Serial.print("\nConnexion WiFi a ");
    Serial.print(WIFI_SSID);
    Serial.print("...");
    
    // Mode station (client WiFi, pas Access Point)
    WiFi.mode(WIFI_STA);
    WiFi.begin(WIFI_SSID, WIFI_PASSWORD);
    
    int attempts = 0;
    while (WiFi.status() != WL_CONNECTED && attempts < 20) {
        delay(500);
        Serial.print(".");
        attempts++;
    }
    
    if (WiFi.status() == WL_CONNECTED) {
        Serial.println(" Connecte !");
        Serial.print("   IP: ");
        Serial.println(WiFi.localIP());
        Serial.printf("   RSSI: %d dBm\n", WiFi.RSSI());
    } else {
        Serial.println(" Echec !");
    }
}

//==============================================================
//  MQTT CONNECTION
//==============================================================

/**
 * Établit la connexion MQTT vers le broker Mosquitto
 * 
 * MQTT (Message Queuing Telemetry Transport) est le protocole IoT standard:
 * - Léger, optimisé pour réseaux à faible bande passante
 * - Pattern publish/subscribe: Home Assistant s'abonne aux topics
 * - QoS 0 (Fire and Forget): pas d'acquittement requis
 * 
 * Authentification: 
 * - Si MQTT_USER vide → connexion anonyme (dev)
 * - Si MQTT_USER défini → authentification (production)
 * 
 * Client ID unique nécessaire pour éviter conflits si plusieurs gateways
 */
void connectMQTT() {
    if (mqttClient.connected()) return;
    
    Serial.print("\nConnexion MQTT a ");
    Serial.print(MQTT_SERVER);
    Serial.print("...");
    
    // ID client unique basé sur random pour éviter collisions
    String clientId = "RucheGateway-" + String(random(0xffff), HEX);
    
    bool connected;
    if (strlen(MQTT_USER) > 0) {
        connected = mqttClient.connect(clientId.c_str(), MQTT_USER, MQTT_PASSWORD);
    } else {
        connected = mqttClient.connect(clientId.c_str());
    }
    
    if (connected) {
        Serial.println(" Connecte !");
        
        mqttClient.publish(MQTT_TOPIC_STATUS, "online", true);
        
        Serial.println("   Topics MQTT:");
        Serial.printf("   - Status: %s\n", MQTT_TOPIC_STATUS);
        Serial.printf("   - Base (per node): %s/node/<id>/...\n", MQTT_TOPIC_BASE);
    } else {
        Serial.print(" Echec ! Code: ");
        Serial.println(mqttClient.state());
    }
}

//==============================================================
//  HTTP BATCH PUBLISHING
//==============================================================

/**
 * Envoie le batch de données à l'API Backend via HTTP POST
 * 
 * @param payload Structure contenant le batch de mesures
 * @param rssi Force du signal LoRa
 * @param snr Rapport signal/bruit LoRa
 */
void sendHttpBatch(BatchPayload& payload, int rssi, float snr) {
    if (WiFi.status() != WL_CONNECTED) {
        Serial.println("   WiFi deconnecte, skip HTTP POST");
        return;
    }

    // Construction du JSON (identique au format MQTT)
    DynamicJsonDocument doc(2048);
    
    doc["node_id"] = payload.nodeId;
    doc["rssi"] = rssi;
    doc["snr"] = snr;
    doc["count"] = payload.count;
    doc["received_at"] = millis() / 1000;
    
    struct tm timeinfo;
    time_t now = time(nullptr);
    localtime_r(&now, &timeinfo);
    
    char timeStr[20];
    sprintf(timeStr, "%02d:%02d:%02d", timeinfo.tm_hour, timeinfo.tm_min, timeinfo.tm_sec);
    doc["received_time"] = timeStr;
    
    JsonArray measurements = doc.createNestedArray("measurements");
    uint32_t lastTimestamp = payload.data[payload.count - 1].timestamp;
    
    for (int i = 0; i < payload.count; i++) {
        JsonObject m = measurements.createNestedObject();
        Measurement data = payload.data[i];
        
        time_t measureTime = now - (lastTimestamp - data.timestamp);
        struct tm measureTimeinfo;
        localtime_r(&measureTime, &measureTimeinfo);
        
        char measureTimeStr[20];
        sprintf(measureTimeStr, "%02d:%02d:%02d", 
            measureTimeinfo.tm_hour, 
            measureTimeinfo.tm_min, 
            measureTimeinfo.tm_sec);
        
        m["timestamp_node"] = data.timestamp;
        m["timestamp_abs"] = measureTimeStr;
        m["temperature"] = data.temperature / 10.0;
        m["humidity"] = data.humidity / 10.0;
        m["weight"] = data.weight;
        m["prediction"] = data.audioLevel;
    }

    String jsonString;
    serializeJson(doc, jsonString);

    HTTPClient http;
    String url = "http://" + String(BACKEND_HOST) + ":" + String(BACKEND_PORT) + String(BACKEND_INGEST_PATH);
    
    Serial.println("   Publication HTTP POST...");
    
    http.begin(url);
    http.addHeader("Content-Type", "application/json");
    http.addHeader("x-api-key", INGEST_API_KEY);
    http.setTimeout(5000); // Timeout non-bloquant de 5s max

    int httpResponseCode = http.POST(jsonString);

    Serial.printf("[HTTP] POST -> %d\n", httpResponseCode);
    if (httpResponseCode < 0) {
        Serial.printf("   Error: %s\n", http.errorToString(httpResponseCode).c_str());
    }

    http.end();
}

//==============================================================
//  MQTT BATCH PUBLISHING
//==============================================================

void publishBatch(BatchPayload& payload, int rssi, float snr) {
    if (mqttClient.connected()) {
        String nodeBase = String(MQTT_TOPIC_BASE) + "/node/" + String(payload.nodeId);
        
        DynamicJsonDocument doc(2048);
        
        doc["node_id"] = payload.nodeId;
        doc["rssi"] = rssi;
        doc["snr"] = snr;
        doc["count"] = payload.count;
        doc["received_at"] = millis() / 1000;
        
        struct tm timeinfo;
        time_t now = time(nullptr);
        localtime_r(&now, &timeinfo);
        
        char timeStr[20];
        sprintf(timeStr, "%02d:%02d:%02d", timeinfo.tm_hour, timeinfo.tm_min, timeinfo.tm_sec);
        doc["received_time"] = timeStr;
        
        JsonArray measurements = doc.createNestedArray("measurements");
        
        uint32_t lastTimestamp = payload.data[payload.count - 1].timestamp;
        
        for (int i = 0; i < payload.count; i++) {
            JsonObject m = measurements.createNestedObject();
            Measurement data = payload.data[i];
            time_t measureTime = now - (lastTimestamp - data.timestamp);
            struct tm measureTimeinfo;
            localtime_r(&measureTime, &measureTimeinfo);
            
            char measureTimeStr[20];
            sprintf(measureTimeStr, "%02d:%02d:%02d", 
                measureTimeinfo.tm_hour, 
                measureTimeinfo.tm_min, 
                measureTimeinfo.tm_sec);
            
            m["timestamp_node"] = data.timestamp;
            m["timestamp_abs"] = measureTimeStr;
            m["temperature"] = data.temperature / 10.0;
            m["humidity"] = data.humidity / 10.0;
            m["weight"] = data.weight;
            m["prediction"] = data.audioLevel;
        }
        
        String jsonString;
        serializeJson(doc, jsonString);
        
        bool published = mqttClient.publish((nodeBase + "/batch").c_str(), jsonString.c_str());
        
        if (published) {
            Serial.println("   Batch publie sur MQTT");
        } else {
            Serial.println("   Echec publication MQTT");
        }

        // Publication des données individuelles (pour Home Assistant)
        Measurement latestData = payload.data[payload.count - 1];
        const char* classLabels[] = {"Normal", "Missing Queen", "Hatching", "Pre-Swarm", "Swarm"};
        const char* predictionLabel = (latestData.audioLevel >= 0 && latestData.audioLevel < 5) 
            ? classLabels[latestData.audioLevel] 
            : "Unknown";
        
        char valueStr[32];
        dtostrf(latestData.temperature / 10.0, 4, 1, valueStr);
        mqttClient.publish((nodeBase + "/temperature").c_str(), valueStr);
        
        dtostrf(latestData.humidity / 10.0, 4, 1, valueStr);
        mqttClient.publish((nodeBase + "/humidity").c_str(), valueStr);
        
        mqttClient.publish((nodeBase + "/prediction").c_str(), predictionLabel);
        
        char weightStr[16];
        sprintf(weightStr, "%lu", latestData.weight);
        mqttClient.publish((nodeBase + "/weight").c_str(), weightStr);
        
        sprintf(valueStr, "%d", rssi);
        mqttClient.publish((nodeBase + "/rssi").c_str(), valueStr);
        
        dtostrf(snr, 4, 2, valueStr);
        mqttClient.publish((nodeBase + "/snr").c_str(), valueStr);
    } else {
        Serial.println("   MQTT deconnecte, skip MQTT publication (mais tentative HTTP...)");
    }
    
    // Publication HTTP vers le backend Node.js (Toujours tenté !)
    sendHttpBatch(payload, rssi, snr);
}

//==============================================================
//  SETUP
//==============================================================

void setup() {
    Serial.begin(115200);
    delay(1000);
    
    Serial.println("\n\n");
    Serial.println("===============================================");
    Serial.println("   GATEWAY WiFi + MQTT (433 MHz)");
    Serial.println("   Reception LoRa -> Home Assistant");
    Serial.println("===============================================\n");
    
    pinMode(LED_PIN, OUTPUT);
    digitalWrite(LED_PIN, LOW);
    
    connectWiFi();
    
    mqttClient.setServer(MQTT_SERVER, MQTT_PORT);
    mqttClient.setBufferSize(2048);
    connectMQTT();
    
    // Configuration NTP avec fuseau horaire Europe/Paris (CET/CEST)
    configTzTime("CET-1CEST,M3.5.0,M10.5.0/3", "pool.ntp.org", "time.nist.gov");
    Serial.print("\nSynchronisation NTP...");
    int ntpRetry = 0;
    while (time(nullptr) < 100000 && ntpRetry < 10) {
        delay(500);
        Serial.print(".");
        ntpRetry++;
    }
    if (time(nullptr) > 100000) {
        Serial.println(" OK");
    } else {
        Serial.println(" Timeout (timestamps seront relatifs)");
    }
    
    Serial.println();
    
    SPI.begin(LORA_SCK, LORA_MISO, LORA_MOSI, LORA_SS);
    LoRa.setPins(LORA_SS, LORA_RST, LORA_DIO0);
    
    Serial.print("Initialisation LoRa a 433 MHz...");
    
    if (!LoRa.begin(LORA_FREQUENCY)) {
        Serial.println(" ECHEC - CRITIQUE!");
        // Échec LoRa est fatal: LED clignote indéfiniment (mode panic)
        while(1) {
            digitalWrite(LED_PIN, !digitalRead(LED_PIN));
            delay(200);
        }
    }
    
    // CONFIGURATION LORA OPTIMISÉE:
    // 
    // Spreading Factor 7 (SF7):
    // - Plus rapide mais portée moindre que SF12
    // - Débit: 5.5 kbps (vs 0.3 kbps pour SF12)
    // - Portée théorique: 1-2 km en zone rurale
    // - Choix justifié: batch de 73 bytes nécessite transmission rapide
    // 
    // Bandwidth 125 kHz:
    // - Compromis débit/portée/sensibilité
    // - Standard LoRaWAN (compatibilité)
    // 
    // Coding Rate 4/5:
    // - 1 bit de redondance pour 4 bits de données
    // - Protection contre erreurs de transmission
    // - Overhead: 25% (acceptable pour fiabilité)
    // 
    // CRC activé:
    // - Détection erreurs au niveau matériel LoRa
    // - Complète le checksum XOR applicatif
    LoRa.setSpreadingFactor(LORA_SPREADING_FACTOR);
    LoRa.setSignalBandwidth(LORA_BANDWIDTH);
    LoRa.setCodingRate4(5);  // 4/5 = protection erreurs moyenne
    LoRa.enableCrc();         // CRC matériel en plus du checksum logiciel
    
    // Passer en mode réception continue
    LoRa.receive();
    
    Serial.println(" OK");
    Serial.println("   Configuration:");
    Serial.printf("   - Frequence: %.0f MHz\n", LORA_FREQUENCY / 1E6);
    Serial.printf("   - SF: %d\n", LORA_SPREADING_FACTOR);
    Serial.printf("   - BW: %.0f kHz\n", LORA_BANDWIDTH / 1E3);
    
    Serial.println("\n===============================================");
    Serial.println("EN ECOUTE DES BATCHS DU NODE SENSOR...");
    Serial.println("===============================================\n");
}

//==============================================================
//  LOOP
//==============================================================

void loop() {
    // GESTION RECONNEXION WiFi:
    // Vérifie toutes les WIFI_RECONNECT_INTERVAL ms (typiquement 30s)
    // Cas d'usage: router redémarre, signal WiFi instable
    // Sans cette vérification, gateway resterait silencieux après perte WiFi
    if (millis() - lastWifiCheck > WIFI_RECONNECT_INTERVAL) {
        lastWifiCheck = millis();
        if (WiFi.status() != WL_CONNECTED) {
            connectWiFi();
        }
    }
    
    // GESTION RECONNEXION MQTT:
    // Vérifie toutes les MQTT_RECONNECT_INTERVAL ms (typiquement 60s)
    // Précondition: WiFi connecté (sinon MQTT impossible)
    // Cas d'usage: broker Mosquitto redémarre, container Docker restart
    if (millis() - lastMqttCheck > MQTT_RECONNECT_INTERVAL) {
        lastMqttCheck = millis();
        if (WiFi.status() == WL_CONNECTED && !mqttClient.connected()) {
            connectMQTT();
        }
    }
    
    // Maintenir connexion MQTT active (traite messages entrants si abonnements)
    mqttClient.loop();
    
    int packetSize = LoRa.parsePacket();
    
    if (packetSize > 0) {
        Serial.printf("\n>>> Paquet recu ! Taille: %d bytes (attendu: %d)\n", packetSize, sizeof(BatchPayload));
        Serial.printf("    RSSI: %d dBm, SNR: %.2f dB\n", LoRa.packetRssi(), LoRa.packetSnr());
    }
    
    // VALIDATION TAILLE PAQUET:
    // sizeof(BatchPayload) = 2 + 1 + (6 * 14) + 1 = 88 bytes
    // - nodeId: 2 bytes
    // - count: 1 byte
    // - data[6]: 6 * sizeof(Measurement) = 6 * 14 = 84 bytes
    // - checksum: 1 byte
    // Si taille différente → paquet corrompu ou autre protocole
    if (packetSize == sizeof(BatchPayload)) {
        digitalWrite(LED_PIN, HIGH);  // Feedback visuel: paquet reçu
        
        // Lire données brutes depuis buffer LoRa
        BatchPayload receivedPayload;
        LoRa.readBytes((uint8_t*)&receivedPayload, sizeof(BatchPayload));
        
        // VALIDATION CHECKSUM:
        // On calcule le checksum des 87 premiers bytes (tous sauf le checksum lui-même)
        // Si match avec le checksum reçu → données intègres
        // Si différent → corruption lors transmission radio (interférences, portée limite)
        uint8_t calculatedChecksum = calculateChecksum((uint8_t*)&receivedPayload, sizeof(BatchPayload) - 1);
        bool checksumOK = (calculatedChecksum == receivedPayload.checksum);
        
        if (checksumOK) {
            packetsReceived++;
            
            int rssi = LoRa.packetRssi();
            float snr = LoRa.packetSnr();
            
            struct tm timeinfo;
            time_t now = time(nullptr);
            localtime_r(&now, &timeinfo);
            
            unsigned long receivedAtSec = millis() / 1000;
            uint32_t lastTimestamp = receivedPayload.data[receivedPayload.count - 1].timestamp;
            
            Serial.println("\n===============================================");
            Serial.printf("   BATCH #%lu RECU !\n", packetsReceived);
            Serial.println("===============================================\n");
            
            Serial.println("Qualite signal:");
            Serial.printf("   RSSI: %d dBm ", rssi);
            if (rssi > -50) Serial.print("(Excellent)");
            else if (rssi > -80) Serial.print("(Bon)");
            else if (rssi > -100) Serial.print("(Moyen)");
            else Serial.print("(Faible)");
            Serial.println();
            Serial.printf("   SNR:  %.2f dB\n", snr);
            Serial.printf("   Taille: %d bytes\n", packetSize);
            
            Serial.println("\nBatch info:");
            Serial.println("   -------------------------------------------");
            Serial.printf("   Node ID      : %d\n", receivedPayload.nodeId);
            Serial.printf("   Nombre mesures: %d\n", receivedPayload.count);
            Serial.printf("   Checksum     : 0x%02X %s\n", receivedPayload.checksum, checksumOK ? "OK" : "FAIL");
            
            char timeStr[20];
            sprintf(timeStr, "%02d:%02d:%02d", timeinfo.tm_hour, timeinfo.tm_min, timeinfo.tm_sec);
            Serial.printf("   Recu a       : %s (%lus uptime)\n", timeStr, receivedAtSec);
            
            Serial.println("\nDonnees capteurs (6 mesures avec timestamps absolus):");
            Serial.println("   ----------------------------------------------------------------------------");
            Serial.println("   #  | Temps Node | Temps Absolu (Gateway) | Temp   | Humid | Poids | Audio");
            Serial.println("   ----------------------------------------------------------------------------");
            
            for (int i = 0; i < receivedPayload.count; i++) {
                Measurement m = receivedPayload.data[i];
                
                unsigned long absoluteTimeSec = receivedAtSec - (lastTimestamp - m.timestamp);
                
                time_t measureTime = now - (lastTimestamp - m.timestamp);
                struct tm measureTimeinfo;
                localtime_r(&measureTime, &measureTimeinfo);
                
                char measureTimeStr[20];
                sprintf(measureTimeStr, "%02d:%02d:%02d", 
                    measureTimeinfo.tm_hour, 
                    measureTimeinfo.tm_min, 
                    measureTimeinfo.tm_sec);
                
                Serial.printf("   %d  | %4lus     | %s (%5lus)  | %.1fC | %.1f%% | %4dg | %3d\n",
                    i + 1,
                    m.timestamp,
                    measureTimeStr,
                    absoluteTimeSec,
                    m.temperature / 10.0,
                    m.humidity / 10.0,
                    m.weight,
                    m.audioLevel
                );
            }
            
            Serial.println("   ----------------------------------------------------------------------------");
            
            Serial.println("\nPublication MQTT:");
            Serial.println("   -------------------------------------------");
            publishBatch(receivedPayload, rssi, snr);
            
            Serial.println("===============================================\n");
            
        } else {
            packetsFailed++;
            Serial.println("\nERREUR: Checksum invalide ! Batch ignore.");
            Serial.printf("   Recu: 0x%02X, Calcule: 0x%02X\n", receivedPayload.checksum, calculatedChecksum);
        }
        
        digitalWrite(LED_PIN, LOW);
        
    } else if (packetSize > 0) {
        Serial.printf("\nPaquet inattendu (%d bytes, attendu %d)\n", packetSize, sizeof(BatchPayload));
        while (LoRa.available()) {
            LoRa.read();
        }
    }
    
    if (millis() - lastStatusPrint > 60000) {
        lastStatusPrint = millis();
        
        Serial.println("\n==================================================");
        Serial.println("STATISTIQUES GATEWAY");
        Serial.println("==================================================");
        Serial.printf("Batchs recus: %lu\n", packetsReceived);
        Serial.printf("Paquets echoues: %lu\n", packetsFailed);
        Serial.printf("Uptime: %lu min\n", millis() / 60000);
        Serial.printf("WiFi: %s (RSSI: %d dBm)\n", 
            WiFi.status() == WL_CONNECTED ? "Connecte" : "Deconnecte",
            WiFi.RSSI());
        Serial.printf("MQTT: %s\n", 
            mqttClient.connected() ? "Connecte" : "Deconnecte");
        Serial.println("==================================================\n");
    }
    
    delay(10);
}
