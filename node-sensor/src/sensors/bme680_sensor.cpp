//==============================================================
//  BME680 SENSOR IMPLEMENTATION
//  
//  DESCRIPTION :
//  Implémentation du driver BME680.
//  Configure le capteur avec oversampling optimisé et
//  active le chauffage du capteur de gaz pour la mesure IAQ.
//  Supporte les adresses I2C 0x76 et 0x77.
//==============================================================

#include "bme680_sensor.h"
#include "../config.h"
#include <Arduino.h>

//==============================================================
//  CONSTRUCTOR
//==============================================================

BME680Sensor::BME680Sensor() : initialized(false) {}

//==============================================================
//  INITIALIZATION
//==============================================================

bool BME680Sensor::begin() {
    static bool wireInitialized = false;
    if (!wireInitialized) {
        Wire.begin(BME_SDA, BME_SCL);
        Wire.setClock(100000);  // I2C standard 100kHz (plus stable)
        delay(100);  // Temps de stabilisation
        wireInitialized = true;
    }
    
    delay(50);  // Délai avant scan I2C
    
    if (!bme.begin(0x76)) {
        delay(50);
        if (!bme.begin(0x77)) {
            Serial.println("BME680 non detecte!");
            return false;
        }
    }

    // Delay to let the sensor's OTP calibration parameters load and ADCs stabilize after soft-reset
    delay(150);

    bme.setTemperatureOversampling(BME680_OS_8X);
    bme.setHumidityOversampling(BME680_OS_2X);
    bme.setPressureOversampling(BME680_OS_4X);
    bme.setIIRFilterSize(BME680_FILTER_SIZE_3);
    bme.setGasHeater(0, 0); // Disable gas heater to save power and prevent voltage dips

    initialized = true;
    Serial.println("BME680 initialise");
    return true;
}

//==============================================================
//  READ SENSORS
//==============================================================

bool BME680Sensor::readSensors() {
    if (!initialized) return false;

    int retries = 3;
    while (retries > 0) {
        if (bme.performReading()) {
            temperature = bme.temperature;
            humidity = bme.humidity;
            pressure = bme.pressure / 100.0;
            gas_resistance = bme.gas_resistance / 1000.0;
            iaq = calculateIAQ();
            return true;
        }
        retries--;
        if (retries > 0) {
            delay(50); // Small delay to let the bus/sensor settle
        }
    }

    Serial.println("Echec lecture BME680");
    return false;
}

//==============================================================
//  CALCULATE IAQ
//==============================================================

uint16_t BME680Sensor::calculateIAQ() {
    float gas_lower = 5.0;
    float gas_upper = 50.0;
    
    if (gas_resistance > gas_upper) return 50;
    if (gas_resistance < gas_lower) return 350;
    
    return map(gas_resistance * 10, gas_lower * 10, gas_upper * 10, 350, 50);
}

//==============================================================
//  PRINT DATA
//==============================================================

void BME680Sensor::printData() {
    Serial.println("BME680:");
    Serial.printf("  Temperature: %.1fC\n", temperature);
    Serial.printf("  Humidite: %.1f%%\n", humidity);
    Serial.printf("  Pression: %.1f hPa\n", pressure);
    Serial.printf("  IAQ: %d (Gaz: %.1f kOhm)\n", iaq, gas_resistance);
}
