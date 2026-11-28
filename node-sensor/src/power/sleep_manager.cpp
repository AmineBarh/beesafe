//==============================================================
//  SLEEP MANAGER IMPLEMENTATION
//  
//  DESCRIPTION :
//  Implémentation du gestionnaire de Deep Sleep.
//  Configure le timer de réveil, gère la RTC memory,
//  affiche la raison du réveil (timer, bouton, reset...),
//  et entre en Deep Sleep en coupant tous les périphériques.
//==============================================================

#include "sleep_manager.h"
#include "../config.h"
#include <Arduino.h>

//==============================================================
//  CONSTRUCTOR
//==============================================================

SleepManager::SleepManager() {}

//==============================================================
//  INITIALIZATION
//==============================================================

void SleepManager::init() {
    if (rtcData.firstBoot != true) {
        rtcData.bootCount = 0;
        rtcData.firstBoot = true;
        Serial.println("Premier demarrage - Initialisation RTC memory");
    }
    
    rtcData.bootCount++;
    
    printWakeupReason();
}



//==============================================================
//  DEEP SLEEP
//==============================================================

void SleepManager::goToSleep(uint32_t seconds) {
    Serial.println("\nEntree en Deep Sleep...");
    Serial.printf("Reveil dans %d minutes\n", seconds / 60);
    Serial.flush();
    
    esp_sleep_enable_timer_wakeup(seconds * uS_TO_S_FACTOR);

    esp_deep_sleep_start();
}

//==============================================================
//  WAKEUP REASON
//==============================================================

void SleepManager::printWakeupReason() {
    esp_sleep_wakeup_cause_t wakeup_reason = esp_sleep_get_wakeup_cause();
    
    Serial.println("\n================================");
    Serial.printf("  Boot #%d - Reveil detecte\n", rtcData.bootCount);
    Serial.println("================================");
    
    switch(wakeup_reason) {
        case ESP_SLEEP_WAKEUP_TIMER:
            Serial.println("Reveil: Timer programme");
            break;
        case ESP_SLEEP_WAKEUP_EXT0:
            Serial.println("Reveil: Bouton externe");
            break;
        default:
            Serial.println("Reveil: Power-on / Reset");
            break;
    }
}

//==============================================================
//  BOOT COUNT
//==============================================================

uint32_t SleepManager::getBootCount() {
    return rtcData.bootCount;
}
