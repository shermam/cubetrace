package io.github.shermam.cubetrace.camera

import com.google.android.gms.tasks.Tasks
import com.google.firebase.functions.FirebaseFunctions
import com.google.firebase.functions.FirebaseFunctionsException
import io.github.shermam.cubetrace.camera.core.FileToSign
import io.github.shermam.cubetrace.camera.core.SendingHeld
import io.github.shermam.cubetrace.camera.core.SignRefused
import io.github.shermam.cubetrace.camera.core.SignedFile
import io.github.shermam.cubetrace.camera.core.Signer
import io.github.shermam.cubetrace.camera.core.Transport
import java.io.File
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.ExecutionException
import java.util.concurrent.TimeUnit
import java.util.concurrent.TimeoutException

/** `signDiagnosticUpload` (functions/src/diagnostics.ts), called with the signed-in account; blocks. */
object CloudSigner : Signer {
    private const val REGION = "us-central1"
    private const val TIMEOUT_S = 70L

    /** What asking again a few seconds later may cure; every other code is a refusal. */
    private val passing =
        setOf(
            FirebaseFunctionsException.Code.INTERNAL,
            FirebaseFunctionsException.Code.UNAVAILABLE,
            FirebaseFunctionsException.Code.DEADLINE_EXCEEDED,
            FirebaseFunctionsException.Code.ABORTED,
            FirebaseFunctionsException.Code.CANCELLED,
            FirebaseFunctionsException.Code.UNKNOWN,
        )

    override fun sign(folder: String, files: List<FileToSign>): List<SignedFile> {
        val request =
            mapOf(
                "folder" to folder,
                // An Int: the SDK sends a Long as an object of its own.
                "files" to
                    files.map { mapOf("name" to it.name, "bytes" to it.bytes.toInt(), "contentType" to it.contentType) },
            )
        val call = FirebaseFunctions.getInstance(REGION).getHttpsCallable("signDiagnosticUpload").call(request)
        val answer =
            try {
                Tasks.await(call, TIMEOUT_S, TimeUnit.SECONDS).data
            } catch (e: ExecutionException) {
                val cause = e.cause
                if (cause is FirebaseFunctionsException && cause.code !in passing) {
                    throw SignRefused(cause.code.name.lowercase().replace('_', '-'), cause.message)
                }
                throw IOException("The signing failed: ${cause?.message}", e)
            } catch (e: TimeoutException) {
                throw IOException("The signing did not answer", e)
            }
        return (answer as? List<*>)?.map(::signed) ?: throw IOException("The signing gave no list")
    }

    private fun signed(item: Any?): SignedFile {
        val map = item as? Map<*, *>
        val name = map?.get("name") as? String
        val url = map?.get("url") as? String
        val headers = map?.get("headers") as? Map<*, *>
        if (name == null || url == null || headers == null) throw IOException("The signing gave an unknown answer")
        return SignedFile(name, url, headers.entries.associate { "${it.key}" to "${it.value}" })
    }
}

/** The PUT to the bucket's signed URL. */
object HttpTransport : Transport {
    private const val CONNECT_MS = 15_000
    private const val READ_MS = 60_000

    override fun put(file: File, bytes: Long, to: SignedFile, goOn: () -> Boolean): Int {
        val connection = URL(to.url).openConnection() as HttpURLConnection
        try {
            connection.requestMethod = "PUT"
            connection.connectTimeout = CONNECT_MS
            connection.readTimeout = READ_MS
            connection.doOutput = true
            // The signature holds the upload to exactly this length.
            connection.setFixedLengthStreamingMode(bytes)
            to.headers.forEach(connection::setRequestProperty)
            file.inputStream().use { from ->
                connection.outputStream.use { into ->
                    val buffer = ByteArray(64 * 1024)
                    while (true) {
                        if (!goOn()) throw SendingHeld()
                        val read = from.read(buffer)
                        if (read < 0) break
                        into.write(buffer, 0, read)
                    }
                }
            }
            return connection.responseCode
        } finally {
            connection.disconnect()
        }
    }
}
