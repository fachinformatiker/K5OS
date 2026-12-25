/* Internet/gateway UI removed for K5OS v2.0 (stubs keep LTO links clean). */
#include "netui.h"

void NET_OnPart(const char *from, const char *data, int len) { (void)from; (void)data; (void)len; }
void NETUI_Open(void) {}
void NETUI_OpenAnswer(bool backToCaller) { (void)backToCaller; }
bool NETUI_Key(KEY_Code_t key, uint32_t now) { (void)key; (void)now; return false; }
void NETUI_SmsEvent(uint8_t ev, uint32_t now) { (void)ev; (void)now; }
void NETUI_Draw(uint32_t now) { (void)now; }
bool NETUI_Typing(void) { return false; }
bool NETUI_AnswerCame(void) { return true; }
void NETUI_PttBlocked(uint32_t now) { (void)now; }
bool NETUI_Waiting(void) { return false; }
uint32_t NET_GotMask(void) { return 0u; }
bool NETUI_TakeStarted(void) { return false; }
