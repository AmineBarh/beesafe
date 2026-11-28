#ifndef MFCC_H
#define MFCC_H
 
#include <Arduino.h>
 
#define MFCC_SAMPLE_RATE      16000
#define MFCC_FRAME_LEN        400      // 25ms * 16000
#define MFCC_FRAME_STEP       160      // 10ms * 16000
#define MFCC_FFT_SIZE         512
#define MFCC_NUM_FILTERS      16
#define MFCC_NUM_COEFFS       16
#define MFCC_MAX_FRAMES       96
 
void compute_mfcc(
    const int16_t* audio,
    size_t numSamples,
    float* outMfcc,      // 16 × 100
    int* outFrames
);
 
#endif