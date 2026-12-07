package com.dobratechlabs.babymonitor.core

import java.io.IOException
import java.util.concurrent.Executor

/** What the camera's capture is doing; it goes to the viewers in every heartbeat. */
public data class CameraStatus(
    /** The microphone works: sound reaches the viewers. False during a call or with another app. */
    val streaming: Boolean = true,
    /** The camera works: video reaches the viewers. */
    val video: Boolean = true,
    /** Night mode as actually applied. */
    val night: Boolean = false,
    /** Why there's no sound or no video, as a code: each viewer shows it in its own language. */
    val cause: CameraIssue? = null,
    /** The same, as text in this phone's language: only for viewers that don't know [cause]. */
    val reason: String? = null,
    /** What's playing on this phone. */
    val lullaby: Lullaby? = null,
    /** This phone's battery level, 0–100 (`BatteryManager.BATTERY_PROPERTY_CAPACITY`); null if unknown. */
    val battery: Int? = null,
    /** This phone is plugged in, charging or full; null if unknown. */
    val charging: Boolean? = null,
    /** How hot this phone is (from `PowerManager.getCurrentThermalStatus()`); null if unknown. */
    val thermal: ThermalState? = null,
) {
    init {
        require(battery == null || battery in 0..100) { "battery out of range: $battery" }
    }
}

/** What the camera's screen shows. */
public data class CameraState(
    /** The port it listens on: the one to advertise over Bonjour as [HouseKey.serviceName]. Null if not listening. */
    val port: Int?,
    /** Viewers that have said hello and are getting the offer or the stream. */
    val viewers: Int,
    /** Bonjour renamed the service: "Another camera is already streaming with the same QR code." */
    val duplicate: Boolean,
)

/**
 * The whole camera without a screen, with the same behaviour as the iOS app's `CameraController`: listens,
 * says hello to each viewer that connects, makes it a WebRTC offer once it says hello, relays candidates,
 * sends the heartbeat every 2 s and on every change, and passes the viewers' requests (night mode, lullaby,
 * photo) to the app.
 *
 * The app advertises [CameraState.port] over Bonjour, reports the registered name ([advertised]), gives a
 * [tick] every second and reports the capture's status ([update]). Everything runs on [executor], which must
 * be a single thread and not Android's main thread (the port is opened on it).
 */
public class CameraEngine(
    private val house: HouseKey,
    /** This device's identifier: the same on every connection. */
    private val deviceId: String,
    private val rtc: CameraRtcFactory,
    private val executor: Executor,
    private val now: () -> Long,
    private val listener: Listener,
    private val channelTimeoutMs: Long = Protocol.CHANNEL_TIMEOUT_MS,
) {
    public interface Listener {
        public fun onState(state: CameraState)

        /** A viewer asks for night mode; the latest request wins. Report what's applied with [update]. */
        public fun onNightRequested(on: Boolean) {}

        /** A viewer asks for a lullaby, on a loop for up to 30 min, or to stop with null. Report it with [update]. */
        public fun onLullabyRequested(lullaby: Lullaby?) {}

        /**
         * A viewer asks for a small photo (longest side ≤ 480 px). Call [reply] with a JPEG if there's video;
         * otherwise don't call it.
         */
        public fun onPhotoRequested(reply: (ByteArray) -> Unit) {}
    }

    private inner class Viewer(val channel: ControlChannel) : CameraRtcEvents {
        var peer: CameraRtcPeer? = null

        private fun onEngine(block: () -> Unit) = executor.execute { if (viewers[channel] === this) block() }

        override fun onOffer(sdp: String) = onEngine { channel.send(Message.Offer(LocalNetwork.filterSdp(sdp))) }

        override fun onCandidate(candidate: Message.Candidate) = onEngine {
            if (LocalNetwork.isAllowedCandidate(candidate.sdp)) channel.send(candidate)
        }

        override fun onFailed() = onEngine { channel.close() }

        override fun onRoute(local: String?, remote: String?) = onEngine {
            if (LocalNetwork.remoteVerdict(local, remote) == RouteVerdict.OUTSIDE) channel.close()
        }
    }

    private val viewers = LinkedHashMap<ControlChannel, Viewer>()
    private var listening: CameraListener? = null
    private var status = CameraStatus()
    private var running = false
    private var duplicate = false
    private var lastBeatAt = 0L
    private var published: CameraState? = null

    /** Starts listening, on any free port unless one is given. */
    public fun start(status: CameraStatus, port: Int = 0) {
        executor.execute {
            if (running) return@execute
            this.status = status
            val listener = CameraListener(house, executor, ::accept, channelTimeoutMs)
            try {
                listener.start(port)
            } catch (e: IOException) {
                publish()
                return@execute
            }
            listening = listener
            running = true
            duplicate = false
            lastBeatAt = now()
            publish()
        }
    }

    /** Stops: says `bye` to every viewer and stops listening. */
    public fun stop() {
        executor.execute {
            if (!running) return@execute
            running = false
            listening?.stop()
            listening = null
            for (viewer in viewers.values) {
                viewer.peer?.close()
                viewer.channel.close(sayingBye = true)
            }
            viewers.clear()
            publish()
        }
    }

    /** The capture's status changed: it goes out in a heartbeat at once. */
    public fun update(status: CameraStatus) {
        executor.execute {
            if (status == this.status) return@execute
            this.status = status
            sendBeats()
        }
    }

    /** The name Bonjour registered. If it isn't [HouseKey.serviceName] (`bm-… (2)`), there's another camera of this house. */
    public fun advertised(name: String) {
        executor.execute {
            duplicate = name != house.serviceName
            publish()
        }
    }

    /** Every second: the heartbeat, every 2 s. */
    public fun tick() {
        executor.execute {
            if (running && now() - lastBeatAt >= Protocol.BEAT_INTERVAL_MS) sendBeats()
        }
    }

    private fun accept(channel: ControlChannel) {
        if (!running) {
            channel.close()
            return
        }
        viewers[channel] = Viewer(channel)
        channel.start(ChannelEvents())
        channel.send(Message.Hello(Role.CAMERA, deviceId))
    }

    private inner class ChannelEvents : ControlChannel.Events {
        override fun onMessage(channel: ControlChannel, message: Message) {
            viewers[channel]?.let { handle(message, it) }
        }

        override fun onClose(channel: ControlChannel, error: ChannelError?) {
            viewers.remove(channel)?.peer?.close() ?: return
            sendBeats()
        }
    }

    private fun handle(message: Message, viewer: Viewer) {
        when (message) {
            is Message.Hello -> {
                if (viewer.peer != null) return
                // A different version: it has our `hello` already and is closed; the viewer reports it.
                if (message.role != Role.VIEWER || message.version != Protocol.VERSION) {
                    viewer.channel.close(sayingBye = true)
                    return
                }
                viewer.peer = rtc.offer(viewer)
                sendBeats()
            }
            is Message.Answer -> viewer.peer?.acceptAnswer(LocalNetwork.filterSdp(message.sdp))
            is Message.Candidate -> if (LocalNetwork.isAllowedCandidate(message.sdp)) viewer.peer?.addRemoteCandidate(message)
            is Message.Night -> listener.onNightRequested(message.on)
            is Message.SetLullaby -> {
                // An unknown identifier (from a newer version) doesn't stop what's playing.
                val lullaby = Lullaby.of(message.id)
                if (message.id == null || lullaby != null) listener.onLullabyRequested(lullaby)
            }
            is Message.Photo -> if (message.jpeg == null) {
                val channel = viewer.channel
                listener.onPhotoRequested { jpeg -> channel.send(Message.Photo(jpeg)) }
            }
            Message.Bye -> viewer.channel.close()
            is Message.Offer, is Message.Heartbeat, is Message.Unknown -> Unit
        }
    }

    private fun sendBeats() {
        lastBeatAt = now()
        val watching = viewers.values.filter { it.peer != null }
        val beat = Message.Heartbeat(
            streaming = status.streaming,
            video = status.video,
            viewers = watching.size,
            night = status.night,
            reason = status.reason,
            cause = status.cause?.code,
            lullaby = status.lullaby?.id,
            battery = status.battery,
            charging = status.charging,
            thermal = status.thermal?.code,
        )
        for (viewer in watching) viewer.channel.send(beat)
        publish()
    }

    private fun publish() {
        val state = CameraState(
            port = listening?.port,
            viewers = viewers.values.count { it.peer != null },
            duplicate = duplicate,
        )
        if (state == published) return
        published = state
        listener.onState(state)
    }
}
