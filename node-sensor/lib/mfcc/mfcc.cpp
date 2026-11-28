#include "mfcc.h"
#include <math.h>
#include <string.h>
 
// =======================
//   FFT IMPLEMENTATION
// =======================
 
static void fft_compute(float* real, float* imag, int n)
{
    // Bit-reverse
    int j = 0;
    for (int i = 0; i < n; i++) {
        if (i < j) {
            float tr = real[i];
            float ti = imag[i];
            real[i] = real[j];
            imag[i] = imag[j];
            real[j] = tr;
            imag[j] = ti;
        }
        int m = n >> 1;
        while (m >= 1 && j >= m) {
            j -= m;
            m >>= 1;
        }
        j += m;
    }
 
    // Cooley–Tukey
    for (int s = 1; (1 << s) <= n; s++) {
        int m = 1 << s;
        float theta = -2.0f * (float)M_PI / m;
        float wm_real = cosf(theta);
        float wm_imag = sinf(theta);
 
        for (int k = 0; k < n; k += m) {
            float w_real = 1.0f;
            float w_imag = 0.0f;
            for (int j2 = 0; j2 < m / 2; j2++) {
                int t = k + j2;
                int u = t + m / 2;
 
                float xr = w_real * real[u] - w_imag * imag[u];
                float xi = w_real * imag[u] + w_imag * real[u];
 
                real[u] = real[t] - xr;
                imag[u] = imag[t] - xi;
                real[t] = real[t] + xr;
                imag[t] = imag[t] + xi;
 
                float wr = w_real * wm_real - w_imag * wm_imag;
                float wi = w_real * wm_imag + w_imag * wm_real;
                w_real = wr;
                w_imag = wi;
            }
        }
    }
}
 
// =======================
//     MEL FILTERBANK
// =======================
 
static float mel_filterbank[MFCC_NUM_FILTERS][MFCC_FFT_SIZE / 2];
static bool fb_initialized = false;
 
static float hz_to_mel(float hz) {
    return 2595.f * log10f(1.f + hz / 700.f);
}
static float mel_to_hz(float mel) {
    return 700.f * (powf(10.f, mel / 2595.f) - 1.f);
}
 
static void init_mel_bank()
{
    if (fb_initialized) return;
    fb_initialized = true;
 
    float nyquist = MFCC_SAMPLE_RATE / 2.0f;
 
    float mel_low = hz_to_mel(0);
    float mel_high = hz_to_mel(nyquist);
 
    float mel[MFCC_NUM_FILTERS + 2];
    for (int i = 0; i < MFCC_NUM_FILTERS + 2; i++)
        mel[i] = mel_low + (mel_high - mel_low) * i / (MFCC_NUM_FILTERS + 1);
 
    float hz[MFCC_NUM_FILTERS + 2];
    for (int i = 0; i < MFCC_NUM_FILTERS + 2; i++)
        hz[i] = mel_to_hz(mel[i]);
 
    int bins[MFCC_NUM_FILTERS + 2];
    for (int i = 0; i < MFCC_NUM_FILTERS + 2; i++)
        bins[i] = (int)floorf((MFCC_FFT_SIZE + 1) * hz[i] / MFCC_SAMPLE_RATE);
 
    memset(mel_filterbank, 0, sizeof(mel_filterbank));
 
    for (int i = 1; i <= MFCC_NUM_FILTERS; i++) {
        int left   = bins[i - 1];
        int center = bins[i];
        int right  = bins[i + 1];
 
        for (int k = left; k < center; k++)
            if (k >= 0 && k < MFCC_FFT_SIZE / 2)
                mel_filterbank[i - 1][k] = (k - left) / (float)(center - left + 1e-6f);
 
        for (int k = center; k < right; k++)
            if (k >= 0 && k < MFCC_FFT_SIZE / 2)
                mel_filterbank[i - 1][k] = (right - k) / (float)(right - center + 1e-6f);
    }
}
 
// =======================
//         DCT-II
// =======================
 
static void dct(const float* in, float* out)
{
    for (int k = 0; k < MFCC_NUM_COEFFS; k++) {
        float sum = 0.0f;
        for (int n = 0; n < MFCC_NUM_FILTERS; n++) {
            sum += in[n] * cosf((float)M_PI * k * (n + 0.5f) / MFCC_NUM_FILTERS);
        }
        out[k] = sum;
    }
}
 
// =======================
//        MFCC MAIN
// =======================
 
void compute_mfcc(
    const int16_t* audio,
    size_t numSamples,
    float* outMfcc,
    int* outFrames)
{
    int frameIndex = 0;

    // Move these from Stack to Static Memory (RAM)
    static float frame[MFCC_FRAME_LEN];
    static float real[MFCC_FFT_SIZE];
    static float imag[MFCC_FFT_SIZE];
    static float power[MFCC_FFT_SIZE / 2];
    static float melE[MFCC_NUM_FILTERS];
    static float coeffs[MFCC_NUM_COEFFS];
 
    for (int start = 0;
         start + MFCC_FRAME_LEN <= (int)numSamples &&
         frameIndex < MFCC_MAX_FRAMES;
         start += MFCC_FRAME_STEP)
    {
        // 1. Hamming window + normalisation int16 -> [-1,1]
        for (int i = 0; i < MFCC_FRAME_LEN; i++) {
            float w = 0.54f - 0.46f * cosf(2.0f * (float)M_PI * i / (MFCC_FRAME_LEN - 1));
            frame[i] = (audio[start + i] / 32768.0f) * w;
        }
 
        // zero pad
        for (int i = 0; i < MFCC_FRAME_LEN; i++) {
            real[i] = frame[i];
            imag[i] = 0.0f;
        }
        for (int i = MFCC_FRAME_LEN; i < MFCC_FFT_SIZE; i++) {
            real[i] = 0.0f;
            imag[i] = 0.0f;
        }
 
        // 2. FFT
        fft_compute(real, imag, MFCC_FFT_SIZE);
 
        // 3. Power spectrum
        float power[MFCC_FFT_SIZE / 2];
        for (int i = 0; i < MFCC_FFT_SIZE / 2; i++) {
            power[i] = real[i] * real[i] + imag[i] * imag[i];
        }
 
        // 4. Mel filtering + log
        float melE[MFCC_NUM_FILTERS];
        for (int f = 0; f < MFCC_NUM_FILTERS; f++) {
            float sum = 0.0f;
            for (int i = 0; i < MFCC_FFT_SIZE / 2; i++) {
                sum += power[i] * mel_filterbank[f][i];
            }
            melE[f] = logf(sum + 1e-6f);
        }
 
        // 5. DCT -> MFCC coeffs
        float coeffs[MFCC_NUM_COEFFS];
        dct(melE, coeffs);
 
        memcpy(&outMfcc[frameIndex * MFCC_NUM_COEFFS],
               coeffs,
               MFCC_NUM_COEFFS * sizeof(float));
 
        frameIndex++;
    }
 
    *outFrames = frameIndex;
}