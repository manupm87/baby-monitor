package dtl.babymon.core

import java.io.ByteArrayOutputStream
import java.security.SecureRandom

// El saludo y el canal cifrado de una conexión TCP (docs/protocolo-apps.md, sección 6), sin red:
// entran los bytes que llegan y salen los que hay que mandar. Lleva el saludo en claro, las
// claves, el `hola` de cada lado y, después, los mensajes cifrados. Los plazos los pone quien
// tenga la conexión. No es segura entre hilos: se usa desde uno solo.
public class Session(
    private val side: Side,
    houseKey: ByteArray,
    // El `hola` propio. Quien escucha siempre es una cámara.
    private val hello: Hello,
    // El azar del saludo; null para sacarlo del generador del sistema. Las pruebas lo fijan.
    nonce: ByteArray? = null,
) {
    // Quien llama abre la conexión TCP; quien escucha la acepta.
    public enum class Side { CLIENT, SERVER }

    // Lo que sale de entregar unos bytes: lo que hay que mandar al otro lado, los mensajes que han
    // llegado ya con el saludo hecho y, si la conexión se tiene que cerrar, por qué. `reply` se
    // manda también cuando hay `failure`, y después se cierra.
    public class Step internal constructor(
        public val reply: ByteArray,
        public val messages: List<SignalMessage>,
        public val failure: ProtocolError?,
    )

    private enum class State { NEW, CLEAR_HELLO, HELLO, SECURE, FAILED }

    private val houseKey = houseKey.copyOf()
    private val nonce = nonce?.copyOf() ?: ByteArray(ProtocolV1.NONCE_LENGTH).also(SecureRandom()::nextBytes)
    private val reader = FrameReader()
    private var state = if (side == Side.CLIENT) State.NEW else State.CLEAR_HELLO
    private var sealer: Sealer? = null
    private var opener: Opener? = null

    // El `hola` del otro lado, cuando ya se ha descifrado y comprobado.
    public var peerHello: Hello? = null
        private set

    // Por qué se ha cerrado, si se ha cerrado por un error del protocolo.
    public var failure: ProtocolError? = null
        private set

    // El saludo está completo: el otro lado ha demostrado que tiene el código.
    public val isSecure: Boolean get() = state == State.SECURE

    init {
        require(this.nonce.size == ProtocolV1.NONCE_LENGTH) { "azar de 32 bytes" }
        require(side == Side.CLIENT || hello.role == Role.CAMERA) { "quien escucha siempre es una cámara" }
    }

    // Lo primero que se manda al abrir la conexión: quien llama, su saludo en claro; quien
    // escucha, nada (espera el del otro).
    public fun start(): ByteArray {
        if (side == Side.SERVER) return ByteArray(0)
        check(state == State.NEW) { "la sesión ya ha empezado" }
        state = State.CLEAR_HELLO
        return Framing.frame(Framing.clearHello(nonce))
    }

    // Entrega bytes llegados de la red, en el orden en que llegan y partidos como sea.
    public fun receive(bytes: ByteArray): Step {
        check(state != State.NEW) { "falta start()" }
        val reply = ByteArrayOutputStream()
        val messages = ArrayList<SignalMessage>()
        if (state != State.FAILED) {
            try {
                reader.append(bytes)
                while (true) handle(reader.next() ?: break, reply, messages)
            } catch (e: ProtocolException) {
                state = State.FAILED
                failure = e.error
            }
        }
        return Step(reply.toByteArray(), messages, failure)
    }

    // Un mensaje cifrado y en su marco, listo para mandar. Solo con el saludo completo: quien
    // escucha no manda nada cifrado hasta haber descifrado el `hola` del otro.
    public fun send(message: SignalMessage): ByteArray {
        check(state == State.SECURE) { "el saludo no está completo" }
        require(message !is Hello) { "el `hola` lo manda la sesión" }
        return sealed(message)
    }

    private fun handle(payload: ByteArray, reply: ByteArrayOutputStream, messages: MutableList<SignalMessage>) {
        when (state) {
            State.CLEAR_HELLO -> {
                val peerNonce = readClearHello(payload, reply)
                val keys = when (side) {
                    Side.CLIENT -> Keys.sessionKeys(houseKey, clientNonce = nonce, serverNonce = peerNonce)
                    Side.SERVER -> Keys.sessionKeys(houseKey, clientNonce = peerNonce, serverNonce = nonce)
                }
                // Cada lado cifra con la clave de su sentido y descifra con la del otro.
                sealer = Sealer(if (side == Side.CLIENT) keys.clientToServer else keys.serverToClient)
                opener = Opener(if (side == Side.CLIENT) keys.serverToClient else keys.clientToServer)
                reply.write(if (side == Side.CLIENT) sealed(hello) else Framing.frame(Framing.clearHello(nonce)))
                state = State.HELLO
            }
            State.HELLO -> {
                // Un `t` desconocido se ignora; cualquier otro mensaje antes del `hola` es un error.
                val message = SignalMessage.decode(opener!!.open(payload)) ?: return
                if (message !is Hello) throw ProtocolException(ProtocolError.BadMessage)
                if (side == Side.CLIENT && message.role != Role.CAMERA) throw ProtocolException(ProtocolError.BadMessage)
                if (side == Side.SERVER) reply.write(sealed(hello))
                peerHello = message
                state = State.SECURE
            }
            State.SECURE -> {
                val message = SignalMessage.decode(opener!!.open(payload)) ?: return
                if (message is Hello) throw ProtocolException(ProtocolError.BadMessage)
                messages.add(message)
            }
            State.NEW, State.FAILED -> error("sin conexión")
        }
    }

    // Comprueba el saludo en claro del otro lado, en el orden de la especificación, y devuelve su
    // azar. Ante otra versión, quien escucha responde igualmente con su saludo en claro, para que
    // el otro lado también lo sepa.
    private fun readClearHello(payload: ByteArray, reply: ByteArrayOutputStream): ByteArray {
        val magic = ProtocolV1.MAGIC
        if (payload.size < magic.size + 1 || !payload.copyOf(magic.size).contentEquals(magic)) {
            throw ProtocolException(ProtocolError.BadHello)
        }
        val version = payload[magic.size].toInt() and 0xff
        if (version != ProtocolV1.VERSION) {
            if (side == Side.SERVER) reply.write(Framing.frame(Framing.clearHello(nonce)))
            throw ProtocolException(ProtocolError.VersionMismatch(version))
        }
        if (payload.size != ProtocolV1.CLEAR_HELLO_LENGTH) throw ProtocolException(ProtocolError.BadHello)
        return payload.copyOfRange(magic.size + 1, payload.size)
    }

    private fun sealed(message: SignalMessage): ByteArray {
        val plaintext = message.encode()
        // Se comprueba antes de cifrar, para no gastar un contador en un mensaje que no cabe.
        if (plaintext.size + TAG_LENGTH > ProtocolV1.MAX_PAYLOAD) throw ProtocolException(ProtocolError.FrameTooLarge)
        return Framing.frame(sealer!!.seal(plaintext))
    }

    private companion object {
        const val TAG_LENGTH = 16
    }
}
