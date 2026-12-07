package com.sriharsha.halo

import android.annotation.SuppressLint
import android.content.Context
import android.os.Build
import android.provider.Settings
import android.util.Base64
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest
import kotlin.math.ceil

/**
 * The licence, the same way the desktop app does it (license.js): the key is activated once with the key server, which
 * sends back a licence signed with its private key. Halo keeps only that signed licence (never the key), checks the
 * signature with the public key, and checks in with the server now and then. A key switched off or a phone removed on the
 * admin page stops working; without internet a licence stays good for 30 days; a trial ends on its date even offline.
 */
object Licence {
    const val SERVER = "https://halo-keys.halo-keys.workers.dev"
    private val PUBLIC_KEY = Base64.decode("MCowBQYDK2VwAyEAI/V886CdEQpAuVVYUdCcAu+BdZJ39YZUwD/h0TQ59ms=", Base64.DEFAULT).takeLast(32).toByteArray()
    private const val DAY = 86400000L

    data class Status(val ok: Boolean, val kind: String? = null, val reason: String = "none", val daysLeft: Int = 0, val ends: Long = 0)

    @SuppressLint("HardwareIds")
    fun device(c: Context): String {
        val raw = Settings.Secure.getString(c.contentResolver, Settings.Secure.ANDROID_ID) ?: (Build.MANUFACTURER + Build.MODEL)
        return MessageDigest.getInstance("SHA-256").digest(("halo:android:" + raw.lowercase()).toByteArray())
            .joinToString("") { "%02x".format(it) }.take(32)
    }

    private fun prefs(c: Context) = c.getSharedPreferences("licence", Context.MODE_PRIVATE)

    /** The licence's contents if its signature is the key server's, else null. */
    private fun read(token: String?): JSONObject? {
        val parts = (token ?: return null).split(".")
        if (parts.size != 2) return null
        return try {
            val sig = Base64.decode(parts[1], Base64.URL_SAFE or Base64.NO_WRAP or Base64.NO_PADDING)
            if (!Ed25519.verify(PUBLIC_KEY, parts[0].toByteArray(), sig)) null
            else JSONObject(String(Base64.decode(parts[0], Base64.URL_SAFE or Base64.NO_WRAP or Base64.NO_PADDING)))
        } catch (e: Exception) { null }
    }

    fun status(c: Context): Status {
        val p = prefs(c)
        val l = read(p.getString("licence", null)) ?: return Status(false, reason = if (p.contains("lost")) p.getString("lost", "none")!! else "none")
        if (l.optString("device") != device(c)) return Status(false, reason = "invalid")
        // if the clock is turned back, Halo keeps the latest time it has seen
        val seen = p.getLong("seen", 0)
        val now = maxOf(System.currentTimeMillis(), seen)
        if (System.currentTimeMillis() > seen + 60000) p.edit().putLong("seen", System.currentTimeMillis()).apply()
        val expires = l.optLong("expires", 0)
        if (expires > 0 && now >= expires) return Status(false, "trial", "expired", ends = expires)
        if (now > l.optLong("until", 0)) return Status(false, l.optString("kind"), "offline")
        if (l.optString("kind") == "perm") return Status(true, "perm")
        return Status(true, "trial", daysLeft = ceil((expires - now) / DAY.toDouble()).toInt(), ends = expires)
    }

    /** Debug builds can be pointed at a key server on the computer (the debug-only test player sets it); release builds never. */
    private fun server(c: Context): String {
        val debug = c.applicationInfo.flags and android.content.pm.ApplicationInfo.FLAG_DEBUGGABLE != 0
        return (if (debug) prefs(c).getString("testServer", null) else null) ?: SERVER
    }

    private fun call(ctx: Context, path: String, body: JSONObject): JSONObject = try {
        val c = URL(server(ctx) + path).openConnection() as HttpURLConnection
        c.requestMethod = "POST"; c.doOutput = true; c.connectTimeout = 15000; c.readTimeout = 15000
        c.setRequestProperty("content-type", "application/json")
        c.outputStream.use { it.write(body.toString().toByteArray()) }
        val s = (if (c.responseCode < 400) c.inputStream else c.errorStream).bufferedReader().readText()
        JSONObject(s)
    } catch (e: Exception) {
        JSONObject().put("ok", false).put("net", true).put("error", "Couldn't reach the licence server. Check the internet connection and try again.")
    }

    /** Activates a typed key. Runs network: call it off the main thread. Returns null when it worked, else the message to show. */
    fun activate(c: Context, key: String): String? {
        val k = key.uppercase().replace(Regex("[^A-Z0-9]"), "")
        if (k.length != 16) return "A key has 16 letters and numbers."
        val r = call(c, "/api/activate", JSONObject().put("key", k).put("device", device(c)).put("name", Build.MANUFACTURER + " " + Build.MODEL)
            .put("os", "android").put("version", version(c)))
        if (!r.optBoolean("ok")) return r.optString("error", "That key didn't work.")
        val lic = r.optString("licence")
        if (read(lic) == null) return "The licence server sent something unexpected. Try again later."
        prefs(c).edit().putString("licence", lic).putLong("seen", System.currentTimeMillis()).remove("lost").apply()
        return null
    }

    /** Checks in with the server and keeps the fresh licence. Runs network: call it off the main thread. */
    fun refresh(c: Context) {
        val p = prefs(c)
        val lic = p.getString("licence", null) ?: return
        val r = call(c, "/api/check", JSONObject().put("licence", lic).put("version", version(c)))
        if (r.optBoolean("ok") && read(r.optString("licence")) != null) p.edit().putString("licence", r.getString("licence")).putLong("checked", System.currentTimeMillis()).apply()
        else if (!r.optBoolean("net") && r.has("code")) p.edit().remove("licence").putString("lost", r.getString("code")).apply() // switched off, removed or ended
    }
    fun refreshDue(c: Context) = System.currentTimeMillis() - prefs(c).getLong("checked", 0) > 6 * 3600000L

    private fun version(c: Context) = try { "android-" + c.packageManager.getPackageInfo(c.packageName, 0).versionName } catch (e: Exception) { "android" }
}
