//==============================================================
//  NODE SENSOR - DEEP SLEEP MODE
//
//  DESCRIPTION :
//  Programme principal du Node-Sensor pour ruche connectée.
//  Ce firmware gère un cycle de mesures avec Deep Sleep pour
//  économiser l'énergie. Le Node se réveille toutes les 5 secondes,
//  prend une mesure des capteurs (température, humidité, son + IA),
//  stocke les données en RTC memory, puis retourne en Deep Sleep.
//  Après 6 mesures (30 secondes), il envoie un batch complet
//  via LoRa vers la Gateway.
//
//  CYCLE :
//  - Réveil toutes les 5 secondes
//  - Acquisition capteurs (BME680, ICS43434, AI inference)
//  - Stockage en buffer RTC
//  - Transmission LoRa toutes les 30s (batch de 6 mesures)
//  - Retour en Deep Sleep
//==============================================================

#include "bee_classifier.h"
#include "communication/lora_transmit.h"
#include "config.h"
#include "driver/gpio.h"
#include "sensors/audio_sensor.h"
#include "sensors/bme680_sensor.h"
#include <Arduino.h>
#include <HX711.h>
#include <LoRa.h>
#include <SPI.h>
#include <esp_sleep.h>
#include <esp_task_wdt.h>

//==============================================================
//  RTC MEMORY
//  Variables conservées pendant le Deep Sleep
//==============================================================

RTC_DATA_ATTR int wakeupCount = 0;              // Compteur de réveils
RTC_DATA_ATTR Measurement measurementBuffer[6]; // Buffer des 6 mesures
RTC_DATA_ATTR long scaleZeroOffset = 0; // Zero offset for the HX711 scale

//==============================================================
//  GLOBAL OBJECTS
//==============================================================

BME680Sensor bme680;
AudioSensor audioSensor;
LoRaTransmitter lora;
BeeClassifier beeClassifier;
HX711 scale;

//==============================================================
//  SETUP
//==============================================================

void setup() {
  Serial.begin(115200);
  delay(500);

  // Désactive watchdog temporairement pour init capteurs
  disableCore0WDT();

  // Incrémente le compteur de réveil et calcule l'index du buffer (0-5)
  wakeupCount++;
  int bufferIndex = (wakeupCount - 1) % 6;

  // === HEADER ===
  Serial.println("\n\n");
  Serial.print("|  WAKE #");
  Serial.print(wakeupCount);
  Serial.print("  |  BUFFER ");
  Serial.print(bufferIndex + 1);
  Serial.println("/6  |");
  Serial.println("+-------------------------------------+\n");

  // === SENSORS INIT ===
  Serial.print("INIT  ");
  bool bme680Ok = bme680.begin();

  // Read BME680 immediately while the ESP32 is completely quiet (no I2S clock,
  // no ML load, no HX711 activity)
  bool bmeReadSuccess = false;
  if (bme680Ok) {
    bmeReadSuccess = bme680.readSensors();
  }

  bool audioOk = audioSensor.begin();
  bool clfOk = beeClassifier.begin();

  // HX711 Load Cell init
  // Force SCK LOW to wake HX711 from power-down (GPIO stays HIGH after deep
  // sleep)
  pinMode(HX711_SCK_PIN, OUTPUT);
  digitalWrite(HX711_SCK_PIN, LOW);
  delay(100);

  scale.begin(HX711_DOUT_PIN, HX711_SCK_PIN);
  scale.set_scale(HX711_CALIBRATION_FACTOR);
  scale.power_up();

  // Wait for HX711 to become ready (timeout 2s)
  unsigned long hx711Wait = millis();
  while (!scale.is_ready() && (millis() - hx711Wait < 2000)) {
    delay(10);
  }

  bool hx711Ok = scale.is_ready();
  if (hx711Ok) {
    // Flush ADC pipeline with dummy readings
    scale.read_average(5);

    if (SCALE_ZERO_OFFSET != 0) {
      // FIXED OFFSET MODE: use hardcoded value from config.h (ignore auto-tare)
      scaleZeroOffset = SCALE_ZERO_OFFSET;
      scale.set_offset(scaleZeroOffset);
      Serial.printf("Fixed offset (%ld). ", scaleZeroOffset);
    } else if (wakeupCount == 1 || scaleZeroOffset == 0 ||
               scaleZeroOffset == -1) {
      // AUTO-TARE MODE: tare on first boot with empty scale
      if (wakeupCount == 1) {
        Serial.print("Warming up ADC... ");
        delay(2000); // Let power supply and load cell stabilize on cold boot
      }
      scale.tare(20); // average 20 readings for accurate zero
      scaleZeroOffset = scale.get_offset();
      Serial.printf("Tared (offset=%ld). ", scaleZeroOffset);
    } else {
      // SUBSEQUENT WAKES: Restore the saved zero offset
      scale.set_offset(scaleZeroOffset);
      Serial.printf("Offset restored (%ld). ", scaleZeroOffset);
    }
  } else {
    Serial.print("HX711 timeout! ");
  }

  // Réactive watchdog après init
  enableCore0WDT();

  Serial.print(bme680Ok ? "[BME680] " : "");
  Serial.print(audioOk ? "[ICS43434] " : "");
  Serial.print(clfOk ? "[AI-Model] " : "");
  Serial.print(hx711Ok ? "[HX711] " : "");
  Serial.println("");

  // === DATA ACQUISITION ===
  Serial.print("DATA  ");

  uint32_t timestamp = wakeupCount * 5;
  float temperature = 0, humidity = 0, weightGrams = 0;
  uint16_t audioLevel = 0;

  if (bmeReadSuccess) {
    temperature = bme680.temperature;
    humidity = bme680.humidity;
    Serial.printf("T=%.1f°C H=%.1f%% ", temperature, humidity);
  } else {
    Serial.print("T=--- H=--- ");
  }

  // HX711 Weight Measurement - wait for conversion to complete (max 500ms)
  if (hx711Ok) {
    unsigned long waitStart = millis();
    while (!scale.is_ready() && (millis() - waitStart < 500)) {
      delay(10);
    }
  }
  // === HX711 DIAGNOSTIC ===
  int doutPin = digitalRead(HX711_DOUT_PIN);
  int isReady = scale.is_ready() ? 1 : 0;
  Serial.printf("[HX711 DIAG] hx711Ok=%d DOUT_PIN=%d is_ready=%d -> ", hx711Ok,
                doutPin, isReady);
  if (!hx711Ok)
    Serial.println("Init failed (timeout at boot)");
  else if (doutPin == 0 && isReady)
    Serial.println("Wire OK, logic fine");
  else if (doutPin == 1 && !isReady)
    Serial.println("Still converting, try longer wait");
  else if (doutPin == 1 && isReady)
    Serial.println("IMPOSSIBLE state");
  else
    Serial.println("Check loose wire on GPIO 26 or 27");
  // ========================
  if (hx711Ok && scale.is_ready()) {
    // get_units(10) = average 10 readings, applies offset + calibration factor
    float weightG = scale.get_units(10);
    weightGrams = weightG;
    float weightKg = weightG / 1000.0f;
    Serial.printf("W=%.3fkg (%.1fg) ", weightKg, weightG);
  } else {
    Serial.print("W=--- (HX711 not ready) ");
  }

  // Audio + AI inference
  if (audioOk && clfOk && audioSensor.sample1Second()) {
    // 1. Déclaration des variables à l'intérieur du bloc 'if'
    const int16_t *rawAudio = audioSensor.getRawAudioBuffer();  //
    size_t sampleCount = audioSensor.getRawBufferSampleCount(); //

    if (rawAudio != nullptr && sampleCount > 0) {
      float prob = 0;

      // 2. Appel du modèle (assurez-vous que les variables sont bien dans ce
      // scope)
      int stateIndex =
          beeClassifier.predictHiveState(rawAudio, sampleCount, &prob);

      // 3. Traitement du résultat pour les 5 classes
      const char *stateNames[] = {"Normal", "Missing Queen", "Hatching",
                                  "Pre-Swarm", "Swarm"};

      if (stateIndex >= 0 && stateIndex < 5) {
        audioLevel = (uint16_t)stateIndex; // Store class index (0-4)
        Serial.printf("A=Detected: %s (Conf:%d%%)\n", stateNames[stateIndex],
                      (int)(prob * 100));
      }
    }
  } else {
    Serial.println("A=--- (no audio/AI)");
  }
  audioSensor.shutdown();

  // === STORAGE ===
  measurementBuffer[bufferIndex].timestamp = timestamp;
  measurementBuffer[bufferIndex].temperature = (int16_t)(temperature * 10);
  measurementBuffer[bufferIndex].humidity = (uint16_t)(humidity * 10);

  // Clamp weight to 0 if negative to avoid uint32_t underflow (e.g.,
  // 4294967254g)
  measurementBuffer[bufferIndex].weight =
      (weightGrams < 0.0f) ? 0 : (uint32_t)weightGrams;

  measurementBuffer[bufferIndex].audioLevel = audioLevel;

  Serial.printf("SAVE  [RTC] buffer[%d] @ %lus\n", bufferIndex + 1, timestamp);

  // === TRANSMISSION ===
  if (wakeupCount % 6 == 0) {
    Serial.println("\nTX    [LoRa] Sending 6 measurements...");

    if (!lora.begin()) {
      Serial.println("      ERROR init");
    } else {
      bool txSuccess = lora.sendBatch(NODE_ID, measurementBuffer, 6);
      Serial.printf("      %s\n", txSuccess ? "OK" : "FAIL");
      lora.shutdown();
    }
  } else {
    Serial.printf("WAIT  %d/6 measurements\n", bufferIndex + 1);
  }

  // === DEEP SLEEP ===
  Serial.println("\n+-------------------------------------+");
  Serial.println("|  DeepSleep 5s  |  Next wake soon  |");
  Serial.println("+-------------------------------------+\n");

  // Power down HX711 before sleep (sets SCK HIGH)
  scale.power_down();

  // Close I2C bus to release SDA/SCL pins and prevent BME680 lockup
  Wire.end();

  esp_sleep_enable_timer_wakeup(5 * 1000000ULL);
  delay(100);
  esp_deep_sleep_start();
}

//==============================================================
//  LOOP
//==============================================================

void loop() {}
