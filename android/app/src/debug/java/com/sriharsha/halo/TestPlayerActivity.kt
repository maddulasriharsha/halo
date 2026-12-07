package com.sriharsha.halo

import android.app.Activity
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.LinearGradient
import android.graphics.Paint
import android.graphics.Shader
import android.media.MediaMetadata
import android.media.session.MediaSession
import android.media.session.PlaybackState
import android.os.Bundle
import android.os.SystemClock
import android.widget.Button
import android.widget.LinearLayout
import android.widget.TextView

/**
 * Debug builds only. A pretend player: a media session for a real song (no sound), so Halo can be tested on an
 * emulator exactly as it would follow Spotify or Apple Music. Can start at any position, pause, skip to a second song.
 */
class TestPlayerActivity : Activity() {
    private lateinit var session: MediaSession
    private val songs = listOf(
        Triple("Faded", "Alan Walker", 212000L),
        Triple("Shape of You", "Ed Sheeran", 233000L),
    )
    private var idx = 0
    private var pos = 0L
    private var playing = false
    private lateinit var info: TextView

    override fun onCreate(b: Bundle?) {
        super.onCreate(b)
        session = MediaSession(this, "HaloTestPlayer")
        session.setCallback(object : MediaSession.Callback() {
            override fun onPlay() = setPlaying(true)
            override fun onPause() = setPlaying(false)
            override fun onSkipToNext() = load((idx + 1) % songs.size, 0)
            override fun onSkipToPrevious() = load((idx + songs.size - 1) % songs.size, 0)
            override fun onSeekTo(p: Long) { pos = now0(); pos = p; publish() }
        })
        session.isActive = true
        info = TextView(this).apply { setTextColor(Color.WHITE); textSize = 16f; setPadding(40, 60, 40, 30) }
        val col = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; addView(info) }
        fun btn(t: String, f: () -> Unit) = col.addView(Button(this).apply { text = t; isAllCaps = false; setOnClickListener { f() } })
        btn("Play / pause") { setPlaying(!playing) }
        btn("Start song at 0:20") { load(idx, 20000); setPlaying(true) }
        btn("Next song") { load((idx + 1) % songs.size, 0); setPlaying(true) }
        setContentView(col)
        load(0, 20000); setPlaying(true)
        // a pretend player can also be driven from adb: am start -n ... --es cmd pause|play|next|seek --el pos 60000
        handle(intent)
    }
    override fun onNewIntent(i: android.content.Intent) { super.onNewIntent(i); handle(i) }
    private fun handle(i: android.content.Intent?) {
        // --es server http://10.0.2.2:8788 points this debug build's licence checks at a key server on the computer
        i?.getStringExtra("server")?.let { getSharedPreferences("licence", MODE_PRIVATE).edit().putString("testServer", it.ifBlank { null }).apply() }
        when (i?.getStringExtra("cmd")) {
            "pause" -> setPlaying(false); "play" -> setPlaying(true)
            "next" -> { load((idx + 1) % songs.size, 0); setPlaying(true) }
            "seek" -> { pos = i.getLongExtra("pos", 0); publish() }
        }
    }

    private var startedAt = 0L
    private fun now0() = minOf(songs[idx].third, if (playing) pos + (SystemClock.elapsedRealtime() - startedAt) else pos)
    private fun setPlaying(p: Boolean) { pos = now0(); playing = p; publish() }
    private fun load(i: Int, at: Long) {
        idx = i; pos = at
        val (title, artist, dur) = songs[i]
        val art = Bitmap.createBitmap(300, 300, Bitmap.Config.ARGB_8888).also {
            Canvas(it).drawRect(0f, 0f, 300f, 300f, Paint().apply { shader = LinearGradient(0f, 0f, 300f, 300f, if (i == 0) 0xff1e3c72.toInt() else 0xffff6a3d.toInt(), if (i == 0) 0xff6dd5ed.toInt() else 0xff8a2387.toInt(), Shader.TileMode.CLAMP) })
        }
        session.setMetadata(MediaMetadata.Builder()
            .putString(MediaMetadata.METADATA_KEY_TITLE, title).putString(MediaMetadata.METADATA_KEY_ARTIST, artist)
            .putString(MediaMetadata.METADATA_KEY_ALBUM, title).putLong(MediaMetadata.METADATA_KEY_DURATION, dur)
            .putBitmap(MediaMetadata.METADATA_KEY_ALBUM_ART, art).build())
        publish()
    }
    private fun publish() {
        startedAt = SystemClock.elapsedRealtime()
        session.setPlaybackState(PlaybackState.Builder()
            .setActions(PlaybackState.ACTION_PLAY or PlaybackState.ACTION_PAUSE or PlaybackState.ACTION_PLAY_PAUSE or PlaybackState.ACTION_SEEK_TO or PlaybackState.ACTION_SKIP_TO_NEXT or PlaybackState.ACTION_SKIP_TO_PREVIOUS)
            .setState(if (playing) PlaybackState.STATE_PLAYING else PlaybackState.STATE_PAUSED, pos, if (playing) 1f else 0f, startedAt).build())
        info.text = "Test player (debug only)\n\n${songs[idx].first} — ${songs[idx].second}\n${if (playing) "Playing" else "Paused"} from ${pos / 1000}s"
    }
    override fun onDestroy() { session.release(); super.onDestroy() }
}
