// Una RTCPeerConnection que solo usa la red local. Trystero la crea (`rtcPolyfill`) y la maneja como
// una normal; esta clase se pone en medio de lo que entra y lo que sale:
// - sin servidores ICE (ni STUN ni TURN), los pida quien los pida;
// - fuera solo salen candidatos `host` con dirección privada: el SDP local se lee filtrado y los
//   eventos `icecandidate` de otros candidatos no llegan a nadie (el de fin, `candidate: null`, sí);
// - dentro solo entran esos mismos: addIceCandidate ignora los demás y setRemoteDescription filtra;
// - ya conectada, si el par elegido enseña al otro lado una dirección que no es local (ni privada,
//   ni ".local", ni de la misma /64 que la local), se cierra. La dirección local sola nunca cierra.
// Es una fábrica para poder probarla con una clase base falsa.

import { describePair } from './diag'
import { filterSdp, isLanCandidate, remoteVerdict } from './lan'

type IceEvent = Event & { candidate?: { candidate?: string } | null }
type Listener = EventListenerOrEventListenerObject
type IceHandler = ((this: RTCPeerConnection, ev: RTCPeerConnectionIceEvent) => unknown) | null

// El fin de candidatos (null, o un candidato vacío) no lleva dirección: pasa.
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

// El accesor `name` tal como lo define el navegador (en el prototipo o más arriba).
function accessor(proto: object, name: string): PropertyDescriptor {
  for (let p: object | null = proto; p; p = Object.getPrototypeOf(p)) {
    const d = Object.getOwnPropertyDescriptor(p, name)
    if (d) return d
  }
  throw new TypeError(`RTCPeerConnection sin ${name}`)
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

    // Ya conectada: si la dirección del otro lado se ve y no es local, se cierra. Lo que el navegador
    // oculta no se juzga, y la dirección local sola no cuenta (puede ser la IPv6 global propia,
    // emparejada con un ".local" de la misma casa).
    async #checkRoute(): Promise<void> {
      const connected =
        this.connectionState === 'connected' || this.iceConnectionState === 'connected' || this.iceConnectionState === 'completed'
      if (!connected || this.#checking) return
      this.#checking = true
      try {
        const pair = await describePair(this)
        if (pair && remoteVerdict(pair.localAddress, pair.remoteAddress) === 'outside' && this.connectionState !== 'closed') {
          console.warn('Conexión cerrada: la ruta no es solo de la red local', pair)
          this.close()
          // close() no avisa con eventos: así quien la usa (Trystero) ve que está cerrada.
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
