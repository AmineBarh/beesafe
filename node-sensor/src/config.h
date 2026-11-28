#ifndef CONFIG_H
#define CONFIG_H

//==============================================================
//  CONFIGURATION NODE-SENSOR
//
//  DESCRIPTION :
//  Fichier de configuration centralisé pour le Node-Sensor.
//  Contient tous les paramètres hardware (pins), timing,
//  réglages LoRa, seuils de capteurs et constantes du système.
//  Chaque Node-Sensor doit avoir un NODE_ID unique pour
//  identifier la ruche dans le système multi-ruches.
//
//  À CONFIGURER :
//  - NODE_ID : Identifiant unique de la ruche (1001,1002,1003...)
//   NODE_ID 10xx=ruches d'Ivry
//   NODE_ID 20xx=ruches de Laval par exemple...
//  - SLEEP_DURATION : Durée entre chaque réveil (en minutes)
//  - LORA_FREQUENCY : Fréquence LoRa (433 MHz par défaut)
//==============================================================

//==============================================================
//  IDENTIFICATION (assignez un ID unique par ruche)
//==============================================================

#define NODE_ID 1001

//==============================================================
//  PINS CONFIGURATION
//==============================================================

#define LORA_SCK 14
#define LORA_MISO 12
#define LORA_MOSI 13
#define LORA_SS 15
#define LORA_RST 2
#define LORA_DIO0 4

#define BME_SDA 21
#define BME_SCL 22

#define I2S_WS 25
#define I2S_SD 33
#define I2S_SCK 32

#define HX711_DOUT_PIN 26
#define HX711_SCK_PIN 27
// Calibrated with 22kg weight: raw difference ~484770 units -> factor = 484770
// / 22000 = 22.035
#define HX711_CALIBRATION_FACTOR 22.035f

// Fixed zero offset for the load cell (raw ADC value with empty scale).
// To get this value: boot with empty scale, read "Tared (offset=XXXXX)" from
// serial. Set to 0 to use auto-tare on first boot instead.
#define SCALE_ZERO_OFFSET 0
//==============================================================
//  TIMING CONFIGURATION
//==============================================================

#define SLEEP_DURATION 5
#define MEASUREMENT_DURATION 10000

//==============================================================
//  LORA SETTINGS
//==============================================================

#define LORA_FREQUENCY 433E6
#define LORA_SPREADING_FACTOR 7
#define LORA_BANDWIDTH 125E3
#define LORA_TX_POWER 17

//==============================================================
//  SENSOR THRESHOLDS
//==============================================================

#define TEMP_MIN 10.0
#define TEMP_MAX 40.0
#define HUMID_MIN 40.0
#define HUMID_MAX 80.0

//==============================================================
//  AUDIO SAMPLING
//==============================================================

#define SAMPLE_RATE 16000
#define SAMPLE_DURATION 2000
#define SAMPLE_BUFFER_SIZE 1024
#define AUDIO_GAIN 5.0
#define AUDIO_NOISE_FLOOR 50

//==============================================================
//  RTC MEMORY
//==============================================================

#define uS_TO_S_FACTOR 1000000ULL
#define TIME_TO_SLEEP (SLEEP_DURATION * 60)

#endif
