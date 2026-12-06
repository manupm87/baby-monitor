package dtl.babymon.core

import java.security.GeneralSecurityException
import javax.crypto.Cipher
import javax.crypto.spec.GCMParameterSpec
import javax.crypto.spec.SecretKeySpec

// Cifrado de los mensajes (docs/protocolo-apps.md, sección 6): AES-256-GCM con la clave del
// sentido, un contador por sentido en el nonce y la marca y la versión como datos asociados.
private const val TAG_BITS = 128

// El último contador que se usa es 2^64 − 2: quien necesitaría 2^64 − 1 cierra la conexión.
private val LAST_COUNTER = ULong.MAX_VALUE - 1uL

// Nonce de 12 bytes: 4 a cero y el contador en 8 bytes, orden de red.
private fun cipher(mode: Int, key: ByteArray, counter: ULong): Cipher {
    check(counter <= LAST_COUNTER) { "contador agotado" }
    val nonce = ByteArray(12)
    for (i in 0 until 8) nonce[4 + i] = (counter shr (8 * (7 - i))).toByte()
    return Cipher.getInstance("AES/GCM/NoPadding").apply {
        init(mode, SecretKeySpec(key, "AES"), GCMParameterSpec(TAG_BITS, nonce))
        updateAAD(ProtocolV1.AAD)
    }
}

// Cifra lo que manda un lado. Lleva su contador: 0 en el primer mensaje, y sube de uno en uno.
public class Sealer internal constructor(key: ByteArray, private var counter: ULong) {
    private val key = key.copyOf()

    public constructor(key: ByteArray) : this(key, 0uL)

    init {
        require(key.size == 32) { "clave de 32 bytes" }
    }

    // El texto cifrado seguido de la etiqueta de 16 bytes: la carga de un marco.
    public fun seal(plaintext: ByteArray): ByteArray {
        val sealed = cipher(Cipher.ENCRYPT_MODE, key, counter).doFinal(plaintext)
        counter++
        return sealed
    }
}

// Descifra lo que llega del otro lado, con el contador que toca: el contador no viaja, así que un
// mensaje repetido, saltado, devuelto o cambiado no se descifra.
public class Opener internal constructor(key: ByteArray, private var counter: ULong) {
    private val key = key.copyOf()

    public constructor(key: ByteArray) : this(key, 0uL)

    init {
        require(key.size == 32) { "clave de 32 bytes" }
    }

    // Lanza `NotAuthentic` si la carga no es auténtica con esta clave y este contador.
    public fun open(sealed: ByteArray): ByteArray {
        val plaintext = try {
            cipher(Cipher.DECRYPT_MODE, key, counter).doFinal(sealed)
        } catch (e: GeneralSecurityException) {
            throw ProtocolException(ProtocolError.NotAuthentic)
        }
        counter++
        return plaintext
    }
}
