/* Stripped for K5OS — frequency/tone copy scanner removed to save flash (Spectrum kept). */
#include "app/scanner.h"

DCS_CodeType_t   gScanCssResultType;
uint8_t          gScanCssResultCode;
bool             gScanSingleFrequency;
SCAN_SaveState_t gScannerSaveState;
uint8_t          gScanChannel;
uint32_t         gScanFrequency;
SCAN_CssState_t  gScanCssState;
uint8_t          gScanProgressIndicator;
bool             gScanUseCssResult;

void SCANNER_ProcessKeys(KEY_Code_t Key, bool bKeyPressed, bool bKeyHeld)
{
    (void)Key; (void)bKeyPressed; (void)bKeyHeld;
}

void SCANNER_Start(bool singleFreq) { (void)singleFreq; }
void SCANNER_Stop(void) {}
void SCANNER_TimeSlice10ms(void) {}
void SCANNER_TimeSlice500ms(void) {}
bool SCANNER_IsScanning(void) { return false; }
