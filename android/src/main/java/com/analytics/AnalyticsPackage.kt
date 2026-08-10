package com.analytics

import com.facebook.react.ReactPackage
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.uimanager.ViewManager

/**
 * Registers the SDK's native modules.
 *
 * A classic ReactPackage (works on the old architecture and via the New
 * Architecture's TurboModule interop). Currently registers AnalyticsNative,
 * which provides device enrichment; later native phases (crash, cold-start,
 * install referrer) extend that same module.
 */
class AnalyticsPackage : ReactPackage {
  override fun createNativeModules(reactContext: ReactApplicationContext): List<NativeModule> =
    listOf(AnalyticsNativeModule(reactContext))

  override fun createViewManagers(reactContext: ReactApplicationContext): List<ViewManager<*, *>> =
    emptyList()
}
