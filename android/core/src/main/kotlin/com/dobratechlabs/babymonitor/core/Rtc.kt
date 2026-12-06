package com.dobratechlabs.babymonitor.core

// WebRTC as the engines see it. The app implements it with the WebRTC library (Unified Plan, no ICE servers,
// no TCP candidates; `docs/protocol.md`, "WebRTC"); the tests, with a fake. Events may come from any thread.
// The engines filter every candidate and SDP that goes in or out: the implementation doesn't have to.

/** A WebRTC connection with the other end of a control channel. */
public interface RtcPeer {
    /** A candidate from the other side, already checked to be `host` on the local network. */
    public fun addRemoteCandidate(candidate: Message.Candidate)

    public fun close()
}

public interface RtcEvents {
    /** A local ICE candidate to send to the other side (trickle ICE). */
    public fun onCandidate(candidate: Message.Candidate)

    /** Negotiation failed, or ICE went to `failed`: the channel is closed and everything starts over. */
    public fun onFailed()

    /** The route WebRTC picked: this side's address and the other side's, if visible. */
    public fun onRoute(local: String?, remote: String?) {}
}

/** The camera's side: sends video (`sendonly`) and audio (`sendrecv`) in a stream called `camera`. */
public interface CameraRtcFactory {
    /** A connection for a viewer; its offer comes through [CameraRtcEvents.onOffer]. */
    public fun offer(events: CameraRtcEvents): CameraRtcPeer
}

public interface CameraRtcPeer : RtcPeer {
    /** The viewer's answer, already filtered. */
    public fun acceptAnswer(sdp: String)
}

public interface CameraRtcEvents : RtcEvents {
    public fun onOffer(sdp: String)
}

/**
 * The viewer's side: receives video and audio, and puts its voice on the audio (`sendrecv`), muted except
 * while talking. If the offer's audio is `sendonly` ([LocalNetwork.audioIsTwoWay]), it can't talk.
 */
public interface ViewerRtcFactory {
    /** A connection for the camera's offer (already filtered, without CVO); its answer comes through [ViewerRtcEvents.onAnswer]. */
    public fun answer(offerSdp: String, events: ViewerRtcEvents): RtcPeer
}

public interface ViewerRtcEvents : RtcEvents {
    public fun onAnswer(sdp: String)
}
