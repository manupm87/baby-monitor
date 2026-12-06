package com.dobratechlabs.babymonitor.core

import java.util.concurrent.Executor

/** What the viewer's screen shows. */
public data class ViewerState(
    val status: SignalWatch.Status,
    /** The alarm must be sounding: the signal is lost and this reason hasn't been silenced. */
    val alarm: Boolean,
    /** The camera has a different protocol version: "Update the app on both devices". */
    val versionMismatch: Boolean,
    /** Night mode was requested and after 6 s the camera hasn't applied it. */
    val nightUnsupported: Boolean,
    /** Searching for a while: suggest checking the camera mode and the Wi-Fi. */
    val searchTooLong: Boolean,
    /** The camera accepts voice: you can talk to it. */
    val canTalk: Boolean,
)

/**
 * The whole viewer without a screen, with the same behaviour as the iOS app's `ViewerController`: connects to
 * the camera the app finds over Bonjour, answers its WebRTC offer, watches the heartbeats, decides when the
 * signal is lost and the alarm sounds, and searches again on its own if anything cuts out.
 *
 * The app gives it what `NsdManager` finds ([serviceFound]), a [tick] every second and whether this device's
 * audio is cut ([audioStopped]). Everything runs on [executor] (a single thread, or the main thread): methods
 * can be called from any thread, and [listener] is called on it.
 */
public class ViewerEngine(
    private val house: HouseKey,
    /** This device's identifier: the same on every connection. */
    private val deviceId: String,
    private val rtc: ViewerRtcFactory,
    private val executor: Executor,
    private val now: () -> Long,
    private val listener: Listener,
    private val channelTimeoutMs: Long = Protocol.CHANNEL_TIMEOUT_MS,
) {
    public interface Listener {
        public fun onState(state: ViewerState)

        /** A small photo from the camera, the reply to [requestPhoto]. */
        public fun onPhoto(jpeg: ByteArray) {}

        /** This address reached the camera: worth trying first next time ([addressFound]). */
        public fun onCameraAddress(host: String, port: Int) {}
    }

    public companion object {
        /** If no heartbeat arrives this long after connecting, the channel is closed and the search starts again. */
        public const val FIRST_BEAT_TIMEOUT_MS: Long = 10_000

        /** Wait before searching again, so as not to spin while the camera is going away. */
        public const val RETRY_MS: Long = 1_000

        /** With a different app version on the camera there's no point retrying every second. */
        public const val MISMATCH_RETRY_MS: Long = 15_000

        /** Searching for longer than this shows a hint. */
        public const val SEARCH_HINT_MS: Long = 30_000
    }

    private class Target(val host: String, val port: Int)

    // A WebRTC connection; events from an old one are ignored.
    private inner class Link : ViewerRtcEvents {
        var peer: RtcPeer? = null

        private fun onEngine(block: () -> Unit) = executor.execute { if (link === this) block() }

        override fun onAnswer(sdp: String) = onEngine { channel?.send(Message.Answer(LocalNetwork.filterSdp(sdp))) }

        override fun onCandidate(candidate: Message.Candidate) = onEngine {
            if (LocalNetwork.isAllowedCandidate(candidate.sdp)) channel?.send(candidate)
        }

        override fun onFailed() = onEngine { channel?.close() }

        override fun onRoute(local: String?, remote: String?) = onEngine {
            if (LocalNetwork.remoteVerdict(local, remote) == RouteVerdict.OUTSIDE) channel?.close()
        }
    }

    private val watch = SignalWatch()
    private val latch = AlarmLatch()
    private val targets = LinkedHashMap<String, Target>()
    private var nextTarget = 0

    private var running = false
    private var channel: ControlChannel? = null
    private var link: Link? = null
    private var earlyCandidates = ArrayList<Message.Candidate>()
    private var connectedAt: Long? = null
    private var retryAt = 0L
    private var searchingSince: Long? = null
    private var audioStoppedSince: Long? = null
    private var nightRequest: Pair<Boolean, Long>? = null
    private var versionMismatch = false
    private var nightUnsupported = false
    private var canTalk = false
    private var published: ViewerState? = null

    public fun start() {
        executor.execute {
            if (running) return@execute
            running = true
            searchingSince = now()
            connectIfNeeded()
            refresh()
        }
    }

    /** Stops watching: says `bye`, closes everything, and reports nothing more. */
    public fun stop() {
        executor.execute {
            if (!running) return@execute
            running = false
            teardown(sayingBye = true)
        }
    }

    /** A service seen over Bonjour (`_babymonitor._tcp`), resolved. Only this house's camera is used. */
    public fun serviceFound(name: String, host: String, port: Int) {
        if (name == house.serviceName) addressFound(host, port)
    }

    /** An address of this house's camera: one resolved from Bonjour, or the last one that worked. */
    public fun addressFound(host: String, port: Int) {
        executor.execute {
            if (port !in 1..65_535 || !ControlChannel.canDial(host)) return@execute
            targets.putIfAbsent("$host $port", Target(host, port))
            if (running) connectIfNeeded()
        }
    }

    /** Every second: moves the deadlines on and searches again if needed. */
    public fun tick() {
        executor.execute {
            if (!running) return@execute
            val t = now()
            refresh()
            nightRequest?.let { (on, at) ->
                if (t - at > Protocol.NIGHT_ANSWER_TIMEOUT_MS) {
                    nightRequest = null
                    nightUnsupported = on
                }
            }
            // No heartbeats: the connection is dead even if TCP doesn't know yet. Close it and search again.
            val status = watch.status(t, audioStoppedSince)
            if (status is SignalWatch.Status.Lost && status.loss == SignalWatch.Loss.NoBeat) channel?.close()
            connectedAt?.let { if (watch.lastBeat == null && t - it > FIRST_BEAT_TIMEOUT_MS) channel?.close() }
            connectIfNeeded()
            refresh()
        }
    }

    /** Since when this device's audio has been cut (a call, another app), or null if it's playing. */
    public fun audioStopped(since: Long?) {
        executor.execute {
            audioStoppedSince = since
            refresh()
        }
    }

    /** Asks the camera for night mode on or off; what's applied arrives in the heartbeat. */
    public fun requestNight(on: Boolean) {
        executor.execute {
            nightRequest = on to now()
            nightUnsupported = false
            channel?.send(Message.Night(on))
            refresh()
        }
    }

    /** Asks the camera to play a lullaby, or to stop with null. What's playing arrives in the heartbeat. */
    public fun playLullaby(lullaby: Lullaby?) {
        executor.execute { channel?.send(Message.SetLullaby(lullaby?.id)) }
    }

    /** Asks the camera for a small photo; it arrives through [Listener.onPhoto] if the camera has video. */
    public fun requestPhoto() {
        executor.execute { channel?.send(Message.Photo(null)) }
    }

    /** "Silence alarm": silences the current reason; a different one sets it off again. */
    public fun silenceAlarm() {
        executor.execute {
            latch.silence()
            refresh()
        }
    }

    private fun connectIfNeeded() {
        if (!running || channel != null || targets.isEmpty() || now() < retryAt) return
        val all = targets.values.toList()
        val target = all[nextTarget % all.size]
        nextTarget++
        val channel = ControlChannel.connect(target.host, target.port, house, Role.VIEWER, executor, channelTimeoutMs)
        this.channel = channel
        connectedAt = now()
        searchingSince = searchingSince ?: now()
        channel.start(ChannelEvents(target))
        channel.send(Message.Hello(Role.VIEWER, deviceId))
    }

    private inner class ChannelEvents(private val target: Target) : ControlChannel.Events {
        override fun onMessage(channel: ControlChannel, message: Message) {
            if (channel === this@ViewerEngine.channel) handle(message, target)
        }

        override fun onClose(channel: ControlChannel, error: ChannelError?) {
            if (channel !== this@ViewerEngine.channel) return
            teardown(sayingBye = false)
            retryAt = now() + if (versionMismatch) MISMATCH_RETRY_MS else RETRY_MS
            searchingSince = searchingSince ?: now()
        }
    }

    private fun handle(message: Message, target: Target) {
        when (message) {
            is Message.Hello -> {
                if (message.role != Role.CAMERA) {
                    channel?.close()
                    return
                }
                versionMismatch = message.version != Protocol.VERSION
                if (versionMismatch) {
                    channel?.close()
                } else {
                    listener.onCameraAddress(target.host, target.port)
                }
                refresh()
            }
            is Message.Offer -> {
                link?.peer?.close()
                val link = Link()
                this.link = link
                canTalk = LocalNetwork.audioIsTwoWay(message.sdp)
                val offer = LocalNetwork.withoutRotationFlag(LocalNetwork.filterSdp(message.sdp))
                val peer = rtc.answer(offer, link)
                link.peer = peer
                earlyCandidates.forEach(peer::addRemoteCandidate)
                earlyCandidates.clear()
                refresh()
            }
            is Message.Candidate -> {
                if (!LocalNetwork.isAllowedCandidate(message.sdp)) return
                val peer = link?.peer
                if (peer != null) peer.addRemoteCandidate(message) else earlyCandidates.add(message)
            }
            is Message.Heartbeat -> {
                watch.beat(message, now())
                nightRequest?.let { (on, _) ->
                    if (message.night == on) {
                        nightRequest = null
                        nightUnsupported = false
                    }
                }
                searchingSince = null
                refresh()
            }
            is Message.Photo -> message.jpeg?.let(listener::onPhoto)
            Message.Bye -> channel?.close()
            is Message.Answer, is Message.Night, is Message.SetLullaby, is Message.Unknown -> Unit
        }
    }

    private fun teardown(sayingBye: Boolean) {
        link?.peer?.close()
        link = null
        canTalk = false
        channel?.close(sayingBye)
        channel = null
        connectedAt = null
        earlyCandidates.clear()
        watch.disconnected()
        refresh()
    }

    private fun refresh() {
        if (!running) return
        val t = now()
        val status = watch.status(t, audioStoppedSince)
        val loss = (status as? SignalWatch.Status.Lost)?.loss
        val state = ViewerState(
            status = status,
            alarm = latch.update(loss),
            versionMismatch = versionMismatch,
            nightUnsupported = nightUnsupported,
            searchTooLong = searchingSince.let { it != null && t - it > SEARCH_HINT_MS },
            canTalk = canTalk,
        )
        if (state == published) return
        published = state
        listener.onState(state)
    }
}
