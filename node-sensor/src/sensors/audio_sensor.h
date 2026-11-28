#ifndef AUDIO_SENSOR_H
#define AUDIO_SENSOR_H

//==============================================================
//  AUDIO SENSOR MODULE
//  
//  DESCRIPTION :
//  Gère le microphone ICS43434 pour mesurer l'activité sonore.
//  Utilise le bus I2S pour échantillonner à 44.1 kHz.
//  Calcule le niveau moyen et peak pour détecter l'activité
//  de la ruche (bourdonnement, essaimage).
//  Applique un gain et filtre le bruit de fond.
//
//  UTILISATION :
//  - Échantillonnage 44.1 kHz pendant 2 secondes
//  - Calcul niveau moyen (avgLevel) et pic (peakLevel)
//  - Indice d'activité 0-100
//==============================================================

#include <driver/i2s.h>

//==============================================================
//  AUDIO SENSOR CLASS
//==============================================================

class AudioSensor {
private:
    bool initialized;
    int16_t* sampleBuffer;
    size_t bufferSize;
    int16_t* rawBuffer;
    size_t rawBufferSize;
    size_t rawSamplesCount;

public:
    float avgLevel;
    float peakLevel;
    uint16_t activity;

    AudioSensor();
    ~AudioSensor();
    bool begin();
    bool sample();
    bool sample1Second();
    const int16_t* getRawAudioBuffer() const;
    size_t getRawBufferSampleCount() const;
    void calculateMetrics();
    void printData();
    void shutdown();
};

#endif
