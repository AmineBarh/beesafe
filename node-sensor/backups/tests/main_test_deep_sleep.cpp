//==============================================================
//  TEST CONSOMMATION - MODE DEEP SLEEP
// 
//  Reveil toutes les 5s, transmission LoRa toutes les 6 mesures
//==============================================================

#include <Arduino.h>
#include "config.h"
#include "sensors/bme680_sensor.h"
#include "sensors/audio_sensor.h"
#include "sensors/weight_sensor.h"
#include "storage/sd_manager.h"
#include "communication/lora_transmit.h"
#include <SPI.h>
#include <LoRa.h>
#include <esp_sleep.h>

//==============================================================
//  RTC MEMORY 
//==============================================================

RTC_DATA_ATTR int wakeupCount = 0;
RTC_DATA_ATTR Measurement measurementBuffer[6];
RTC_DATA_ATTR uint8_t batteryLevel = 100;

//==============================================================
//  GLOBAL OBJECTS
//==============================================================

BME680Sensor bme680;
AudioSensor audioSensor;
WeightSensor weightSensor(WEIGHT_PIN);
SDManager sdCard;
LoRaTransmitter lora;

bool sdAvailable = false;

//==============================================================
//  SETUP 
//==============================================================

void setup() {
    Serial.begin(115200);
    delay(500);
    
    wakeupCount++;
    int bufferIndex = (wakeupCount - 1) % 6;
    
    Serial.println("\n===============================================");
    Serial.printf("  TEST DEEP SLEEP - Reveil #%d (buffer %d/6)\n", wakeupCount, bufferIndex + 1);
    Serial.println("  Consommation attendue: ~10 uA en sleep\n");
    Serial.println("===============================================\n");
    
    // Initialisation capteurs
    bool bme680Ok = bme680.begin();
    bool audioOk = audioSensor.begin();
    bool weightOk = weightSensor.begin();
    
    if (bme680Ok) Serial.println("  BME680: OK");
    if (audioOk) Serial.println("  Audio: OK");
    if (weightOk) Serial.println("  Poids: OK");
    
    // Acquisition donnees
    uint32_t timestamp = wakeupCount * 5;
    float temperature = 0, humidity = 0, weight = 0;
    uint16_t audioLevel = 0;
    
    if (bme680Ok && bme680.readSensors()) {
        temperature = bme680.temperature;
        humidity = bme680.humidity;
    }
    
    if (audioOk && audioSensor.sample()) {
        audioLevel = audioSensor.activity;
    }
    audioSensor.shutdown();
    
    weight = weightSensor.readWeight();
    
    if (wakeupCount % 10 == 0) {
        batteryLevel = max(0, batteryLevel - 1);
    }
    
    Serial.printf("\n  Temp: %.1fC, Humid: %.1f%%\n", temperature, humidity);
    Serial.printf("  Poids: %.1f kg, Audio: %d\n", weight, audioLevel);
    Serial.printf("  Batterie: %d%%\n", batteryLevel);
    
    // Stockage RTC Memory
    measurementBuffer[bufferIndex].timestamp = timestamp;
    measurementBuffer[bufferIndex].temperature = (int16_t)(temperature * 10);
    measurementBuffer[bufferIndex].humidity = (uint16_t)(humidity * 10);
    measurementBuffer[bufferIndex].weight = (uint16_t)(weight * 10);
    measurementBuffer[bufferIndex].audioLevel = audioLevel;
    
    // Sauvegarde SD 
    if (wakeupCount == 1 || wakeupCount % 6 == 0) {
        sdAvailable = sdCard.begin();
    }
    
    if (sdAvailable) {
        if (sdCard.logData(NODE_ID, temperature, humidity, weight, audioLevel, batteryLevel)) {
            Serial.printf("\n  Sauvegarde SD OK (timestamp: %lus)\n", timestamp);
        }
    }
    
    // Transmission LoRa tous les 6 reveils (30 secondes)
    if (wakeupCount % 6 == 0) {
        Serial.println("\n  >>> TRANSMISSION LORA");
        
        if (!lora.begin()) {
            Serial.println("  Erreur init LoRa");
        } else {
            bool txSuccess = lora.sendBatch(NODE_ID, measurementBuffer, 6, batteryLevel);
            
            if (txSuccess) {
                Serial.println("  Batch transmis avec succes !");
            } else {
                Serial.println("  Echec transmission");
            }
            
            lora.shutdown();
        }
    } else {
        Serial.printf("\n  Pas de transmission (attente %d/6)\n", bufferIndex + 1);
    }
    
    Serial.println("\n===============================================");
    Serial.println("  ENTREE EN DEEP SLEEP - 5 secondes");
    Serial.println("  >> MESUREZ LA CONSOMMATION MAINTENANT <<");
    Serial.println("===============================================\n");
    
    esp_sleep_enable_timer_wakeup(5 * 1000000ULL);
    
    delay(100);
    esp_deep_sleep_start();
}

//==============================================================
//  LOOP 
//==============================================================

void loop() {
}
