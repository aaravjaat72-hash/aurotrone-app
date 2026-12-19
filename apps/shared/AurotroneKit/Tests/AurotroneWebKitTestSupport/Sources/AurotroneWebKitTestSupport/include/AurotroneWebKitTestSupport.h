#ifndef AUROTRONE_WEBKIT_TEST_SUPPORT_H
#define AUROTRONE_WEBKIT_TEST_SUPPORT_H

#import <WebKit/WebKit.h>

BOOL AurotroneWebKitTestSupportDidSuppressScreenTime(WKWebView * _Nonnull webView);

// Install only while the serialized permission boundary test owns the fixture.
BOOL AurotroneInstallSpeechAuthorizationFixture(void);
int AurotroneSpeechAuthorizationRequestCount(void);
void AurotroneRestoreSpeechAuthorizationFixture(void);

#endif
