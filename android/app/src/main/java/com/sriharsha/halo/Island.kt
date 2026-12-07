package com.sriharsha.halo

import android.content.Context
import android.content.Intent
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Outline
import android.graphics.Paint
import android.graphics.PixelFormat
import android.graphics.drawable.GradientDrawable
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.text.TextUtils
import android.util.TypedValue
import android.view.Gravity
import android.view.View
import android.view.ViewOutlineProvider
import android.view.WindowManager
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.TextView
import kotlin.math.sin

/**
 * The island: a black pill at the top of the screen, around the front camera, drawn over other apps.
 * It shows the album cover and the lyric line being sung (or the song's name), with small bars moving to the music.
 * Tap it for the full-screen lyrics.
 */
class Island(private val ctx: Context) {
    private val wm = ctx.getSystemService(Context.WINDOW_SERVICE) as WindowManager
    private val main = Handler(Looper.getMainLooper())
    private fun dp(v: Float) = TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, v, ctx.resources.displayMetrics)

    private val root = LinearLayout(ctx)
    private val cover = ImageView(ctx)
    private val text = TextView(ctx)
    private val bars = Bars(ctx)
    private var added = false
    private var shownKey = ""
    private var lastLine = ""
    private val params = WindowManager.LayoutParams(
        WindowManager.LayoutParams.WRAP_CONTENT, WindowManager.LayoutParams.WRAP_CONTENT,
        WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY,
        WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN or WindowManager.LayoutParams.FLAG_LAYOUT_NO_LIMITS,
        PixelFormat.TRANSLUCENT
    ).apply {
        gravity = Gravity.TOP or Gravity.CENTER_HORIZONTAL
        y = dp(6f).toInt()
        if (Build.VERSION.SDK_INT >= 28) layoutInDisplayCutoutMode = WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES
        title = "Halo island"
    }

    init {
        root.orientation = LinearLayout.HORIZONTAL
        root.gravity = Gravity.CENTER_VERTICAL
        root.background = GradientDrawable().apply { setColor(Color.BLACK); cornerRadius = dp(20f) }
        root.setPadding(dp(6f).toInt(), dp(5f).toInt(), dp(12f).toInt(), dp(5f).toInt())
        root.elevation = dp(4f)
        val c = dp(28f).toInt()
        cover.layoutParams = LinearLayout.LayoutParams(c, c)
        cover.scaleType = ImageView.ScaleType.CENTER_CROP
        cover.outlineProvider = object : ViewOutlineProvider() { override fun getOutline(v: View, o: Outline) { o.setOval(0, 0, v.width, v.height) } }
        cover.clipToOutline = true
        cover.setBackgroundColor(0xff333333.toInt())
        text.setTextColor(Color.WHITE)
        text.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13.5f)
        text.maxLines = 1
        text.ellipsize = TextUtils.TruncateAt.END
        text.maxWidth = (ctx.resources.displayMetrics.widthPixels * .62).toInt()
        text.setPadding(dp(9f).toInt(), 0, dp(9f).toInt(), 0)
        bars.layoutParams = LinearLayout.LayoutParams(dp(16f).toInt(), dp(14f).toInt())
        root.addView(cover); root.addView(text); root.addView(bars)
        root.setOnClickListener {
            ctx.startActivity(Intent(ctx, LyricsActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        }
    }

    private val tick = object : Runnable {
        override fun run() { update(); main.postDelayed(this, 120) }
    }
    private val onChange: () -> Unit = { update() }

    fun start() { Halo.on(onChange); main.post(tick) }
    fun stop() {
        Halo.off(onChange); main.removeCallbacks(tick)
        if (added) try { wm.removeView(root) } catch (e: Exception) { }
        added = false
    }

    private var pausedAt = 0L
    private fun update() {
        val t = Halo.track
        val now = System.currentTimeMillis()
        if (Halo.playing) pausedAt = 0 else if (pausedAt == 0L) pausedAt = now
        // shown while something plays, and for a few seconds after it's paused
        val show = t != null && !Halo.stageOpen && (Halo.playing || now - pausedAt < 4000)
        if (show && !added) { try { wm.addView(root, params); added = true } catch (e: Exception) { return } }
        if (!show) { if (added) { try { wm.removeView(root) } catch (e: Exception) { }; added = false }; return }
        t!!
        if (t.key + (t.coverBitmap != null) != shownKey) {
            shownKey = t.key + (t.coverBitmap != null)
            if (t.coverBitmap != null) cover.setImageBitmap(t.coverBitmap) else cover.setImageDrawable(null)
        }
        val L = Halo.lyrics.lines
        val i = Halo.lineIndex()
        val line = if (Halo.lyrics.status == "ok" && i >= 0 && !L[i].gap && Halo.lyricPos() < L[i].end + 1500) L[i].text
                   else "${t.title}${if (t.artist.isNotEmpty()) " · " + t.artist else ""}"
        if (line != lastLine) {
            lastLine = line
            text.animate().cancel()
            text.alpha = .2f; text.text = line
            text.animate().alpha(1f).setDuration(220).start()
        }
        bars.on = Halo.playing
        bars.invalidate()
    }

    /** Three little bars that move while music plays. */
    private class Bars(c: Context) : View(c) {
        var on = false
        private val p = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = 0xff8a5cff.toInt(); strokeCap = Paint.Cap.ROUND }
        override fun onDraw(cv: Canvas) {
            val w = width.toFloat(); val h = height.toFloat(); p.strokeWidth = w / 6
            val t = System.currentTimeMillis() / 1000.0
            for (k in 0 until 3) {
                val x = w * (k + .5f) / 3
                val f = if (on) (.35 + .65 * (.5 + .5 * sin(t * (6.5 + k * 1.7) + k * 2.1))).toFloat() else .25f
                cv.drawLine(x, h / 2 - h * f / 2, x, h / 2 + h * f / 2, p)
            }
        }
    }
}
