#ifndef SLEEP_MANAGER_H
#define SLEEP_MANAGER_H

//==============================================================
//  SLEEP MANAGER MODULE
//  
//  DESCRIPTION :
//  Gère le cycle de sommeil profond (Deep Sleep) de l'ESP32.
//  Permet de réduire drastiquement la consommation entre mesures
//  (~10 µA en Deep Sleep vs ~180 mA actif).
//  Conserve les données critiques en RTC memory qui persiste
//  pendant le Deep Sleep (bootCount).
//
//  FONCTIONS :
//  - Deep Sleep programmable
//  - RTC memory pour compteurs
//  - Détection cause de réveil
//==============================================================

#include <Arduino.h>
#include <esp_sleep.h>

//==============================================================
//  RTC DATA STRUCTURE
//==============================================================

RTC_DATA_ATTR struct {
    uint32_t bootCount;
    bool firstBoot;
} rtcData;

//==============================================================
//  SLEEP MANAGER CLASS
//==============================================================

class SleepManager {
public:
    SleepManager();
    void init();
    void goToSleep(uint32_t seconds);
    void printWakeupReason();
    uint32_t getBootCount();
};

#endif
