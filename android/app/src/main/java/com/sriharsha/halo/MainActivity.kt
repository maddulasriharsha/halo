package com.sriharsha.halo

import android.app.Activity
import android.content.ComponentName
import android.content.Intent
import android.graphics.Color
import android.graphics.Outline
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import android.text.InputType
import android.text.TextUtils
import android.util.TypedValue
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.view.ViewOutlineProvider
import android.widget.Button
import android.widget.EditText
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.Switch
import android.widget.TextView
import java.text.DateFormat
import java.util.Date
import kotlin.concurrent.thread

/** Halo's home screen: the licence key, the two permissions Android needs, what's playing, and the island switch. */
class MainActivity : Activity() {
    private val main = Handler(Looper.getMainLooper())
    private fun dp(v: Float) = TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, v, resources.displayMetrics).toInt()
    private lateinit var body: LinearLayout
    private var npTitle: TextView? = null
    private var npArtist: TextView? = null
    private var npLine: TextView? = null
    private var npCover: ImageView? = null
    private var shownCover = ""
    private val onChange: () -> Unit = { updateNowPlaying() }
    private val tick = object : Runnable { override fun run() { updateNowPlaying(); main.postDelayed(this, 250) } }

    override fun onCreate(b: Bundle?) {
        super.onCreate(b)
        Halo.init(this)
        body = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; setPadding(dp(18f), dp(26f), dp(18f), dp(30f)) }
        setContentView(ScrollView(this).apply { addView(body); isFillViewport = true })
    }

    override fun onResume() {
        super.onResume()
        build()
        Halo.on(onChange); main.post(tick)
        if (Licence.status(this).ok && Licence.refreshDue(this)) thread { Licence.refresh(this); main.post { if (!isFinishing) { build(); HaloListener.running?.refreshIsland() } } }
        HaloListener.running?.refreshIsland()
    }
    override fun onPause() { super.onPause(); Halo.off(onChange); main.removeCallbacks(tick) }

    // ---------- building blocks ----------
    private fun text(s: String, size: Float, bold: Boolean = false, alpha: Float = 1f) = TextView(this).apply {
        text = s; setTextColor(Color.WHITE); this.alpha = alpha
        setTextSize(TypedValue.COMPLEX_UNIT_SP, size); if (bold) typeface = Typeface.DEFAULT_BOLD
    }
    private fun card(): LinearLayout = LinearLayout(this).apply {
        orientation = LinearLayout.VERTICAL
        background = GradientDrawable().apply { setColor(0xff17171f.toInt()); cornerRadius = dp(18f).toFloat() }
        setPadding(dp(16f), dp(14f), dp(16f), dp(16f))
        layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { topMargin = dp(14f) }
    }
    private fun button(label: String, filled: Boolean = true, onClick: () -> Unit) = Button(this).apply {
        text = label; isAllCaps = false; setTextColor(if (filled) Color.WHITE else 0xffc9b6ff.toInt())
        setTextSize(TypedValue.COMPLEX_UNIT_SP, 15f)
        background = GradientDrawable().apply {
            cornerRadius = dp(22f).toFloat()
            if (filled) setColor(0xff7c4dff.toInt()) else { setColor(Color.TRANSPARENT); setStroke(dp(1f), 0xff7c4dff.toInt()) }
        }
        setPadding(dp(18f), 0, dp(18f), 0)
        setOnClickListener { onClick() }
    }
    private fun gap(h: Float) = View(this).apply { layoutParams = LinearLayout.LayoutParams(1, dp(h)) }

    private fun build() {
        body.removeAllViews(); npTitle = null; npArtist = null; npLine = null; npCover = null; shownCover = ""
        // header
        body.addView(LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL; gravity = Gravity.CENTER_VERTICAL
            addView(ImageView(this@MainActivity).apply { setImageResource(R.drawable.ic_halo); layoutParams = LinearLayout.LayoutParams(dp(46f), dp(46f)) })
            addView(LinearLayout(this@MainActivity).apply {
                orientation = LinearLayout.VERTICAL; setPadding(dp(12f), 0, 0, 0)
                addView(text("Halo", 26f, true))
                addView(text("Lyrics for whatever's playing", 14f, alpha = .6f))
            })
        })
        val lic = Licence.status(this)
        if (!lic.ok) { buildKeyCard(lic); return }
        body.addView(text(if (lic.kind == "trial") "Trial: ${lic.daysLeft} day${if (lic.daysLeft == 1) "" else "s"} left (ends ${DateFormat.getDateInstance().format(Date(lic.ends))})" else "Licence active", 13f, alpha = .55f).apply { setPadding(0, dp(12f), 0, 0) })

        // the two permissions
        val access = HaloListener.hasAccess(this)
        val overlay = Settings.canDrawOverlays(this)
        if (!access || !overlay) body.addView(card().apply {
            addView(text("Set up Halo", 18f, true))
            addView(text("Android needs two permissions for Halo to work. Nothing leaves your phone.", 14f, alpha = .7f).apply { setPadding(0, dp(4f), 0, dp(6f)) })
            addView(permRow("1. See what's playing", "Halo follows Spotify, Apple Music, YouTube Music and other players. Android calls this “Notification access”.", access) { openAccess() })
            addView(permRow("2. Show the island", "The small pill at the top of the screen. Android calls this “Display over other apps”.", overlay) {
                startActivity(Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION, Uri.parse("package:$packageName")))
            })
            if (!access && Build.VERSION.SDK_INT >= 33) addView(text("If Android says it's a restricted setting: open App info for Halo (button below), tap ⋮ at the top right, then “Allow restricted settings”, and try again.", 12.5f, alpha = .6f).apply { setPadding(0, dp(10f), 0, dp(6f)) })
            if (!access && Build.VERSION.SDK_INT >= 33) addView(button("Open App info", false) { startActivity(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:$packageName"))) })
        })

        // what's playing
        body.addView(card().apply {
            addView(text("Now playing", 13f, true, .55f))
            addView(LinearLayout(this@MainActivity).apply {
                orientation = LinearLayout.HORIZONTAL; gravity = Gravity.CENTER_VERTICAL; setPadding(0, dp(10f), 0, dp(4f))
                npCover = ImageView(this@MainActivity).apply {
                    layoutParams = LinearLayout.LayoutParams(dp(64f), dp(64f)); scaleType = ImageView.ScaleType.CENTER_CROP
                    outlineProvider = object : ViewOutlineProvider() { override fun getOutline(v: View, o: Outline) { o.setRoundRect(0, 0, v.width, v.height, dp(12f).toFloat()) } }
                    clipToOutline = true; setBackgroundColor(0xff2a2a35.toInt())
                }
                addView(npCover)
                addView(LinearLayout(this@MainActivity).apply {
                    orientation = LinearLayout.VERTICAL; setPadding(dp(14f), 0, 0, 0)
                    npTitle = text("", 17f, true).apply { maxLines = 1; ellipsize = TextUtils.TruncateAt.END }
                    npArtist = text("", 14f, alpha = .65f).apply { maxLines = 1; ellipsize = TextUtils.TruncateAt.END }
                    addView(npTitle); addView(npArtist)
                })
            })
            npLine = text("", 16f).apply { setPadding(0, dp(10f), 0, dp(12f)); setTextColor(0xffd9ccff.toInt()) }
            addView(npLine)
            addView(button("Full-screen lyrics") { startActivity(Intent(this@MainActivity, LyricsActivity::class.java)) })
        })

        // the island
        body.addView(card().apply {
            addView(LinearLayout(this@MainActivity).apply {
                orientation = LinearLayout.HORIZONTAL; gravity = Gravity.CENTER_VERTICAL
                addView(LinearLayout(this@MainActivity).apply {
                    orientation = LinearLayout.VERTICAL
                    layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
                    addView(text("Island", 17f, true))
                    addView(text("A pill at the top of the screen with the lyric line. Tap it for full-screen lyrics.", 13.5f, alpha = .65f))
                })
                addView(Switch(this@MainActivity).apply {
                    isChecked = Halo.settings.optBoolean("island", true)
                    setOnCheckedChangeListener { _, on -> Halo.setSetting("island", on); HaloListener.running?.refreshIsland() }
                })
            })
        })
        body.addView(text("Made by Sriharsha · Halo for Android ${versionName()}", 12f, alpha = .35f).apply { gravity = Gravity.CENTER; setPadding(0, dp(22f), 0, 0) })
        updateNowPlaying()
    }

    private fun permRow(title: String, desc: String, done: Boolean, open: () -> Unit) = LinearLayout(this).apply {
        orientation = LinearLayout.HORIZONTAL; gravity = Gravity.CENTER_VERTICAL; setPadding(0, dp(12f), 0, 0)
        addView(LinearLayout(this@MainActivity).apply {
            orientation = LinearLayout.VERTICAL; layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
            addView(text(title, 15.5f, true)); addView(text(desc, 13f, alpha = .6f))
        })
        if (done) addView(text("✓", 22f, true).apply { setTextColor(0xff4cd964.toInt()); setPadding(dp(12f), 0, dp(4f), 0) })
        else addView(button("Allow") { open() }.apply { layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, dp(40f)).apply { leftMargin = dp(10f) } })
    }

    private fun openAccess() {
        val i = if (Build.VERSION.SDK_INT >= 30) Intent(Settings.ACTION_NOTIFICATION_LISTENER_DETAIL_SETTINGS)
            .putExtra(Settings.EXTRA_NOTIFICATION_LISTENER_COMPONENT_NAME, ComponentName(this, HaloListener::class.java).flattenToString())
        else Intent("android.settings.ACTION_NOTIFICATION_LISTENER_SETTINGS")
        try { startActivity(i) } catch (e: Exception) { startActivity(Intent("android.settings.ACTION_NOTIFICATION_LISTENER_SETTINGS")) }
    }

    private fun buildKeyCard(lic: Licence.Status) {
        val why = when (lic.reason) {
            "expired" -> "Your trial has ended. Enter a licence key to keep using Halo."
            "offline" -> "Halo couldn't check your licence for 30 days. Connect to the internet and enter your key again."
            "off" -> "This key has been switched off. Ask the person who gave you Halo."
            "removed" -> "This phone was removed from your key. Enter a key to activate it again."
            else -> "Enter the 16-character key you were given. It's checked online once, then Halo remembers it."
        }
        val msg = text("", 14f).apply { setPadding(0, dp(10f), 0, 0) }
        val box = EditText(this).apply {
            hint = "Licence key"; setTextColor(Color.WHITE); setHintTextColor(0x66ffffff)
            inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_FLAG_CAP_CHARACTERS or InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS
            typeface = Typeface.MONOSPACE; setTextSize(TypedValue.COMPLEX_UNIT_SP, 18f)
            background = GradientDrawable().apply { setColor(0xff0f0f15.toInt()); cornerRadius = dp(12f).toFloat(); setStroke(dp(1f), 0x33ffffff) }
            setPadding(dp(14f), dp(12f), dp(14f), dp(12f))
        }
        lateinit var go: Button
        go = button("Activate") {
            go.isEnabled = false; msg.setTextColor(Color.WHITE); msg.text = "Checking the key…"
            val k = box.text.toString()
            thread {
                val err = Licence.activate(this, k)
                main.post {
                    if (isFinishing) return@post
                    if (err == null) { build(); HaloListener.running?.refreshIsland() }
                    else { go.isEnabled = true; msg.setTextColor(0xffff8a8a.toInt()); msg.text = err }
                }
            }
        }
        body.addView(card().apply {
            addView(text("Licence key", 18f, true))
            addView(text(why, 14f, alpha = .7f).apply { setPadding(0, dp(4f), 0, dp(12f)) })
            addView(box); addView(gap(12f)); addView(go); addView(msg)
            addView(text("Don't have a key? Ask the person who gave you Halo.", 12.5f, alpha = .5f).apply { setPadding(0, dp(14f), 0, 0) })
        })
    }

    private fun updateNowPlaying() {
        val title = npTitle ?: return
        val t = Halo.track
        if (t == null) {
            title.text = "Nothing playing"
            npArtist?.text = if (HaloListener.hasAccess(this)) "Play a song in Spotify, Apple Music or YouTube Music" else "Allow “See what's playing” above"
            npLine?.text = ""; npCover?.setImageDrawable(null); shownCover = ""
            return
        }
        title.text = t.title; npArtist?.text = listOf(t.artist, t.app).filter { it.isNotEmpty() }.joinToString(" · ")
        val ck = t.key + (t.coverBitmap != null)
        if (ck != shownCover) { shownCover = ck; if (t.coverBitmap != null) npCover?.setImageBitmap(t.coverBitmap) else npCover?.setImageDrawable(null) }
        val L = Halo.lyrics.lines; val i = Halo.lineIndex()
        npLine?.text = when (Halo.lyrics.status) {
            "loading" -> "Finding lyrics…"
            "missing" -> "No synced lyrics for this song"
            "instrumental" -> "Instrumental"
            "error" -> "Couldn't reach the lyrics service. Trying again…"
            "ok" -> if (i >= 0 && !L[i].gap) L[i].text else "♪"
            else -> ""
        }
    }

    private fun versionName() = try { packageManager.getPackageInfo(packageName, 0).versionName } catch (e: Exception) { "" }
}
