#ifndef BME680_SENSOR_H
#define BME680_SENSOR_H

//==============================================================
//  BME680 SENSOR MODULE
//  
//  DESCRIPTION :
//  Gère le capteur BME680 pour mesurer température, humidité,
//  pression et qualité de l'air (IAQ).
//  Communique via I2C avec le capteur Bosch BME680.
//  Calcule un indice de qualité d'air (IAQ) basé sur la
//  résistance du capteur de gaz.
//
//  MESURES :
//  - Température : °C
//  - Humidité : %
//  - Pression : hPa
//  - IAQ : 0-500 (50=excellent, 350=mauvais)
//==============================================================

#include <Wire.h>
#include <Adafruit_BME680.h>

//==============================================================
//  BME680 SENSOR CLASS
//==============================================================

class BME680Sensor {
private:
    Adafruit_BME680 bme;
    bool initialized;

public:
    float temperature;
    float humidity;
    float pressure;
    float gas_resistance;
    uint16_t iaq;

    BME680Sensor();
    bool begin();
    bool readSensors();
    uint16_t calculateIAQ();
    void printData();
};

#endif
