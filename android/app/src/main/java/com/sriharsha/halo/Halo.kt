package com.sriharsha.halo

import android.content.Context
import android.graphics.Bitmap
import android.media.MediaMetadata
import android.media.session.MediaController
import android.media.session.PlaybackState
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.util.Base64
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.io.File
import java.security.MessageDigest
import java.util.concurrent.Executors

data class Track(val key: String, val title: String, val artist: String, val album: String, val dur: Long, val app: String,
                 val cover: String?, val coverBitmap: Bitmap?)

/**
 * What's playing, its lyrics and Halo's settings, shared by the island and the full-screen lyrics.
 * Android gives the exact song position (to the millisecond) with the time it was taken, so the lyrics clock is simply
 * "position P at time U, moving at speed S" — none of the guessing the desktop app needs for Apple Music on Windows.
 */
object Halo {
    private val main = Handler(Looper.getMainLooper())
    private val io = Executors.newSingleThreadExecutor()
    private lateinit var app: Context

    var stageOpen = false             // full-screen lyrics in front: the island steps aside
    var track: Track? = null; private set
    var playing = false; private set
    var basePos = 0L; private set      // song position (ms) ...
    var baseAt = 0L; private set       // ... at this wall-clock time (ms), like the desktop app
    private var speed = 1f
    var lyrics = LyricsResult("none"); private set
    private var controller: MediaController? = null
    private val listeners = mutableListOf<() -> Unit>()
    private val lyricCache = HashMap<String, LyricsResult>()

    fun init(c: Context) { if (!::app.isInitialized) { app = c.applicationContext; loadSettings() } }
    fun on(fn: () -> Unit) { listeners.add(fn) }
    fun off(fn: () -> Unit) { listeners.remove(fn) }
    private fun emit() = main.post { for (fn in listeners.toList()) fn() }

    fun pos(): Long {
        val p = if (playing) basePos + ((System.currentTimeMillis() - baseAt) * speed).toLong() else basePos
        val t = track
        return (if (t != null && t.dur > 0) minOf(p, t.dur) else p).coerceAtLeast(0)
    }
    /** Position used for the lyrics, with the timing fix from Settings (positive = sooner). */
    fun lyricPos(): Long {
        val t = track ?: return pos()
        val per = settings.optJSONObject("offsets")?.optLong(t.key, 0) ?: 0
        return pos() + per + settings.optLong("globalOffset", 0)
    }
    fun lineIndex(p: Long = lyricPos()): Int {
        val L = lyrics.lines; var lo = 0; var hi = L.size - 1; var ans = -1
        while (lo <= hi) { val m = (lo + hi) / 2; if (L[m].t <= p) { ans = m; lo = m + 1 } else hi = m - 1 }
        return ans
    }

    // ---------- media sessions ----------
    private val callbacks = HashMap<MediaController, MediaController.Callback>()

    /** The player sessions Android reports; the one playing (or else the first) is followed. */
    fun setSessions(list: List<MediaController>) {
        for ((c, cb) in callbacks) if (list.none { it.sessionToken == c.sessionToken }) c.unregisterCallback(cb)
        callbacks.keys.retainAll { k -> list.any { it.sessionToken == k.sessionToken } }
        for (c in list) if (callbacks.keys.none { it.sessionToken == c.sessionToken }) {
            val cb = object : MediaController.Callback() {
                override fun onPlaybackStateChanged(state: PlaybackState?) = pick()
                override fun onMetadataChanged(metadata: MediaMetadata?) = pick()
                override fun onSessionDestroyed() = pick()
            }
            c.registerCallback(cb, main); callbacks[c] = cb
        }
        pick()
    }
    private fun isPlaying(c: MediaController) = c.playbackState?.state == PlaybackState.STATE_PLAYING
    private fun pick() {
        val cs = callbacks.keys.toList()
        val chosen = cs.firstOrNull { isPlaying(it) && it.metadata != null }
            ?: controller?.takeIf { c -> cs.any { it.sessionToken == c.sessionToken } && c.metadata != null }
            ?: cs.firstOrNull { it.metadata != null }
        controller = chosen
        read(chosen)
    }

    private fun read(c: MediaController?) {
        val md = c?.metadata
        val title = md?.getString(MediaMetadata.METADATA_KEY_TITLE).orEmpty()
        if (c == null || md == null || title.isEmpty()) {
            if (track != null) { track = null; playing = false; lyrics = LyricsResult("none"); emit() }
            return
        }
        val artist = (md.getString(MediaMetadata.METADATA_KEY_ARTIST) ?: md.getString(MediaMetadata.METADATA_KEY_ALBUM_ARTIST)).orEmpty()
        val album = md.getString(MediaMetadata.METADATA_KEY_ALBUM).orEmpty()
        val dur = md.getLong(MediaMetadata.METADATA_KEY_DURATION)
        val key = "$title|$artist"
        val old = track
        if (old == null || old.key != key || (old.coverBitmap == null && art(md) != null) || (old.dur <= 0 && dur > 0)) {
            val bmp = art(md)
            track = Track(key, title, artist, album, dur, appName(c.packageName), bmp?.let { dataUrl(it) }, bmp)
            if (old?.key != key) fetchLyrics(track!!)
        }
        val st = c.playbackState
        playing = st?.state == PlaybackState.STATE_PLAYING
        speed = if (playing) (st?.playbackSpeed ?: 1f).takeIf { it > 0f } ?: 1f else 1f
        val now = System.currentTimeMillis()
        if (st != null && st.lastPositionUpdateTime > 0) {
            // the position was taken at lastPositionUpdateTime (on the boot clock): carry it forward to now
            val since = SystemClock.elapsedRealtime() - st.lastPositionUpdateTime
            basePos = st.position + if (playing) (since * speed).toLong() else 0
        } else basePos = st?.position ?: 0
        baseAt = now
        emit()
    }
    private fun art(md: MediaMetadata): Bitmap? =
        md.getBitmap(MediaMetadata.METADATA_KEY_ALBUM_ART) ?: md.getBitmap(MediaMetadata.METADATA_KEY_ART) ?: md.getBitmap(MediaMetadata.METADATA_KEY_DISPLAY_ICON)
    private fun dataUrl(b: Bitmap): String {
        val s = 300.0 / maxOf(b.width, b.height)
        val small = if (s < 1) Bitmap.createScaledBitmap(b, (b.width * s).toInt().coerceAtLeast(1), (b.height * s).toInt().coerceAtLeast(1), true) else b
        val out = ByteArrayOutputStream(); small.compress(Bitmap.CompressFormat.JPEG, 85, out)
        return "data:image/jpeg;base64," + Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP)
    }
    private fun appName(pkg: String) = when {
        pkg.contains("spotify") -> "Spotify"
        pkg.contains("apple") -> "Apple Music"
        pkg.contains("youtube") -> "YouTube Music"
        else -> try { app.packageManager.getApplicationLabel(app.packageManager.getApplicationInfo(pkg, 0)).toString() } catch (e: Exception) { pkg }
    }

    // player controls (from the lyrics screen's control bar)
    fun cmd(c: String) {
        val tc = controller?.transportControls ?: return
        val parts = c.trim().split(" ")
        when (parts[0]) {
            "toggle" -> if (playing) tc.pause() else tc.play()
            "next" -> tc.skipToNext()
            "prev" -> tc.skipToPrevious()
            "seek" -> parts.getOrNull(1)?.toLongOrNull()?.let { tc.seekTo(it); basePos = it; baseAt = System.currentTimeMillis(); emit() }
        }
    }

    // ---------- lyrics, cached on the phone so a song played before shows its lyrics straight away ----------
    private fun cacheFile(key: String): File {
        val h = MessageDigest.getInstance("SHA-1").digest(key.toByteArray()).joinToString("") { "%02x".format(it) }
        return File(File(app.filesDir, "lyrics").apply { mkdirs() }, "$h.json")
    }
    private fun fetchLyrics(t: Track) {
        lyricCache[t.key]?.let { lyrics = it; emit(); return }
        lyrics = LyricsResult("loading"); emit()
        io.execute {
            var r: LyricsResult
            try {
                val f = cacheFile(t.key)
                val saved = if (f.exists()) JSONObject(f.readText()) else null
                val fresh = saved != null && !(saved.optString("status") == "missing" && System.currentTimeMillis() - saved.optLong("at") > 3 * 86400000L)
                val lrc: String? = if (fresh) (if (saved!!.has("synced")) saved.getString("synced") else if (saved.optString("status") == "instrumental") "" else null)
                                   else Lyrics.find(t.title, t.artist, t.album, t.dur).also { found ->
                                       f.writeText(when { found == null -> JSONObject().put("status", "missing").put("at", System.currentTimeMillis())
                                                          found.isEmpty() -> JSONObject().put("status", "instrumental")
                                                          else -> JSONObject().put("synced", found) }.toString())
                                   }
                r = when { lrc == null -> LyricsResult("missing"); lrc.isEmpty() -> LyricsResult("instrumental"); else -> LyricsResult("ok", Lyrics.parse(lrc, t.dur)) }
                main.post { lyricCache[t.key] = r }
            } catch (e: Exception) {
                r = LyricsResult("error")   // no internet: tried again in 15 seconds
                main.postDelayed({ if (track?.key == t.key && lyrics.status == "error") fetchLyrics(t) }, 15000)
            }
            main.post { if (track?.key == t.key) { lyrics = r; emit() } }
        }
    }

    // ---------- settings (the same names the desktop app uses, so the shared page understands them) ----------
    var settings = JSONObject(); private set
    private val DEFAULTS = """{"color":"album","stageMode":"karaoke","glassPanels":true,"blobs":true,"beat":false,"textScale":1,
        "offsets":{},"globalOffset":0,"flowCard":true,"glassSize":1,"wordBg":"cover","viewBg":"auto","viewBgs":{},"panelNoBar":false,
        "lyricUnsung":"dim","lyricGlow":false,"panelViews":false,"edgeLight":"off","edgeColor":"lyric","glowStrength":1,"lineAnim":"bounce",
        "tourSeen":true,"tips":false,"escAction":"once","controlBar":"hover","lyricsExtra":"off","translateTo":"en","island":true,"realGlass":false}"""
    private fun prefs() = app.getSharedPreferences("halo", Context.MODE_PRIVATE)
    private fun loadSettings() {
        val s = JSONObject(DEFAULTS)
        try { val saved = JSONObject(prefs().getString("settings", "{}")!!); for (k in saved.keys()) s.put(k, saved.get(k)) } catch (e: Exception) { }
        settings = s
    }
    fun setSetting(k: String, v: Any?) {
        settings.put(k, v ?: JSONObject.NULL)
        val saved = try { JSONObject(prefs().getString("settings", "{}")!!) } catch (e: Exception) { JSONObject() }
        saved.put(k, v ?: JSONObject.NULL); prefs().edit().putString("settings", saved.toString()).apply()
        emit()
    }
    /** The per-song timing fix ([ and ] on the desktop), in steps. */
    fun nudge(d: Long) {
        val t = track ?: return
        val o = settings.optJSONObject("offsets") ?: JSONObject()
        o.put(t.key, o.optLong(t.key, 0) + d); setSetting("offsets", o)
    }

    // ---------- the state, in the shape the desktop app sends it to its pages ----------
    fun stateJson(): String = JSONObject().apply {
        put("track", track?.let { t -> JSONObject().put("key", t.key).put("title", t.title).put("artist", t.artist).put("album", t.album)
            .put("dur", t.dur).put("app", t.app).put("cover", t.cover ?: JSONObject.NULL) } ?: JSONObject.NULL)
        put("playing", playing); put("basePos", basePos); put("baseAt", baseAt)
        put("lyrics", Lyrics.toJson(lyrics)); put("settings", settings)
        put("timers", JSONObject().put("timerEnd", 0).put("timerMins", 0).put("sleepEnd", 0).put("sleepSong", false).put("focus", JSONObject.NULL))
        put("update", JSONObject.NULL); put("volume", JSONObject.NULL)
    }.toString()
}
