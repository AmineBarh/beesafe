#ifndef BEE_CLASSIFIER_H
#define BEE_CLASSIFIER_H

#include <Arduino.h>
#include <stdint.h>
#include "config.h"
// FIX START: Undefine the conflicting Arduino macro
#ifdef DEFAULT
  #undef DEFAULT
#endif
// FIX END
// TFLite Micro includes
#include "tensorflow/lite/micro/all_ops_resolver.h"
#include "tensorflow/lite/micro/micro_error_reporter.h"
#include "tensorflow/lite/micro/micro_interpreter.h"
#include "tensorflow/lite/schema/schema_generated.h"
#include "tensorflow/lite/version.h"

// Doivent etre les mêmes valeurs que celles utiliser pour l'entrainement du model
#define MFCC_COEFFS     16
#define MFCC_FRAMES     96

#define MODEL_INPUT_SIZE (MFCC_COEFFS * MFCC_FRAMES)

class BeeClassifier {
public:
    BeeClassifier();

    bool begin();
    // Retourne l'index correspondant à l'état de la rûche
    int predictHiveState(const int16_t* audio, size_t samples, float* confidence);
private:
    bool initialized;

    int8_t mfcc_input[MODEL_INPUT_SIZE];   // INT8 input
};

#endif