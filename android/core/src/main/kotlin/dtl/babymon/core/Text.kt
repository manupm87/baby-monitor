package dtl.babymon.core

// Espacio en blanco como lo entiende la implementación de referencia (JavaScript): es lo que
// quita `trim()` y lo que casa con `\s`. Se escribe a mano para que el resultado no dependa de
// la plataforma: `Char.isWhitespace` de Kotlin no incluye U+FEFF y sí U+001C…U+001F, y las
// clases `\s` y `\d` de las expresiones regulares no son las mismas en la JVM y en Android.
internal fun isJsWhitespace(c: Char): Boolean = when (c) {
    '\t', '\n', '\u000B', '\u000C', '\r', ' ', ' ', ' ', ' ', ' ', ' ', ' ', '　', '﻿' -> true
    else -> c in ' '..' '
}

internal fun String.jsTrim(): String {
    var start = 0
    var end = length
    while (start < end && isJsWhitespace(this[start])) start++
    while (end > start && isJsWhitespace(this[end - 1])) end--
    return substring(start, end)
}

// Como `split(/\s+/)`: los trozos entre tiras de espacio en blanco. Si el texto empieza o acaba
// en espacio, el primer o el último trozo es la cadena vacía, igual que en la referencia.
internal fun String.jsSplitWhitespace(): List<String> {
    val fields = ArrayList<String>()
    var start = 0
    var i = 0
    while (i < length) {
        if (isJsWhitespace(this[i])) {
            fields.add(substring(start, i))
            while (i < length && isJsWhitespace(this[i])) i++
            start = i
        } else {
            i++
        }
    }
    fields.add(substring(start))
    return fields
}

// Finales de línea de JavaScript: los que `.` no cruza en una expresión regular.
internal fun isJsLineTerminator(c: Char): Boolean = c == '\n' || c == '\r' || c == ' ' || c == ' '

internal fun isAsciiDigit(c: Char): Boolean = c in '0'..'9'

private const val HEX = "0123456789abcdef"

internal fun ByteArray.toHex(): String {
    val out = StringBuilder(size * 2)
    for (b in this) {
        out.append(HEX[(b.toInt() shr 4) and 0x0f]).append(HEX[b.toInt() and 0x0f])
    }
    return out.toString()
}
