package io.github.shermam.cubetrace.camera.core.rig

import java.net.URI
import java.net.URLDecoder
import java.security.MessageDigest

/** What a scanned QR code or a typed text says: the session, when it names one, and the token. */
data class PairingInput(val sessionId: String?, val token: String)

/** `pairing` of a session's document: the token the host shows, hashed, and until when, ms since 1970. */
data class SessionPairing(val tokenHash: String, val expiresMs: Double)

/** The pairing token of docs/RTC.md §5, as packages/rtc/src/pairing.ts reads it. */
object Pairing {
    /** Crockford's base32: no I, L, O or U. */
    private const val ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ"
    private const val LENGTH = 8

    /** How long the host takes a token after showing it. */
    const val TTL_MS = 600_000L

    private val HASH = Regex("[0-9a-f]{64}")

    /**
     * A token as typed: any case, spaces and hyphens ignored, I and L read as 1 and O as 0; null when it is
     * not eight characters of the alphabet.
     */
    fun normalizeToken(text: String): String? =
        text
            .uppercase()
            .filterNot { it.isWhitespace() || it == '-' }
            .replace('I', '1')
            .replace('L', '1')
            .replace('O', '0')
            .takeIf { it.length == LENGTH && it.all(ALPHABET::contains) }

    /** The session and the token of the QR code's URL, or a token typed by hand; null when it is neither. */
    fun parse(text: String): PairingInput? {
        val trimmed = text.trim()
        val query = runCatching { URI(trimmed) }.getOrNull()?.takeIf { it.scheme != null }?.let { it.rawQuery.orEmpty() }
        if (query == null) return normalizeToken(trimmed)?.let { PairingInput(null, it) }
        val token = normalizeToken(parameter(query, "token").orEmpty()) ?: return null
        val session = parameter(query, "session").orEmpty()
        // A document's id, with nothing that could make another path of it.
        return if (session.isEmpty() || '/' in session) null else PairingInput(session, token)
    }

    private fun parameter(query: String, name: String): String? =
        query.split('&').firstOrNull { it.substringBefore('=') == name }?.let {
            runCatching { URLDecoder.decode(it.substringAfter('=', ""), "UTF-8") }.getOrNull()
        }

    /** SHA-256 of a normalized token, as 64 lowercase hex digits: what the documents hold. */
    fun hash(token: String): String =
        MessageDigest.getInstance("SHA-256").digest(token.toByteArray()).joinToString("") { "%02x".format(it) }

    /** The `pairing` of a session's document; null when there is none, or it is not one. */
    fun of(document: Map<String, Any?>): SessionPairing? {
        val pairing = document["pairing"] as? Map<*, *> ?: return null
        val hash = pairing["tokenHash"] as? String ?: return null
        val expires = (pairing["expiresMs"] as? Number)?.toDouble() ?: return null
        return if (HASH.matches(hash)) SessionPairing(hash, expires) else null
    }

    /** Why the session does not take the token of [tokenHash] at [wallMs] (ms since 1970); null when it does. */
    fun refusal(pairing: SessionPairing?, tokenHash: String, wallMs: Long): Refusal? =
        when {
            pairing == null -> Refusal.NO_PAIRING
            wallMs >= pairing.expiresMs -> Refusal.EXPIRED
            pairing.tokenHash != tokenHash -> Refusal.WRONG_TOKEN
            else -> null
        }

    /** Why a code is not taken, in the web page's words. */
    enum class Refusal(val text: String) {
        NO_SESSION(
            "No session takes this code: it belongs to a session this account has no document of, or the " +
                "code is mistyped.",
        ),
        NO_PAIRING("This code was used already, or the host closed it: ask for a new QR code."),
        EXPIRED("This code expired: ask the host to show a new QR code."),
        WRONG_TOKEN("This code is not the one the host shows: check it, or scan the QR code."),
    }
}
