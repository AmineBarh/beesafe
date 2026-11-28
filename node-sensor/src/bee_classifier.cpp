#include "bee_classifier.h"
#include "config.h"
#include "mfcc.h"
#include "BeeTrack_model.h"    // Ton modèle TFLite exporté en .h
#ifdef DEFAULT
  #undef DEFAULT
#endif
// 1. Ajoutez cet include tout en haut du fichier si ce n'est pas déjà fait
#include "tensorflow/lite/micro/kernels/micro_ops.h" 

#include "tensorflow/lite/c/common.h"
#include "tensorflow/lite/schema/schema_generated.h"
// #include "tensorflow/lite/micro/micro_op_resolver.h"
#include "tensorflow/lite/micro/all_ops_resolver.h"
// #include "tensorflow/lite/micro/micro_mutable_op_resolver.h"
#include "tensorflow/lite/micro/micro_interpreter.h"
#include "tensorflow/lite/micro/micro_error_reporter.h"
#include "tensorflow/lite/version.h" 
static const int TENSOR_ARENA_SIZE = 43 * 1024;
// static uint8_t tensor_arena[TENSOR_ARENA_SIZE];

static uint8_t tensor_arena[TENSOR_ARENA_SIZE] __attribute__((aligned(16)));
static const tflite::Model* model;
static tflite::MicroInterpreter* interpreter;
static TfLiteTensor* inputTensor;
static TfLiteTensor* outputTensor;
 
BeeClassifier::BeeClassifier() : initialized(false) {}
 
bool BeeClassifier::begin()
{
    Serial.println("Initialisation BeeClassifier...");
 
    
    // Charger le modèle TFLite
    model = tflite::GetModel(__BeeTrack_model_tflite);
    if (model->version() != TFLITE_SCHEMA_VERSION) {
        Serial.println("ERREUR: Version du modèle incompatible !");
        return false;
    }
 
    // Opérateurs nécessaires au CNN (MFCC -> Conv1D -> Dense -> Softmax)


    // 2. LE RÉSOLVEUR MAGIQUE (AllOpsResolver)
    // Comme vous avez corrigé le bug "DEFAULT" dans le .h, on peut enfin l'utiliser !
    // Il contient MUL, SHAPE, CONV2D, QUANTIZE... tout est dedans.
    static tflite::AllOpsResolver resolver;

    
    // Reporter d'erreurs
    static tflite::MicroErrorReporter micro_error_reporter;
    tflite::ErrorReporter* error_reporter = &micro_error_reporter;
    
    // Création de l’interpréteur
    static tflite::MicroInterpreter static_interpreter(
        model, resolver, tensor_arena, TENSOR_ARENA_SIZE, error_reporter
    );
    interpreter = &static_interpreter;
 
    // Allocation des tenseurs
    if (interpreter->AllocateTensors() != kTfLiteOk) {
        Serial.println("Echec allocation tenseurs !");
        return false;
    }
 
    inputTensor  = interpreter->input(0);
    outputTensor = interpreter->output(0);
 
    Serial.printf("TFLite input dims: %d\n", inputTensor->bytes);
    Serial.println("BeeClassifier prêt !");
    initialized = true;
    return true;
}
 
 
// ===============================================================
//        PREDICTION (1 seconde d’audio -> MFCC -> INT8 -> CNN)
// ===============================================================
 
// In bee_classifier.cpp - Updated for 5 classes and -20..20 normalization
int BeeClassifier::predictHiveState(const int16_t* audio, size_t samples, float* confidence) {
    if (!initialized) return -1;

    // 1. Extraction MFCC (uses your mfcc.cpp)
    static float mfcc_buffer[MFCC_COEFFS * MFCC_FRAMES];
    int frameCount = 0;
    compute_mfcc(audio, samples, mfcc_buffer, &frameCount);

    // 2. Matching Python: Clip, Normalize, and Quantize
    float input_scale = inputTensor->params.scale;
    int32_t input_zero_point = inputTensor->params.zero_point;

    for (int i = 0; i < (MFCC_COEFFS * MFCC_FRAMES); i++) {
        float x = mfcc_buffer[i];

        // --- MATCH PYTHON STEP 2: CLIP ---
        if (x > 20.0f) x = 20.0f;
        if (x < -20.0f) x = -20.0f;

        // --- MATCH PYTHON STEP 3: NORMALIZE ---
        x = x / 20.0f; // Now x is between -1.0 and 1.0

        // --- QUANTIZE TO INT8 ---
        int32_t q = (int32_t)(x / input_scale) + input_zero_point;
        inputTensor->data.int8[i] = (int8_t)constrain(q, -128, 127);
    }

    // 3. Inference
    if (interpreter->Invoke() != kTfLiteOk) return -1;

    // 4. Output Logic for 5 Classes
    int8_t max_score = -128;
    int best_class = 0;

    for (int i = 0; i < 5; i++) {
        int8_t score = outputTensor->data.int8[i];
        if (score > max_score) {
            max_score = score;
            best_class = i;
        }
    }

    // Convert INT8 score to 0.0-1.0 confidence
    if (confidence) {
        *confidence = (float)(max_score - outputTensor->params.zero_point) * outputTensor->params.scale;
    }

    return best_class;
}