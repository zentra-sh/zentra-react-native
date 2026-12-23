package com.analytics

import android.app.ActivityManager
import android.content.Context
import android.os.Build
import android.telephony.TelephonyManager
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.ReadableArray
import com.facebook.react.bridge.WritableMap
import org.json.JSONObject
import java.io.File
import java.io.PrintWriter
import java.io.StringWriter
import java.text.SimpleDateFormat
import java.util.Locale
import java.util.TimeZone
import java.util.UUID

/**
 * AnalyticsNative — native device enrichment the JS layer can't read on its own.
 *
 * Exposed to JS as `NativeModules.AnalyticsNative`. The SDK's NativeBridge reads
 * it optionally, so this module is purely additive: without it the SDK still
 * runs. Later phases (crash capture, cold-start, install referrer) add more
 * @ReactMethods to this same module.
 */
class AnalyticsNativeModule(private val reactContext: ReactApplicationContext) :
  ReactContextBaseJavaModule(reactContext) {

  init {
    installCrashHandler()
  }

  override fun getName(): String = NAME

  @ReactMethod
  fun getDeviceInfo(promise: Promise) {
    try {
      val map: WritableMap = Arguments.createMap()
      map.putString("model", Build.MODEL ?: "")
      map.putString("modelName", Build.MODEL ?: "")
      map.putString("brand", Build.BRAND ?: "")
      map.putString("manufacturer", Build.MANUFACTURER ?: "")
      map.putBoolean("isEmulator", isProbablyEmulator())
      val carrier = carrierName()
      if (carrier != null) map.putString("carrier", carrier) else map.putNull("carrier")
      map.putDouble("totalMemoryBytes", totalMemoryBytes().toDouble())

      // App identity straight from the installed package. This is the ONLY
      // source that is right for React Native CLI projects: they set
      // versionName/versionCode in android/app/build.gradle and never touch
      // app.json, so reading app.json would report nothing (or something
      // stale). PackageManager reports what was actually installed.
      appInfo(map)

      promise.resolve(map)
    } catch (e: Exception) {
      promise.reject("device_info_error", e)
    }
  }

  /**
   * App name / version / build / package, read from the installed package.
   *
   * versionName and versionCode come from android/app/build.gradle at build
   * time, which is where CLI projects actually set them. Failures are
   * swallowed per-field: app metadata is a nice-to-have and must never break
   * the whole device-info call.
   */
  private fun appInfo(map: WritableMap) {
    try {
      val ctx = reactApplicationContext
      val pm = ctx.packageManager
      val pkg = ctx.packageName
      val info = pm.getPackageInfo(pkg, 0)

      map.putString("appNamespace", pkg)
      map.putString("appVersion", info.versionName ?: "")

      val code =
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) info.longVersionCode
        else @Suppress("DEPRECATION") info.versionCode.toLong()
      map.putString("appBuild", code.toString())

      val label = ctx.applicationInfo.loadLabel(pm)?.toString()
      if (!label.isNullOrEmpty()) map.putString("appName", label)
    } catch (_: Exception) {
      // Leave the fields absent — the JS side falls back to config/app.json.
    }
  }

  /** SIM operator name — no runtime permission required for the operator name. */
  private fun carrierName(): String? {
    return try {
      val tm = reactContext.getSystemService(Context.TELEPHONY_SERVICE) as? TelephonyManager
      val name = tm?.networkOperatorName
      if (name.isNullOrBlank()) null else name
    } catch (e: Exception) {
      null
    }
  }

  private fun totalMemoryBytes(): Long {
    return try {
      val am = reactContext.getSystemService(Context.ACTIVITY_SERVICE) as ActivityManager
      val mi = ActivityManager.MemoryInfo()
      am.getMemoryInfo(mi)
      mi.totalMem
    } catch (e: Exception) {
      0L
    }
  }

  /** Heuristic emulator detection — the standard Build.* fingerprint checks. */
  private fun isProbablyEmulator(): Boolean {
    val fp = Build.FINGERPRINT ?: ""
    val model = Build.MODEL ?: ""
    val manufacturer = Build.MANUFACTURER ?: ""
    val brand = Build.BRAND ?: ""
    val device = Build.DEVICE ?: ""
    val product = Build.PRODUCT ?: ""
    val hardware = Build.HARDWARE ?: ""
    return fp.startsWith("generic") ||
      fp.startsWith("unknown") ||
      model.contains("google_sdk") ||
      model.contains("Emulator") ||
      model.contains("Android SDK built for") ||
      manufacturer.contains("Genymotion") ||
      (brand.startsWith("generic") && device.startsWith("generic")) ||
      product.contains("sdk") ||
      product.contains("emulator") ||
      product.contains("simulator") ||
      hardware.contains("goldfish") ||
      hardware.contains("ranchu")
  }

  // ─── Native crash capture ──────────────────────────────────────────────

  /** Crashes persisted on a previous launch — the SDK reports them on next init. */
  @ReactMethod
  fun getPendingCrashes(promise: Promise) {
    try {
      val arr = Arguments.createArray()
      crashDir().listFiles { f -> f.name.endsWith(".json") }?.forEach { f ->
        try {
          val obj = JSONObject(f.readText())
          val map = Arguments.createMap()
          map.putString("id", obj.optString("id"))
          map.putString("type", obj.optString("type"))
          map.putString("message", obj.optString("message"))
          map.putString("stack", obj.optString("stack"))
          map.putString("timestamp", obj.optString("timestamp"))
          map.putBoolean("isFatal", obj.optBoolean("isFatal", true))
          arr.pushMap(map)
        } catch (e: Exception) {
          f.delete() // corrupt record — drop it
        }
      }
      promise.resolve(arr)
    } catch (e: Exception) {
      promise.reject("pending_crashes_error", e)
    }
  }

  @ReactMethod
  fun markCrashesSent(ids: ReadableArray, promise: Promise) {
    try {
      val dir = crashDir()
      for (i in 0 until ids.size()) {
        val id = ids.getString(i) ?: continue
        File(dir, "$id.json").delete()
      }
      promise.resolve(null)
    } catch (e: Exception) {
      promise.reject("mark_crashes_error", e)
    }
  }

  /** Test helper — throws to exercise the crash handler end-to-end. */
  @ReactMethod
  fun crashForTesting() {
    throw RuntimeException("Analytics test native crash")
  }

  private fun installCrashHandler() {
    val previous = Thread.getDefaultUncaughtExceptionHandler()
    Thread.setDefaultUncaughtExceptionHandler { thread, throwable ->
      try {
        persistCrash(throwable)
      } catch (e: Throwable) {
        // Never mask the original crash.
      }
      // Chain to the existing handler so the app still crashes / RN red-box works.
      previous?.uncaughtException(thread, throwable)
    }
  }

  private fun persistCrash(t: Throwable) {
    val dir = crashDir()
    if (!dir.exists()) dir.mkdirs()
    val sw = StringWriter()
    t.printStackTrace(PrintWriter(sw))
    val id = UUID.randomUUID().toString()
    val obj = JSONObject()
    obj.put("id", id)
    obj.put("type", t.javaClass.simpleName ?: "Exception")
    obj.put("message", t.message ?: t.javaClass.name)
    obj.put("stack", sw.toString())
    obj.put("timestamp", isoNow())
    obj.put("isFatal", true)
    File(dir, "$id.json").writeText(obj.toString())
  }

  private fun crashDir(): File = File(reactContext.filesDir, CRASH_DIR)

  private fun isoNow(): String {
    val fmt = SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", Locale.US)
    fmt.timeZone = TimeZone.getTimeZone("UTC")
    return fmt.format(java.util.Date())
  }

  companion object {
    const val NAME = "AnalyticsNative"
    private const val CRASH_DIR = "analytics_crashes"
  }
}
