//==============================================================
//  NODE SENSOR - TEST DES 3 MODES DE CONSOMMATION
//  Systeme complet avec selection du mode de sleep
//==============================================================

#include <Arduino.h>
#include "config.h"
#include "sensors/bme680_sensor.h"
#include "sensors/audio_sensor.h"
#include "sensors/weight_sensor.h"
#include "communication/lora_transmit.h"
#include "storage/sd_manager.h"
#include <esp_sleep.h>

//==============================================================
//  MODES DE TEST
//==============================================================

#define POWER_MODE_DEEP_SLEEP   1
#define POWER_MODE_LIGHT_SLEEP  2
#define POWER_MODE_ACTIVE       3

int selectedMode = 0;

//==============================================================
//  GLOBAL OBJECTS
//==============================================================

BME680Sensor bme680;
AudioSensor audioSensor;
WeightSensor weightSensor(WEIGHT_PIN);
SDManager sdCard;
LoRaTransmitter lora;

//==============================================================
//  RTC MEMORY (pour Deep Sleep)
//==============================================================

RTC_DATA_ATTR int wakeupCount = 0;
RTC_DATA_ATTR Measurement measurementBuffer[6];
RTC_DATA_ATTR uint8_t batteryLevel = 100;

//==============================================================
//  VARIABLES LOOP (pour Light Sleep et Active)
//==============================================================

int loopCount = 0;
Measurement loopMeasurementBuffer[6];

//==============================================================
//  MENU INTERACTIF
//==============================================================

void displayMenu() {
    Serial.println("\n\n===============================================");
    Serial.println("  TEST DE CONSOMMATION - 3 MODES ESP32");
    Serial.println("===============================================\n");
    Serial.println("Choisissez le mode a tester :\n");
    Serial.println("  1 - Deep Sleep    (~10 uA)");
    Serial.println("  2 - Light Sleep   (~0.8 mA)");
    Serial.println("  3 - Mode Actif    (~200 mA)\n");
    Serial.println("===============================================");
    Serial.print("Entrez votre choix (1, 2 ou 3) : ");
}

int waitForUserChoice() {
    Serial.println("\nAttente 10 secondes... (ou tapez 1, 2, 3)");
    
    unsigned long startTime = millis();
    while (millis() - startTime < 10000) {  // 10 secondes timeout
        if (Serial.available()) {
            int choice = Serial.parseInt();
            while (Serial.available()) Serial.read();
            Serial.println(choice);
            return choice;
        }
        delay(100);
    }
    
    Serial.println("\nTimeout - Demarrage automatique en Deep Sleep");
    return POWER_MODE_DEEP_SLEEP;
}

//==============================================================
//  SETUP
//==============================================================

void setup() {
    Serial.begin(115200);
    delay(1000);
    
    if (selectedMode == 0) {
        displayMenu();
        selectedMode = waitForUserChoice();
        
        if (selectedMode < 1 || selectedMode > 3) {
            Serial.println("\nERREUR: Choix invalide ! Deep Sleep par defaut.\n");
            selectedMode = POWER_MODE_DEEP_SLEEP;
        }
        
        // Indication visuelle LED
        pinMode(LED_PIN, OUTPUT);
        for (int i = 0; i < selectedMode; i++) {
            digitalWrite(LED_PIN, HIGH);
            delay(200);
            digitalWrite(LED_PIN, LOW);
            delay(200);
        }
        delay(1000);
    }
    
    pinMode(LED_PIN, OUTPUT);
    
    if (selectedMode == POWER_MODE_DEEP_SLEEP) {
        wakeupCount++;
        int bufferIndex = (wakeupCount - 1) % 6;
        
        Serial.println("\n===============================================");
        Serial.println("  MODE DEEP SLEEP");
        Serial.printf("  Reveil #%d (buffer %d/6)\n", wakeupCount, bufferIndex + 1);
        Serial.println("===============================================\n");
        
        digitalWrite(LED_PIN, HIGH);
        
        bool bme680Ok = bme680.begin();
        bool audioOk = audioSensor.begin();
        bool weightOk = weightSensor.begin();
        bool sdOk = sdCard.begin();
        
        Serial.println("Capteurs:");
        if (bme680Ok) Serial.println("  BME680: OK");
        if (audioOk) Serial.println("  Audio: OK");
        if (weightOk) Serial.println("  Poids: OK");
        if (sdOk) Serial.println("  SD: OK");
        
        Serial.println("\nAcquisition...");
        
        uint32_t timestamp = wakeupCount * 5;
        float temperature = 0, humidity = 0, weight = 0;
        uint16_t audioLevel = 0;
        
        if (bme680Ok && bme680.readSensors()) {
            temperature = bme680.temperature;
            humidity = bme680.humidity;
            Serial.printf("  %.1fC, %.1f%%\n", temperature, humidity);
        }
        
        if (audioOk && audioSensor.sample()) {
            audioLevel = audioSensor.activity;
            Serial.printf("  Audio: %d\n", audioLevel);
        }
        audioSensor.shutdown();
        
        weight = weightSensor.readWeight();
        Serial.printf("  %.1f kg\n", weight);
        Serial.printf("  Batterie: %d%%\n", batteryLevel);
        
        measurementBuffer[bufferIndex].timestamp = timestamp;
        measurementBuffer[bufferIndex].temperature = (int16_t)(temperature * 10);
        measurementBuffer[bufferIndex].humidity = (uint16_t)(humidity * 10);
        measurementBuffer[bufferIndex].weight = (uint16_t)(weight * 10);
        measurementBuffer[bufferIndex].audioLevel = audioLevel;
        
        if (sdOk) {
            sdCard.logData(NODE_ID, temperature, humidity, weight, audioLevel, batteryLevel);
        }
        
        if (wakeupCount % 6 == 0) {
            Serial.println("\n>>> TRANSMISSION LORA");
            if (lora.begin()) {
                lora.sendBatch(NODE_ID, measurementBuffer, 6, batteryLevel);
                Serial.println("    Batch transmis");
                lora.shutdown();
            }
        }
        
        digitalWrite(LED_PIN, LOW);
        
        Serial.println("\n===============================================");
        Serial.println("  DEEP SLEEP - 5 secondes");
        Serial.println("  Consommation: ~10 uA");
        Serial.println("===============================================\n");
        
        esp_sleep_enable_timer_wakeup(5 * 1000000ULL);
        delay(100);
        esp_deep_sleep_start();
        
    } else {
        Serial.println("\n===============================================");
        if (selectedMode == POWER_MODE_LIGHT_SLEEP) {
            Serial.println("  MODE LIGHT SLEEP");
        } else {
            Serial.println("  MODE ACTIF (DELAY)");
        }
        Serial.println("===============================================\n");
        
        bme680.begin();
        audioSensor.begin();
        weightSensor.begin();
        sdCard.begin();
        
        Serial.println("Init complete - Debut boucle\n");
    }
}

//==============================================================
//  LOOP (Light Sleep et Active)
//==============================================================

void loop() {
    if (selectedMode == POWER_MODE_LIGHT_SLEEP || selectedMode == POWER_MODE_ACTIVE) {
        loopCount++;
        int bufferIndex = (loopCount - 1) % 6;
        
        Serial.println("===============================================");
        if (selectedMode == POWER_MODE_LIGHT_SLEEP) {
            Serial.printf("  LIGHT SLEEP - Cycle #%d\n", loopCount);
        } else {
            Serial.printf("  MODE ACTIF - Cycle #%d\n", loopCount);
        }
        Serial.println("===============================================\n");
        
        digitalWrite(LED_PIN, HIGH);
        
        float temperature = 0, humidity = 0, weight = 0;
        uint16_t audioLevel = 0;
        
        if (bme680.readSensors()) {
            temperature = bme680.temperature;
            humidity = bme680.humidity;
            Serial.printf("  %.1fC, %.1f%%\n", temperature, humidity);
        }
        
        if (audioSensor.sample()) {
            audioLevel = audioSensor.activity;
            Serial.printf("  Audio: %d\n", audioLevel);
        }
        audioSensor.shutdown();
        
        weight = weightSensor.readWeight();
        Serial.printf("  %.1f kg\n", weight);
        
        loopMeasurementBuffer[bufferIndex].timestamp = loopCount * 5;
        loopMeasurementBuffer[bufferIndex].temperature = (int16_t)(temperature * 10);
        loopMeasurementBuffer[bufferIndex].humidity = (uint16_t)(humidity * 10);
        loopMeasurementBuffer[bufferIndex].weight = (uint16_t)(weight * 10);
        loopMeasurementBuffer[bufferIndex].audioLevel = audioLevel;
        
        sdCard.logData(NODE_ID, temperature, humidity, weight, audioLevel, batteryLevel);
        
        if (loopCount % 6 == 0) {
            Serial.println("\n>>> TRANSMISSION LORA");
            if (lora.begin()) {
                lora.sendBatch(NODE_ID, loopMeasurementBuffer, 6, batteryLevel);
                Serial.println("    Batch transmis");
                lora.shutdown();
            }
        }
        
        digitalWrite(LED_PIN, LOW);
        
        Serial.println();
        if (selectedMode == POWER_MODE_LIGHT_SLEEP) {
            Serial.println("  LIGHT SLEEP - 5s (~0.8 mA)");
            Serial.println("===============================================\n");
            esp_sleep_enable_timer_wakeup(5 * 1000000ULL);
            delay(100);
            esp_light_sleep_start();
            Serial.println("Reveil !\n");
        } else {
            Serial.println("  DELAY - 5s (~200 mA)");
            Serial.println("===============================================\n");
            delay(5000);
        }
    }
}

