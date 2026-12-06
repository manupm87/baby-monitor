// An RTCPeerConnection that only uses the local network. Trystero creates it (`rtcPolyfill`) and handles
// it like a normal one; this class sits in the middle of what comes in and what goes out:
// - no ICE servers (neither STUN nor TURN), whoever asks for them;
// - only `host` candidates with a private address go out: the local SDP reads filtered and
//   `icecandidate` events for other candidates reach no one (the end one, `candidate: null`, does);
// - only those same ones come in: addIceCandidate ignores the rest and setRemoteDescription filters;
// - once connected, if the selected pair shows an address on the other side that isn't local (not
//   private, not ".local", not in the same /64 as the local one), it closes. The local address alone
//   never closes it.
// It is a factory so it can be tested with a fake base class.

import { describePair } from './diag'
import { filterSdp, isLanCandidate, remoteVerdict } from './lan'

type IceEvent = Event & { candidate?: { candidate?: string } | null }
type Listener = EventListenerOrEventListenerObject
type IceHandler = ((this: RTCPeerConnection, ev: RTCPeerConnectionIceEvent) => unknown) | null

// The end of candidates (null, or an empty candidate) carries no address: it passes.
const allowed = (e: Event): boolean => {
  const c = (e as IceEvent).candidate
  return !c || !c.candidate || isLanCandidate(c.candidate)
}

function filtered(desc: RTCSessionDescription | null): RTCSessionDescription | null {
  if (!desc) return null
  const type = desc.type
  const sdp = filterSdp(desc.sdp ?? '')
  return { type, sdp, toJSON: () => ({ type, sdp }) } as RTCSessionDescription
}

// The `name` accessor as the browser defines it (on the prototype or further up).
function accessor(proto: object, name: string): PropertyDescriptor {
  for (let p: object | null = proto; p; p = Object.getPrototypeOf(p)) {
    const d = Object.getOwnPropertyDescriptor(p, name)
    if (d) return d
  }
  throw new TypeError(`RTCPeerConnection without ${name}`)
}

export function lanPeerConnection(Base: typeof RTCPeerConnection): typeof RTCPeerConnection {
  const read = (name: string) => accessor(Base.prototype, name).get!
  const localDescription = read('localDescription')
  const currentLocalDescription = read('currentLocalDescription')
  const pendingLocalDescription = read('pendingLocalDescription')
  const setNativeIce = accessor(Base.prototype, 'onicecandidate').set!

  class LanPeerConnection extends Base {
    #onIce: IceHandler = null
    #wrapped = new Map<Listener, EventListener>()
    #checking = false

    constructor(config?: RTCConfiguration) {
      super({ ...config, iceServers: [] })
      setNativeIce.call(this, (e: Event) => {
        if (allowed(e)) this.#onIce?.call(this, e as RTCPeerConnectionIceEvent)
      })
      const check = () => void this.#checkRoute()
      super.addEventListener('connectionstatechange', check)
      super.addEventListener('iceconnectionstatechange', check)
    }

    // Once connected: if the other side's address is visible and not local, it closes. What the browser
    // hides isn't judged, and the local address alone doesn't count (it may be our own global IPv6,
    // paired with a ".local" in the same home).
    async #checkRoute(): Promise<void> {
      const connected =
        this.connectionState === 'connected' || this.iceConnectionState === 'connected' || this.iceConnectionState === 'completed'
      if (!connected || this.#checking) return
      this.#checking = true
      try {
        const pair = await describePair(this)
        if (pair && remoteVerdict(pair.localAddress, pair.remoteAddress) === 'outside' && this.connectionState !== 'closed') {
          console.warn('Connection closed: the route is not local network only', pair)
          this.close()
          // close() fires no events: this way its user (Trystero) sees it is closed.

          this.dispatchEvent(new Event('connectionstatechange'))
        }
      } finally {
        this.#checking = false
      }
    }

    get localDescription(): RTCSessionDescription | null {
      return filtered(localDescription.call(this))
    }

    get currentLocalDescription(): RTCSessionDescription | null {
      return filtered(currentLocalDescription.call(this))
    }

    get pendingLocalDescription(): RTCSessionDescription | null {
      return filtered(pendingLocalDescription.call(this))
    }

    get onicecandidate(): IceHandler {
      return this.#onIce
    }

    set onicecandidate(handler: IceHandler) {
      this.#onIce = handler
    }

    addEventListener(type: string, listener: Listener | null, options?: boolean | AddEventListenerOptions): void {
      if (!listener) return
      if (type !== 'icecandidate') return super.addEventListener(type, listener, options)
      let wrapper = this.#wrapped.get(listener)
      if (!wrapper) {
        const fn = listener
        wrapper = (e: Event) => {
          if (!allowed(e)) return
          if (typeof fn === 'function') fn.call(this, e)
          else fn.handleEvent(e)
        }
        this.#wrapped.set(listener, wrapper)
      }
      super.addEventListener(type, wrapper, options)
    }

    removeEventListener(type: string, listener: Listener | null, options?: boolean | EventListenerOptions): void {
      if (!listener) return
      if (type !== 'icecandidate') return super.removeEventListener(type, listener, options)
      const wrapper = this.#wrapped.get(listener)
      if (wrapper) super.removeEventListener(type, wrapper, options)
    }

    addIceCandidate(candidate?: RTCIceCandidateInit | null): Promise<void> {
      const line = candidate?.candidate
      if (line && !isLanCandidate(line)) return Promise.resolve()
      return super.addIceCandidate(candidate)
    }

    setRemoteDescription(description: RTCSessionDescriptionInit): Promise<void> {
      if (typeof description?.sdp !== 'string') return super.setRemoteDescription(description)
      return super.setRemoteDescription({ type: description.type, sdp: filterSdp(description.sdp) })
    }
  }

  return LanPeerConnection
}
