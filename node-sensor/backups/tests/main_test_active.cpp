//==============================================================
//  TEST CONSOMMATION - MODE ACTIF
//  
//  CPU actif en permanence, pas de sleep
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

//==============================================================
//  GLOBAL OBJECTS
//==============================================================

BME680Sensor bme680;
AudioSensor audioSensor;
WeightSensor weightSensor(WEIGHT_PIN);
SDManager sdCard;
LoRaTransmitter lora;

int loopCount = 0;
Measurement measurementBuffer[6];
uint8_t batteryLevel = 100;
bool sdAvailable = false;
unsigned long lastMeasure = 0;

//==============================================================
//  SETUP
//==============================================================

void setup() {
    Serial.begin(115200);
    delay(500);
    
    Serial.println("\n===============================================");
    Serial.println("  TEST CONSOMMATION - MODE ACTIF");
    Serial.println("  Systeme complet en fonctionnement reel");
    Serial.println("  Consommation attendue: ~80-200 mA constant");
    Serial.println("===============================================\n");
    
    // Initialisation capteurs
    bool bme680Ok = bme680.begin();
    bool audioOk = audioSensor.begin();
    bool weightOk = weightSensor.begin();
    sdAvailable = sdCard.begin();
    
    if (bme680Ok) Serial.println("  BME680: OK");
    if (audioOk) Serial.println("  Audio: OK");
    if (weightOk) Serial.println("  Poids: OK");
    if (sdAvailable) Serial.println("  SD Card: OK");
    
    Serial.println("\n  Initialisation terminee");
    Serial.println("  Mode ACTIF - CPU reste actif en permanence\n");
    
    lastMeasure = millis();
}

//==============================================================
//  LOOP (boucle continue sans sleep)
//==============================================================

void loop() {
    // Mesure toutes les 5 secondes
    if (millis() - lastMeasure >= 5000) {
        loopCount++;
        int bufferIndex = (loopCount - 1) % 6;
        
        digitalWrite(LED_PIN, HIGH);
        
        Serial.println("===============================================");
        Serial.printf("  Cycle #%d (buffer %d/6) - MODE ACTIF\n", loopCount, bufferIndex + 1);
        Serial.println("===============================================");
        
        // Acquisition donnees
        float temperature = 0, humidity = 0, weight = 0;
        uint16_t audioLevel = 0;
        
        if (bme680.readSensors()) {
            temperature = bme680.temperature;
            humidity = bme680.humidity;
        }
        
        if (audioSensor.sample()) {
            audioLevel = audioSensor.activity;
        }
        audioSensor.shutdown();
        
        weight = weightSensor.readWeight();
        
        if (loopCount % 10 == 0) {
            batteryLevel = max(0, batteryLevel - 1);
        }
        
        Serial.printf("  %.1fC, %.1f%%, %.1fkg, Audio:%d, Bat:%d%%\n", 
                      temperature, humidity, weight, audioLevel, batteryLevel);
        
        // Stockage
        measurementBuffer[bufferIndex].timestamp = loopCount * 5;
        measurementBuffer[bufferIndex].temperature = (int16_t)(temperature * 10);
        measurementBuffer[bufferIndex].humidity = (uint16_t)(humidity * 10);
        measurementBuffer[bufferIndex].weight = (uint16_t)(weight * 10);
        measurementBuffer[bufferIndex].audioLevel = audioLevel;
        
        if (sdAvailable) {
            sdCard.logData(NODE_ID, temperature, humidity, weight, audioLevel, batteryLevel);
            Serial.println("  Sauvegarde SD OK");
        }
        
        // Transmission LoRa toutes les 6 mesures
        if (loopCount % 6 == 0) {
            Serial.println("\n  >>> TRANSMISSION LORA");
            if (lora.begin()) {
                lora.sendBatch(NODE_ID, measurementBuffer, 6, batteryLevel);
                Serial.println("  Batch transmis");
                lora.shutdown();
            }
        }
        
        digitalWrite(LED_PIN, LOW);
        
        Serial.println("\n  MODE ACTIF - CPU reste actif");
        Serial.println("  >> MESUREZ LA CONSOMMATION MAINTENANT <<");
        Serial.println("  (Pas de sleep, consommation constante)\n");
        
        lastMeasure = millis();
    }
    
    
    // Simule un traitement continu
    volatile int dummy = 0;
    for(int i = 0; i < 1000; i++) {
        dummy += i;
    }
    
    // Delay pour eviter surcharge totale
    delay(10);
}
