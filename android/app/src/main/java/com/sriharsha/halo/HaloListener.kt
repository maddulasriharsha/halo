package com.sriharsha.halo

import android.content.ComponentName
import android.content.Context
import android.media.session.MediaSessionManager
import android.provider.Settings
import android.service.notification.NotificationListenerService

/**
 * Android only lets an app see other apps' players (Spotify, Apple Music, YouTube Music...) once it has notification
 * access, through a service like this. Halo reads no notifications: it only follows the media sessions.
 * The system keeps this service running while access is on, so it also looks after the island.
 */
class HaloListener : NotificationListenerService() {
    private var msm: MediaSessionManager? = null
    private val onSessions = MediaSessionManager.OnActiveSessionsChangedListener { list -> Halo.setSessions(list ?: emptyList()) }
    private var island: Island? = null

    override fun onListenerConnected() {
        Halo.init(this)
        val m = getSystemService(Context.MEDIA_SESSION_SERVICE) as MediaSessionManager
        val me = ComponentName(this, HaloListener::class.java)
        msm = m
        m.addOnActiveSessionsChangedListener(onSessions, me)
        Halo.setSessions(m.getActiveSessions(me))
        running = this
        refreshIsland()
    }

    override fun onListenerDisconnected() {
        msm?.removeOnActiveSessionsChangedListener(onSessions); msm = null
        island?.stop(); island = null
        if (running === this) running = null
    }

    /** Shows or hides the island to match the setting, the licence and the "draw over other apps" permission. */
    fun refreshIsland() {
        val want = Halo.settings.optBoolean("island", true) && Settings.canDrawOverlays(this) && Licence.status(this).ok
        if (want && island == null) island = Island(this).also { it.start() }
        if (!want) { island?.stop(); island = null }
    }

    companion object {
        var running: HaloListener? = null; private set
        fun hasAccess(c: Context): Boolean {
            val flat = Settings.Secure.getString(c.contentResolver, "enabled_notification_listeners") ?: return false
            return flat.split(":").any { ComponentName.unflattenFromString(it)?.packageName == c.packageName }
        }
    }
}
