package com.sriharsha.halo

import android.annotation.SuppressLint
import android.app.Activity
import android.graphics.Color
import android.os.Build
import android.os.Bundle
import android.view.WindowInsets
import android.view.WindowInsetsController
import android.view.WindowManager
import android.webkit.JavascriptInterface
import android.webkit.WebView
import org.json.JSONObject
import org.json.JSONTokener

/**
 * Full-screen lyrics: the desktop app's own full-screen page (stage.html, copied in at build time), in a web view.
 * The page talks to "window.halo"; android-shim.js provides it and passes the calls to the bridge below.
 */
class LyricsActivity : Activity() {
    private lateinit var web: WebView
    private val push: () -> Unit = { if (::web.isInitialized) web.evaluateJavascript("window.__haloState && window.__haloState(${Halo.stateJson()})", null) }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(b: Bundle?) {
        super.onCreate(b)
        Halo.init(this)
        if (!Licence.status(this).ok) { finish(); return }
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        web = WebView(this)
        web.setBackgroundColor(Color.BLACK)
        web.settings.javaScriptEnabled = true
        web.settings.domStorageEnabled = true
        web.settings.allowFileAccess = true
        web.settings.mediaPlaybackRequiresUserGesture = true
        web.addJavascriptInterface(Bridge(), "HaloNative")
        web.webChromeClient = object : android.webkit.WebChromeClient() {
            override fun onConsoleMessage(m: android.webkit.ConsoleMessage): Boolean {
                android.util.Log.println(if (m.messageLevel() == android.webkit.ConsoleMessage.MessageLevel.ERROR) android.util.Log.ERROR else android.util.Log.INFO,
                    "HaloWeb", "${m.message()} (${m.sourceId().substringAfterLast('/')}:${m.lineNumber()})")
                return true
            }
        }
        setContentView(web)
        web.loadUrl("file:///android_asset/web/stage.html")
        Halo.on(push)
    }

    override fun onResume() { super.onResume(); Halo.stageOpen = true; hideBars() }
    override fun onPause() { Halo.stageOpen = false; super.onPause() }
    override fun onWindowFocusChanged(f: Boolean) { super.onWindowFocusChanged(f); if (f) hideBars() }
    private fun hideBars() {
        if (Build.VERSION.SDK_INT >= 30) {
            window.insetsController?.let { it.hide(WindowInsets.Type.systemBars()); it.systemBarsBehavior = WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE }
        } else {
            @Suppress("DEPRECATION")
            window.decorView.systemUiVisibility = (android.view.View.SYSTEM_UI_FLAG_FULLSCREEN or android.view.View.SYSTEM_UI_FLAG_HIDE_NAVIGATION or android.view.View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY)
        }
    }

    override fun onDestroy() {
        Halo.off(push)
        if (::web.isInitialized) { web.removeJavascriptInterface("HaloNative"); web.destroy() }
        super.onDestroy()
    }

    /** What the page can ask of the app. Called on a background thread, so anything that changes state goes to the main thread. */
    inner class Bridge {
        @JavascriptInterface fun getState(): String = Halo.stateJson()
        @JavascriptInterface fun cmd(c: String) = runOnUiThread { Halo.cmd(c) }
        @JavascriptInterface fun setSetting(k: String, json: String) = runOnUiThread {
            val v = try { JSONTokener(json).nextValue() } catch (e: Exception) { null }
            Halo.setSetting(k, if (v == JSONObject.NULL) null else v)
        }
        @JavascriptInterface fun nudge(d: Double) = runOnUiThread { Halo.nudge(d.toLong()) }
        @JavascriptInterface fun close() = runOnUiThread { finish() }
    }
}
