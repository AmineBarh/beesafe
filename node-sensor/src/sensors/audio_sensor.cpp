//==============================================================
//  AUDIO SENSOR IMPLEMENTATION
//  
//  DESCRIPTION :
//  Implémentation du driver ICS43434 via I2S.
//  Configure le bus I2S en mode master RX, échantillonne
//  pendant 2 secondes, applique un gain configurable,
//  et calcule les métriques d'activité sonore.
//  Libère les ressources I2S après chaque mesure.
//==============================================================

#include "audio_sensor.h"
#include "../config.h"
#include <Arduino.h>
#include <math.h>
#include <esp_task_wdt.h>

//==============================================================
//  CONSTRUCTOR / DESTRUCTOR
//==============================================================

AudioSensor::AudioSensor() : initialized(false), sampleBuffer(nullptr) {
    bufferSize = SAMPLE_BUFFER_SIZE;
    rawBuffer = nullptr;
    rawBufferSize = SAMPLE_RATE; // 1 seconde d'audio
    rawSamplesCount = 0;
}

AudioSensor::~AudioSensor() {
    shutdown();
}

//==============================================================
//  INITIALIZATION
//==============================================================

bool AudioSensor::begin() {
    i2s_config_t i2s_config = {
        .mode = (i2s_mode_t)(I2S_MODE_MASTER | I2S_MODE_RX),
        .sample_rate = SAMPLE_RATE,
        .bits_per_sample = I2S_BITS_PER_SAMPLE_16BIT,
        .channel_format = I2S_CHANNEL_FMT_ONLY_LEFT,
        .communication_format = I2S_COMM_FORMAT_STAND_I2S,
        .intr_alloc_flags = ESP_INTR_FLAG_LEVEL1,
        .dma_buf_count = 10,
        .dma_buf_len = 1024,
        .use_apll = false,
        .tx_desc_auto_clear = false,
        .fixed_mclk = 0
    };

    i2s_pin_config_t pin_config = {
        .bck_io_num = I2S_SCK,
        .ws_io_num = I2S_WS,
        .data_out_num = I2S_PIN_NO_CHANGE,
        .data_in_num = I2S_SD
    };

    if (i2s_driver_install(I2S_NUM_0, &i2s_config, 0, NULL) != ESP_OK) {
        Serial.println("Erreur installation driver I2S");
        return false;
    }

    if (i2s_set_pin(I2S_NUM_0, &pin_config) != ESP_OK) {
        Serial.println("Erreur configuration pins I2S");
        return false;
    }
    
    i2s_start(I2S_NUM_0);

    sampleBuffer = (int16_t*)malloc(bufferSize * sizeof(int16_t));
    if (!sampleBuffer) {
        Serial.println("Erreur allocation memoire audio");
        return false;
    }

    if (!rawBuffer) {
        rawBuffer = (int16_t*)malloc(rawBufferSize * sizeof(int16_t));
        if (!rawBuffer) {
            Serial.println("Erreur allocation memoire buffer brut");
            return false;
        }
    }

    initialized = true;
    Serial.println("ICS43434 initialise (44.1kHz, 16-bit, gain 5x)");
    return true;
}

//==============================================================
//  SAMPLE AUDIO
//==============================================================

bool AudioSensor::sample() {
    if (!initialized) {
        if (!begin()) {
            return false;
        }
    }

    size_t bytesRead = 0;
    unsigned long startTime = millis();
    
    uint32_t totalSamples = 0;
    long long sum = 0;
    int32_t maxValue = 0;

    while (millis() - startTime < SAMPLE_DURATION) {
        esp_task_wdt_reset();  // Reset watchdog pour éviter timeout
        
        i2s_read(I2S_NUM_0, sampleBuffer, bufferSize * sizeof(int16_t), &bytesRead, portMAX_DELAY);
        
        int samplesRead = bytesRead / sizeof(int16_t);
        
        for (int i = 0; i < samplesRead; i++) {
            int32_t amplified = (int32_t)(sampleBuffer[i] * AUDIO_GAIN);
            
            if (amplified > 32767) amplified = 32767;
            if (amplified < -32768) amplified = -32768;
            
            sum += abs(amplified);
            if (abs(amplified) > maxValue) maxValue = abs(amplified);
            totalSamples++;
        }
    }

    if (totalSamples > 0) {
        long average = sum / totalSamples;
        
        if (average > AUDIO_NOISE_FLOOR) {
            average -= AUDIO_NOISE_FLOOR;
        } else {
            average = 0;
        }
        
        avgLevel = (float)average / 10000.0;
        peakLevel = (float)maxValue / 32767.0;
        calculateMetrics();
        return true;
    }

    return false;
}

//==============================================================
//  SAMPLE 1 SECOND RAW AUDIO FOR AI
//==============================================================

bool AudioSensor::sample1Second() {
    if (!initialized) {
        if (!begin()) {
            return false;
        }
    }

    rawSamplesCount = 0;
    unsigned long startTime = millis();
    size_t bytesRead = 0;

    while ((millis() - startTime) < 1000 && rawSamplesCount < rawBufferSize) {
        esp_task_wdt_reset();
        i2s_read(I2S_NUM_0, sampleBuffer, bufferSize * sizeof(int16_t), &bytesRead, portMAX_DELAY);
        int samplesRead = bytesRead / sizeof(int16_t);

        int copyCount = samplesRead;
        if (rawSamplesCount + copyCount > rawBufferSize) {
            copyCount = rawBufferSize - rawSamplesCount;
        }
        if (copyCount > 0) {
            memcpy(rawBuffer + rawSamplesCount, sampleBuffer, copyCount * sizeof(int16_t));
            rawSamplesCount += copyCount;
        }
    }

    return (rawSamplesCount > 0);
}

const int16_t* AudioSensor::getRawAudioBuffer() const {
    return rawBuffer;
}

size_t AudioSensor::getRawBufferSampleCount() const {
    return rawSamplesCount;
}

//==============================================================
//  CALCULATE METRICS
//==============================================================

void AudioSensor::calculateMetrics() {
    float avgDB = 20 * log10(avgLevel + 0.0001);
    
    activity = constrain(map(avgDB * 10, -600, -200, 0, 100), 0, 100);
}

//==============================================================
//  PRINT DATA
//==============================================================

void AudioSensor::printData() {
    Serial.println("Audio:");
    Serial.printf("  Niveau moyen: %.4f\n", avgLevel);
    Serial.printf("  Pic: %.4f\n", peakLevel);
    Serial.printf("  Activite: %d/100\n", activity);
}

//==============================================================
//  SHUTDOWN
//==============================================================

void AudioSensor::shutdown() {
    if (initialized) {
        i2s_driver_uninstall(I2S_NUM_0);
        if (sampleBuffer) {
            free(sampleBuffer);
            sampleBuffer = nullptr;
        }
        if (rawBuffer) {
            free(rawBuffer);
            rawBuffer = nullptr;
        }
        initialized = false;
    }
}
