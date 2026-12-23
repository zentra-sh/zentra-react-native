#import "AnalyticsNative.h"
#import <sys/utsname.h>

/**
 * AnalyticsNative (iOS) — device enrichment + native crash capture.
 *
 * Legacy RCTBridgeModule (works on both architectures via interop). Exposed to
 * JS as NativeModules.AnalyticsNative; consumed optionally by the SDK's
 * NativeBridge.
 *
 * NOTE: written without a macOS build environment — VERIFY ON A MAC before
 * release. Crash capture here covers Obj-C exceptions via
 * NSSetUncaughtExceptionHandler; most real iOS crashes are signals (SIGSEGV…)
 * which need a signal-safe handler or PLCrashReporter — that's a follow-up.
 */

static NSString *AnalyticsCrashDir(void) {
  NSString *caches = NSSearchPathForDirectoriesInDomains(NSCachesDirectory, NSUserDomainMask, YES).firstObject;
  return [caches stringByAppendingPathComponent:@"analytics_crashes"];
}

static NSString *AnalyticsISONow(void) {
  NSDateFormatter *f = [[NSDateFormatter alloc] init];
  f.dateFormat = @"yyyy-MM-dd'T'HH:mm:ss.SSS'Z'";
  f.timeZone = [NSTimeZone timeZoneWithAbbreviation:@"UTC"];
  return [f stringFromDate:[NSDate date]];
}

static void AnalyticsHandleException(NSException *exception) {
  @try {
    NSString *dir = AnalyticsCrashDir();
    [[NSFileManager defaultManager] createDirectoryAtPath:dir withIntermediateDirectories:YES attributes:nil error:nil];
    NSString *idStr = [[NSUUID UUID] UUIDString];
    NSDictionary *rec = @{
      @"id": idStr,
      @"type": exception.name ?: @"NSException",
      @"message": exception.reason ?: @"",
      @"stack": [exception.callStackSymbols componentsJoinedByString:@"\n"] ?: @"",
      @"timestamp": AnalyticsISONow(),
      @"isFatal": @YES,
    };
    NSData *data = [NSJSONSerialization dataWithJSONObject:rec options:0 error:nil];
    if (data) {
      NSString *path = [dir stringByAppendingPathComponent:[idStr stringByAppendingString:@".json"]];
      [data writeToFile:path atomically:YES];
    }
  } @catch (__unused NSException *e) {
    // never mask the original crash
  }
}

// Install the uncaught-exception handler at image load. We can't use +load for
// this: RCT_EXPORT_MODULE() below already synthesizes a +load (it registers the
// module with React Native), and a second +load in the same @implementation is
// a "duplicate declaration of method 'load'" compile error. A file-scope
// constructor runs at image-load time just the same.
__attribute__((constructor)) static void AnalyticsInstallExceptionHandler(void) {
  NSSetUncaughtExceptionHandler(&AnalyticsHandleException);
}

@implementation AnalyticsNative

RCT_EXPORT_MODULE();

+ (BOOL)requiresMainQueueSetup {
  return NO;
}

RCT_EXPORT_METHOD(getDeviceInfo:(RCTPromiseResolveBlock)resolve
                  rejecter:(RCTPromiseRejectBlock)reject) {
  @try {
    struct utsname systemInfo;
    uname(&systemInfo);
    NSString *identifier = [NSString stringWithCString:systemInfo.machine
                                              encoding:NSUTF8StringEncoding];
    if (identifier == nil) {
      identifier = @"";
    }

    BOOL isSimulator = NO;
#if TARGET_OS_SIMULATOR
    isSimulator = YES;
#endif

    unsigned long long totalMemory = [NSProcessInfo processInfo].physicalMemory;

    // App identity from the main bundle. This is the ONLY correct source for
    // React Native CLI projects: they set the version in Xcode / Info.plist
    // (MARKETING_VERSION → CFBundleShortVersionString) and never touch
    // app.json, so reading app.json would report nothing or something stale.
    NSDictionary *info = [[NSBundle mainBundle] infoDictionary];
    NSString *appVersion = info[@"CFBundleShortVersionString"] ?: @"";
    NSString *appBuild = info[@"CFBundleVersion"] ?: @"";
    NSString *appNamespace = [[NSBundle mainBundle] bundleIdentifier] ?: @"";
    NSString *appName = info[@"CFBundleDisplayName"] ?: (info[@"CFBundleName"] ?: @"");

    resolve(@{
      @"model": identifier,
      @"modelName": identifier, // TODO: map "iPhone16,2" → "iPhone 15 Pro Max"
      @"brand": @"Apple",
      @"manufacturer": @"Apple",
      @"isEmulator": @(isSimulator),
      @"carrier": [NSNull null], // CTCarrier deprecated on iOS 16+ → omit
      @"totalMemoryBytes": @(totalMemory),
      @"appVersion": appVersion,
      @"appBuild": appBuild,
      @"appNamespace": appNamespace,
      @"appName": appName,
    });
  } @catch (NSException *exception) {
    reject(@"device_info_error", exception.reason, nil);
  }
}

RCT_EXPORT_METHOD(getPendingCrashes:(RCTPromiseResolveBlock)resolve
                  rejecter:(RCTPromiseRejectBlock)reject) {
  @try {
    NSMutableArray *out = [NSMutableArray array];
    NSString *dir = AnalyticsCrashDir();
    NSFileManager *fm = [NSFileManager defaultManager];
    NSArray<NSString *> *files = [fm contentsOfDirectoryAtPath:dir error:nil];
    for (NSString *name in files) {
      if (![name hasSuffix:@".json"]) continue;
      NSString *path = [dir stringByAppendingPathComponent:name];
      NSData *data = [NSData dataWithContentsOfFile:path];
      if (!data) continue;
      id obj = [NSJSONSerialization JSONObjectWithData:data options:0 error:nil];
      if ([obj isKindOfClass:[NSDictionary class]]) {
        [out addObject:obj];
      } else {
        [fm removeItemAtPath:path error:nil]; // corrupt → drop
      }
    }
    resolve(out);
  } @catch (NSException *exception) {
    reject(@"pending_crashes_error", exception.reason, nil);
  }
}

RCT_EXPORT_METHOD(markCrashesSent:(NSArray *)ids
                  resolver:(RCTPromiseResolveBlock)resolve
                  rejecter:(RCTPromiseRejectBlock)reject) {
  @try {
    NSString *dir = AnalyticsCrashDir();
    NSFileManager *fm = [NSFileManager defaultManager];
    for (id idObj in ids) {
      NSString *path = [dir stringByAppendingPathComponent:[NSString stringWithFormat:@"%@.json", idObj]];
      [fm removeItemAtPath:path error:nil];
    }
    resolve(nil);
  } @catch (NSException *exception) {
    reject(@"mark_crashes_error", exception.reason, nil);
  }
}

RCT_EXPORT_METHOD(crashForTesting) {
  @throw [NSException exceptionWithName:@"AnalyticsTestCrash"
                                reason:@"Analytics test native crash"
                              userInfo:nil];
}

@end
