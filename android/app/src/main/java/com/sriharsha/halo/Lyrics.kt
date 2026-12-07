package com.sriharsha.halo

import org.json.JSONArray
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder
import kotlin.math.abs
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt

// Lyrics, the same way the desktop app finds and times them (lyrics.js and fetchLyrics in main.js):
// synced lyrics from LRCLIB, the version closest in length to the song, in the song's own language first;
// each line's words get their own timing, estimated from their syllables when the file only times whole lines.

data class Word(val w: String, val t: Long, val end: Long)
data class Line(val t: Long, val end: Long, val text: String, val words: List<Word>, val gap: Boolean)
data class LyricsResult(val status: String, val lines: List<Line> = emptyList())

object Lyrics {
    private val TS = Regex("""\[(\d+):(\d+(?:[.:]\d+)?)]""")
    private val WORD_TS = Regex("""<(\d+):(\d+(?:[.:]\d+)?)>""")
    private fun toMs(m: String, s: String) = ((m.toDouble() * 60 + s.replace(':', '.').toDouble()) * 1000).roundToInt().toLong()

    private val VIRAMA = Regex("[्্੍્୍்్್്]")
    private val CJK = Regex("[぀-ヿ㐀-鿿가-힯]")
    private val INDIC = Regex("[ऀ-෿]")
    private val VOWELS = Regex("[aeiouyàáâãäåèéêëìíîïòóôõöùúûü]+")
    private fun syllables(w: String): Int {
        val cjk = CJK.findAll(w).count()
        if (cjk > 0) return cjk
        if (INDIC.containsMatchIn(w)) {
            val letters = w.count { it.isLetter() }
            return max(1, letters - VIRAMA.findAll(w).count())
        }
        return max(1, VOWELS.findAll(w.lowercase()).count())
    }

    fun parse(text: String, durMs: Long): List<Line> {
        data class Raw(val t: Long, val body: String)
        val raw = mutableListOf<Raw>()
        for (line in text.split(Regex("\r?\n"))) {
            val stamps = TS.findAll(line).toList()
            if (stamps.isEmpty()) continue
            val body = line.replace(TS, "").trim()
            for (st in stamps) raw.add(Raw(toMs(st.groupValues[1], st.groupValues[2]), body))
        }
        raw.sortBy { it.t }
        val lines = mutableListOf<Line>()
        for (i in raw.indices) {
            val (t, body) = raw[i]
            val next = if (i + 1 < raw.size) raw[i + 1].t else if (durMs > 0) durMs else t + 6000
            val end = max(t + 300, next)
            var words: List<Word> = emptyList()
            if (WORD_TS.containsMatchIn(body)) {
                val stamped = mutableListOf<Pair<String, Long>>()
                val ms = WORD_TS.findAll(body).toList()
                for ((k, m) in ms.withIndex()) {
                    val from = m.range.last + 1
                    val to = if (k + 1 < ms.size) ms[k + 1].range.first else body.length
                    val w = body.substring(from, to).trim()
                    if (w.isNotEmpty()) stamped.add(w to toMs(m.groupValues[1], m.groupValues[2]))
                }
                words = stamped.mapIndexed { k, (w, wt) -> Word(w, wt, if (k + 1 < stamped.size) stamped[k + 1].second else end) }
            } else if (body.isNotEmpty()) {
                // singers mostly fill the time until the next line; before a long gap it's estimated from syllables
                val tokens = body.split(Regex("\\s+")).filter { it.isNotEmpty() }
                val units = tokens.map { syllables(it) }
                val sylls = units.sum()
                val gap = end - t
                val guess = sylls * 230.0 + tokens.size * 40
                val span = if (gap <= 7000) max(300.0, gap * .92) else min(gap - 120.0, max(700.0, guess))
                val weights = units.map { it + .5 }
                val total = weights.sum()
                var acc = t.toDouble()
                words = tokens.mapIndexed { k, w ->
                    val d = span * weights[k] / total
                    val o = Word(w, acc.roundToInt().toLong(), (acc + d).roundToInt().toLong())
                    acc += d
                    o
                }
            }
            val textOut = if (words.isNotEmpty()) words.joinToString(" ") { it.w } else body
            lines.add(Line(t, end, textOut, words, textOut.isEmpty()))
        }
        return lines
    }

    // ---------- finding the lyrics ----------
    private val SCRIPTS = linkedMapOf(
        "telugu" to Regex("[ఀ-౿]"), "hindi" to Regex("[ऀ-ॿ]"), "tamil" to Regex("[஀-௿]"), "kannada" to Regex("[ಀ-೿]"),
        "malayalam" to Regex("[ഀ-ൿ]"), "bengali" to Regex("[ঀ-৿]"), "punjabi" to Regex("[਀-੿]"), "gujarati" to Regex("[઀-૿]"), "odia" to Regex("[଀-୿]"))
    private val LANG_SCRIPT = mapOf("marathi" to "hindi", "bhojpuri" to "hindi")

    private fun wantedScript(title: String, artist: String, album: String): String? {
        val txt = "$title $artist $album".lowercase()
        for (l in SCRIPTS.keys + LANG_SCRIPT.keys) if (Regex("(^|[^a-z])$l([^a-z]|$)").containsMatchIn(txt)) return LANG_SCRIPT[l] ?: l
        for ((l, re) in SCRIPTS) if (re.findAll(title).count() >= 2) return l
        return null
    }
    private fun scriptOf(text: String): String {
        var best = "latin"; var n = 15
        for ((l, re) in SCRIPTS) { val c = re.findAll(text).count(); if (c > n) { best = l; n = c } }
        return best
    }
    fun simplifyTitle(t: String) = t
        .replace(Regex("""\s*[(\[][^)\]]*(feat|from|with|remaster|version|edit|live)[^)\]]*[)\]]""", RegexOption.IGNORE_CASE), "")
        .replace(Regex("""\s+-\s+.*(remaster|version|edit|live|mix).*$""", RegexOption.IGNORE_CASE), "").trim()

    // null: not found (or not usable); throws IOException when the internet is the problem
    private fun get(url: String): Any? {
        val c = URL(url).openConnection() as HttpURLConnection
        c.connectTimeout = 7000; c.readTimeout = 7000
        c.setRequestProperty("User-Agent", "Halo/1.0 (Android lyrics app)")
        if (c.responseCode != 200) return null
        val s = c.inputStream.bufferedReader().readText()
        return try { if (s.trimStart().startsWith("[")) JSONArray(s) else JSONObject(s) } catch (e: Exception) { null }
    }

    private fun q(vararg kv: Pair<String, String?>) = kv.filter { !it.second.isNullOrEmpty() }
        .joinToString("&") { it.first + "=" + URLEncoder.encode(it.second, "UTF-8") }

    /** Returns the synced LRC text, "" for an instrumental, or null when none was found. Throws on network trouble. */
    fun find(title: String, artist: String, album: String, durMs: Long): String? {
        val durS = if (durMs > 0) (durMs / 1000.0).roundToInt() else null
        val want = wantedScript(title, artist, album)
        var failed = 0
        fun fetch(url: String): Any? = try { get(url) } catch (e: java.io.IOException) { failed++; null }
        fun score(x: JSONObject): Double {
            var v = abs((x.optDouble("duration", (durS ?: 0).toDouble())) - (durS ?: 0)).toDouble()
            if (want != null) { val sc = scriptOf(x.optString("syncedLyrics")); v += if (sc == want) -100.0 else if (sc == "latin") 30.0 else 1e4 }
            return v
        }
        fun best(items: List<JSONObject>): JSONObject? = items
            .filter { !it.optString("syncedLyrics").isNullOrEmpty() && it.optString("syncedLyrics") != "null" &&
                (durS == null || abs(it.optDouble("duration", durS.toDouble()) - durS) < 15) && score(it) < 5e3 }
            .minByOrNull { score(it) }
        fun list(o: Any?): List<JSONObject> = when (o) {
            is JSONArray -> (0 until o.length()).mapNotNull { o.optJSONObject(it) }
            is JSONObject -> listOf(o)
            else -> emptyList()
        }
        val base = "https://lrclib.net/api/"
        val exact = fetch(base + "get?" + q("track_name" to title, "artist_name" to artist, "album_name" to album, "duration" to durS?.toString()))
        val all = list(exact) + list(fetch(base + "search?" + q("track_name" to title, "artist_name" to artist))) +
            (if (want != null) list(fetch(base + "search?" + q("track_name" to simplifyTitle(title)))) else emptyList())
        var hit = best(all)
        if (hit == null) {
            val firstArtist = artist.split(Regex(",|&| x | feat.? ", RegexOption.IGNORE_CASE))[0].trim()
            hit = best(list(fetch(base + "search?" + q("track_name" to simplifyTitle(title), "artist_name" to firstArtist))))
                ?: best(list(fetch(base + "search?" + q("q" to "${simplifyTitle(title)} $firstArtist"))))
        }
        if (hit != null) return hit.optString("syncedLyrics")
        if (exact is JSONObject && exact.optBoolean("instrumental")) return ""
        if (failed > 0) throw java.io.IOException("network")
        return null
    }

    fun toJson(r: LyricsResult): JSONObject = JSONObject().apply {
        put("status", r.status)
        put("lines", JSONArray().apply {
            for (l in r.lines) put(JSONObject().apply {
                put("t", l.t); put("end", l.end); put("text", l.text); put("gap", l.gap)
                put("words", JSONArray().apply { for (w in l.words) put(JSONObject().put("w", w.w).put("t", w.t).put("end", w.end)) })
            })
        })
    }
}
