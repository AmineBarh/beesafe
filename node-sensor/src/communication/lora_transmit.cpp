//==============================================================
//  LORA TRANSMITTER IMPLEMENTATION
//  
//  DESCRIPTION :
//  Implémentation de la classe LoRaTransmitter.
//  Gère l'initialisation du module Ra-02 sur bus SPI HSPI,
//  l'envoi des paquets avec checksum pour vérification d'intégrité,
//  et l'affichage de debug des données transmises.
//==============================================================

#include "lora_transmit.h"
#include "../config.h"
#include <Arduino.h>
#include <SPI.h>

// Bus SPI dédié pour LoRa (HSPI)
SPIClass loraSPI(HSPI);

//==============================================================
//  CONSTRUCTOR
//==============================================================

LoRaTransmitter::LoRaTransmitter() : initialized(false) {}

//==============================================================
//  INITIALIZATION
//==============================================================

bool LoRaTransmitter::begin() {
    loraSPI.begin(LORA_SCK, LORA_MISO, LORA_MOSI, LORA_SS);
    
    LoRa.setSPI(loraSPI);
    LoRa.setPins(LORA_SS, LORA_RST, LORA_DIO0);
    
    if (!LoRa.begin(LORA_FREQUENCY)) {
        Serial.println("LoRa init failed!");
        return false;
    }

    LoRa.setSpreadingFactor(LORA_SPREADING_FACTOR);
    LoRa.setSignalBandwidth(LORA_BANDWIDTH);
    LoRa.setCodingRate4(5);
    LoRa.setTxPower(LORA_TX_POWER);
    LoRa.enableCrc();

    initialized = true;
    Serial.println("LoRa initialise (433MHz, HSPI)");
    return true;
}

//==============================================================
//  CHECKSUM CALCULATION
//==============================================================

uint8_t LoRaTransmitter::calculateChecksum(uint8_t* data, size_t len) {
    uint8_t checksum = 0;
    for (size_t i = 0; i < len; i++) {
        checksum ^= data[i];
    }
    return checksum;
}

//==============================================================
//  SEND SINGLE SENSOR DATA
//==============================================================

bool LoRaTransmitter::sendSensorData(uint16_t nodeId, float temp, float humid, uint32_t weight, uint16_t audio) {
    if (!initialized) {
        if (!begin()) {
            return false;
        }
    }

    SensorPayload payload;
    payload.nodeId = nodeId;
    payload.temperature = (int16_t)(temp * 10);
    payload.humidity = (uint16_t)(humid * 10);
    payload.weight = weight;
    payload.audioLevel = audio;
    
    payload.checksum = calculateChecksum((uint8_t*)&payload, sizeof(payload) - 1);

    LoRa.beginPacket();
    LoRa.write((uint8_t*)&payload, sizeof(payload));
    bool success = LoRa.endPacket();

    if (success) {
        Serial.println("LoRa: Transmission OK");
        printPayload(payload);
    } else {
        Serial.println("LoRa: Echec transmission");
    }

    return success;
}

//==============================================================
//  SEND ALERT
//==============================================================

bool LoRaTransmitter::sendAlert(uint16_t nodeId, const char* alertType) {
    if (!initialized) {
        if (!begin()) {
            return false;
        }
    }

    LoRa.beginPacket();
    LoRa.print("ALERT:");
    LoRa.print(nodeId);
    LoRa.print(":");
    LoRa.print(alertType);
    bool success = LoRa.endPacket();

    if (success) {
        Serial.printf("Alerte envoyee: %s\n", alertType);
    }

    return success;
}

//==============================================================
//  SEND BATCH DATA
//==============================================================

bool LoRaTransmitter::sendBatch(uint16_t nodeId, Measurement* measurements, uint8_t count) {
    if (!initialized) {
        if (!begin()) {
            return false;
        }
    }

    BatchPayload payload;
    payload.nodeId = nodeId;
    payload.count = count;
    
    for (int i = 0; i < count && i < 6; i++) {
        payload.data[i] = measurements[i];
    }
    
    payload.checksum = calculateChecksum((uint8_t*)&payload, sizeof(BatchPayload) - 1);
    
    // Safety delay to let the LoRa module settle after init
    delay(100);

    Serial.println("LoRa: Demarrage envoi paquet...");
    LoRa.beginPacket();
    LoRa.write((uint8_t*)&payload, sizeof(BatchPayload));
    
    // This is the blocking call where it might be hanging
    bool success = LoRa.endPacket();
    
    if (success) {
        Serial.println("LoRa: Transmission OK!");
        printBatchPayload(payload);
    } else {
        Serial.println("LoRa: Echec transmission (Timeout/Error)");
    }
    
    return success;
}

//==============================================================
//  PRINT PAYLOAD
//==============================================================

void LoRaTransmitter::printPayload(SensorPayload& payload) {
    Serial.println("Payload envoye:");
    Serial.printf("  Node: %d\n", payload.nodeId);
    Serial.printf("  Temp: %.1fC\n", payload.temperature / 10.0);
    Serial.printf("  Humid: %.1f%%\n", payload.humidity / 10.0);
    Serial.printf("  Weight: %lug\n", payload.weight);
    Serial.printf("  Audio: %d\n", payload.audioLevel);
    Serial.printf("  Checksum: 0x%02X\n", payload.checksum);
    Serial.printf("  Taille: %d bytes\n", sizeof(payload));
}

//==============================================================
//  PRINT BATCH PAYLOAD
//==============================================================

void LoRaTransmitter::printBatchPayload(BatchPayload& payload) {
    Serial.println("Batch envoye:");
    Serial.printf("  Node: %d\n", payload.nodeId);
    Serial.printf("  Nombre mesures: %d\n", payload.count);
    Serial.printf("  Taille: %d bytes\n", sizeof(BatchPayload));
    Serial.println("  Mesures:");
    for (int i = 0; i < payload.count; i++) {
        Serial.printf("    [%d] %lus - %.1fC, %.1f%%, %lug, Audio:%d\n",
            i + 1,
            payload.data[i].timestamp,
            payload.data[i].temperature / 10.0,
            payload.data[i].humidity / 10.0,
            payload.data[i].weight,
            payload.data[i].audioLevel
        );
    }
    Serial.printf("  Checksum: 0x%02X\n", payload.checksum);
}

//==============================================================
//  SHUTDOWN
//==============================================================

void LoRaTransmitter::shutdown() {
    if (initialized) {
        LoRa.end();
        initialized = false;
    }
}
