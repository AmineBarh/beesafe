#ifndef LORA_TRANSMIT_H
#define LORA_TRANSMIT_H

//==============================================================
//  LORA TRANSMITTER MODULE
//  
//  DESCRIPTION :
//  Gère la communication LoRa pour l'envoi des données capteurs.
//  Permet d'envoyer soit des mesures individuelles, soit des
//  batchs de 6 mesures pour optimiser la consommation.
//  Configure le module LoRa Ra-02 à 433 MHz avec les paramètres
//  optimaux pour la portée (SF7, BW 125kHz).
//
//  STRUCTURES :
//  - SensorPayload : Envoi mesure individuelle
//  - BatchPayload : Envoi batch de 6 mesures (mode économique)
//  - Measurement : Structure d'une mesure individuelle
//==============================================================

#include <LoRa.h>

//==============================================================
//  DATA STRUCTURES
//==============================================================

struct SensorPayload {
    uint16_t nodeId;
    int16_t temperature;
    uint16_t humidity;
    uint32_t weight;    // weight in grams
    uint16_t audioLevel;
    uint8_t checksum;
} __attribute__((packed));

struct Measurement {
    uint32_t timestamp;
    int16_t temperature;
    uint16_t humidity;
    uint32_t weight;
    uint16_t audioLevel;
} __attribute__((packed));

struct BatchPayload {
    uint16_t nodeId;
    uint8_t count;
    Measurement data[6];
    uint8_t checksum;
} __attribute__((packed));

//==============================================================
//  LORA TRANSMITTER CLASS
//==============================================================

class LoRaTransmitter {
private:
    bool initialized;
    uint8_t calculateChecksum(uint8_t* data, size_t len);

public:
    LoRaTransmitter();
    bool begin();
    bool sendSensorData(uint16_t nodeId, float temp, float humid, uint32_t weight, uint16_t audio);
    bool sendBatch(uint16_t nodeId, Measurement* measurements, uint8_t count);
    bool sendAlert(uint16_t nodeId, const char* alertType);
    void printPayload(SensorPayload& payload);
    void printBatchPayload(BatchPayload& payload);
    void shutdown();
};

#endif
