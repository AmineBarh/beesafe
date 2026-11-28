//==============================================================
//  NODE SENSOR - DEEP SLEEP MODE
//  Reveil toutes les 5 secondes
//  Transmission LoRa toutes les 30 secondes (6 mesures)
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
    
    Serial.println("\n\n===============================================");
    Serial.printf("   REVEIL #%d (buffer %d/6)\n", wakeupCount, bufferIndex + 1);
    Serial.println("===============================================\n");
    
    Serial.println("Initialisation capteurs...");
    
    bool bme680Ok = bme680.begin();
    bool audioOk = audioSensor.begin();
    bool weightOk = weightSensor.begin();
    
    if (bme680Ok) Serial.println("   BME680");
    if (audioOk) Serial.println("   INMP441");
    if (weightOk) Serial.println("   Poids");
    
    Serial.println("\nAcquisition donnees...");
    
    uint32_t timestamp = wakeupCount * 5;
    float temperature = 0, humidity = 0, weight = 0;
    uint16_t audioLevel = 0;
    
    if (bme680Ok && bme680.readSensors()) {
        temperature = bme680.temperature;
        humidity = bme680.humidity;
        Serial.printf("   %.1fC, %.1f%%\n", temperature, humidity);
    }
    
    if (audioOk && audioSensor.sample()) {
        audioLevel = audioSensor.activity;
        Serial.printf("   Audio: %d\n", audioLevel);
    }
    audioSensor.shutdown();
    
    weight = weightSensor.readWeight();
    Serial.printf("   %.1f kg\n", weight);
    
    if (wakeupCount % 10 == 0) {
        batteryLevel = max(0, batteryLevel - 1);
    }
    Serial.printf("   %d%%\n", batteryLevel);
    
    measurementBuffer[bufferIndex].timestamp = timestamp;
    measurementBuffer[bufferIndex].temperature = (int16_t)(temperature * 10);
    measurementBuffer[bufferIndex].humidity = (uint16_t)(humidity * 10);
    measurementBuffer[bufferIndex].weight = (uint16_t)(weight * 10);
    measurementBuffer[bufferIndex].audioLevel = audioLevel;
    
    Serial.printf("\nMesure stockee: timestamp=%lus (buffer %d/6)\n", timestamp, bufferIndex + 1);
    
    if (wakeupCount == 1 || wakeupCount % 6 == 0) {
        sdAvailable = sdCard.begin();
    }
    
    if (sdAvailable) {
        if (sdCard.logData(NODE_ID, temperature, humidity, weight, audioLevel, batteryLevel)) {
            Serial.printf("   Sauvegarde sur SD (timestamp: %lus)\n", timestamp);
        }
    }
    
    if (wakeupCount % 6 == 0) {
        Serial.println("\nTRANSMISSION LORA (6 mesures)");
        Serial.println("===============================================");
        
        if (!lora.begin()) {
            Serial.println("   Erreur init LoRa");
        } else {
            bool txSuccess = lora.sendBatch(NODE_ID, measurementBuffer, 6, batteryLevel);
            
            if (txSuccess) {
                Serial.println("   Batch transmis avec succes !");
            } else {
                Serial.println("   Echec transmission");
            }
            
            lora.shutdown();
        }
    } else {
        Serial.printf("\nPas de transmission (attente %d/6)\n", bufferIndex + 1);
    }
    
    Serial.println("\n===============================================");
    Serial.printf("   Reveil #%d termine - Deep Sleep 5s\n", wakeupCount);
    Serial.println("===============================================\n");
    
    esp_sleep_enable_timer_wakeup(5 * 1000000ULL);
    
    Serial.println("Entree en Deep Sleep...\n");
    delay(100);
    
    esp_deep_sleep_start();
}

//==============================================================
//  LOOP
//==============================================================

void loop() {
}

