package com.dobratechlabs.babymonitor.core

/**
 * What the viewer knows about the camera's signal, from the heartbeats (the same rules as the iOS app's
 * `SignalWatch`). A dropout must never look like "the baby is asleep": once the camera has been seen, any
 * silence longer than 8 s is a loss, not a search. Times are in milliseconds, from an injected clock.
 */
public class SignalWatch {
    public companion object {
        public const val BEAT_TIMEOUT_MS: Long = Protocol.BEAT_TIMEOUT_MS

        /** How long this device's audio can be cut before the signal counts as lost. */
        public const val AUDIO_TIMEOUT_MS: Long = 5_000
    }

    public sealed interface Loss {
        /** No heartbeat for 8 s. */
        public data object NoBeat : Loss

        /**
         * The camera says it isn't streaming (no microphone: a call or another app): why, as the heartbeat's
         * `cause` code and `reason` text.
         *
         * Two stops are the same loss if they have the same cause; only when neither camera sends a cause (an
         * older version) does the reason text decide. So the alarm, which sounds again for each new loss,
         * doesn't go off again just because the text changed while the cause stays the same.
         */
        public data class CameraStopped(val cause: String?, val reason: String?) : Loss {
            override fun equals(other: Any?): Boolean =
                other is CameraStopped &&
                    if (cause != null || other.cause != null) cause == other.cause else reason == other.reason

            override fun hashCode(): Int = cause?.hashCode() ?: reason.hashCode()
        }

        /** The control channel has closed. */
        public data object Disconnected : Loss

        /** This device's audio has been cut for 5 s (a call, another app). */
        public data object AudioStopped : Loss
    }

    public sealed interface Status {
        /** Hasn't seen the camera yet in this session. */
        public data object Searching : Status

        public data class Live(val beat: Message.Heartbeat) : Status

        public data class Lost(val loss: Loss) : Status
    }

    public var lastBeat: Message.Heartbeat? = null
        private set
    private var lastBeatAt: Long? = null
    private var everConnected = false

    public fun beat(beat: Message.Heartbeat, at: Long) {
        lastBeat = beat
        lastBeatAt = at
        everConnected = true
    }

    /** The control channel has closed. */
    public fun disconnected() {
        lastBeat = null
        lastBeatAt = null
    }

    /** [audioStoppedSince]: since when this device's audio has been cut, if it is. */
    public fun status(now: Long, audioStoppedSince: Long? = null): Status {
        val status = signalStatus(now)
        if (status is Status.Live && audioStoppedSince != null && now - audioStoppedSince >= AUDIO_TIMEOUT_MS) {
            return Status.Lost(Loss.AudioStopped)
        }
        return status
    }

    private fun signalStatus(now: Long): Status {
        val beat = lastBeat
        val at = lastBeatAt
        if (beat == null || at == null) return if (everConnected) Status.Lost(Loss.Disconnected) else Status.Searching
        if (now - at > BEAT_TIMEOUT_MS) return Status.Lost(Loss.NoBeat)
        if (!beat.streaming) return Status.Lost(Loss.CameraStopped(beat.cause, beat.reason))
        return Status.Live(beat)
    }
}

/**
 * The alarm for a "No signal" episode. Each new reason (even within the same episode) sounds again even if
 * the previous one was silenced. "Silence alarm" only silences the current one.
 */
public class AlarmLatch {
    private var loss: SignalWatch.Loss? = null

    public var silenced: Boolean = false
        private set

    /** The current loss, or null if there is signal. Returns whether the alarm should sound. */
    public fun update(loss: SignalWatch.Loss?): Boolean {
        if (loss != this.loss) {
            this.loss = loss
            silenced = false
        }
        return loss != null && !silenced
    }

    public fun silence() {
        silenced = true
    }
}
