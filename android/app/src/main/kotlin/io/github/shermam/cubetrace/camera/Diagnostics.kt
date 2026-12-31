package io.github.shermam.cubetrace.camera

import android.app.Activity
import android.content.Context
import android.hardware.camera2.CameraManager
import android.net.ConnectivityManager
import android.net.Network
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.Process
import com.google.android.gms.tasks.Task
import com.google.android.gms.tasks.Tasks
import com.google.firebase.firestore.FirebaseFirestore
import com.google.firebase.firestore.FirebaseFirestoreException
import io.github.shermam.cubetrace.camera.core.DiagnosticsSender
import io.github.shermam.cubetrace.camera.core.EventDevice
import io.github.shermam.cubetrace.camera.core.EventQueue
import io.github.shermam.cubetrace.camera.core.PendingFolder
import io.github.shermam.cubetrace.camera.core.cloudEvent
import io.github.shermam.cubetrace.camera.core.orphans
import io.github.shermam.cubetrace.camera.core.scrubbed
import java.io.File
import java.time.LocalDate
import java.util.concurrent.atomic.AtomicBoolean

/**
 * The phone's evidence on its way to the account (docs/DIAGNOSTICS.md, "The native app's evidence"): the
 * events into Firestore, and each recording's small files into the bucket. One per process, called from the
 * main thread; nothing here is waited for by the capture, and nothing here can fail it.
 */
class Diagnostics(
    private val context: Context,
    /** The process's start, which names its log's folder in the bucket. */
    private val start: String,
) {
    private val settings = Settings(context)
    private val main = Handler(Looper.getMainLooper())
    private val device = EventDevice.of(settings.deviceName, settings.installationId, Build.MANUFACTURER, Build.MODEL)

    // The events' thread, which has the queue; and the files', at the lowest priority there is.
    private val events = Worker("events", Process.THREAD_PRIORITY_BACKGROUND)
    private val files = Worker("sender", Process.THREAD_PRIORITY_LOWEST)
    private val queue = EventQueue(settings.dayCount, { settings.dayCount = it })
    private val flushSoon = Runnable { flush() }

    /** Not the recordings' folder: only copies of logs, deleted once sent. */
    private val logs = File(context.filesDir, "diagnostics")
    private val sweepQueued = AtomicBoolean(false)

    @Volatile private var uid: String? = null

    /** While true no file is sent: the encoder's throughput is not shared. Set false, the sending goes on. */
    @Volatile
    var recording = false
        set(value) {
            field = value
            if (!value) sendPending()
        }

    val account = Account(context)

    /** Called on the main thread when what the screen says of the account or the sending changes. */
    var onChange: (() -> Unit)? = null

    /** The last sending's end, for the screen. */
    var lastSending: String? = null
        private set

    private val sender =
        DiagnosticsSender(
            installation = device.installation,
            signer = CloudSigner,
            transport = HttpTransport,
            goOn = { !recording && uid != null },
            sleep = Thread::sleep,
            nowMs = System::currentTimeMillis,
            listener = Sending(),
        )

    init {
        uid = account.uid
        sayStart()
        if (uid != null) record("account.signin", "outcome" to "resumed", "code" to null)
        queueOrphans()
        account.watch(::onAccount)
        if (account.available) {
            context.getSystemService(ConnectivityManager::class.java).registerDefaultNetworkCallback(
                object : ConnectivityManager.NetworkCallback() {
                    override fun onAvailable(network: Network) = sendPending()
                },
            )
        }
    }

    /** Records that [kind] happened now; its facts are named in docs/DIAGNOSTICS.md. */
    fun record(kind: String, vararg facts: Pair<String, Any?>) = record(kind, mapOf(*facts))

    fun record(kind: String, facts: Map<String, Any?>) {
        if (!account.available) return
        val tsMs = System.currentTimeMillis()
        guarded(events, "events") { add(tsMs, kind, facts) }
    }

    /** What went wrong in [where]: `camera`, `encoder`, `recorder`, `rig`, `signin` or `diagnostics`. */
    fun error(where: String, message: String?) = record("error.app", "where" to where, "message" to message)

    /**
     * In the background the process may end at any moment: what is queued is written, and no longer waits.
     * Back on the screen the files go on: a network the system had blocked meanwhile is not a new one, so
     * no callback says that it can be used again.
     */
    fun setBackground(background: Boolean) {
        events.post {
            queue.background = background
            if (background) flush()
        }
        if (!background) sendPending()
    }

    fun signIn(activity: Activity) =
        account.signIn(activity) { outcome ->
            record("account.signin", "outcome" to if (outcome.code == null) "ok" else "failed", "code" to outcome.code)
            if (outcome.code != null) {
                val how = if (outcome.cancelled) "cancelled" else "error"
                Trace.i("sign-in: $how: ${outcome.code}: ${scrubbed(outcome.message.orEmpty())}")
                if (!outcome.cancelled) error("signin", "${outcome.code}: ${outcome.message}")
                // Google's provider also calls cancelled what it refused itself (a key it does not know): the
                // message is the only way to tell that from a sheet the person closed.
                val said = if (outcome.cancelled) "Not signed in" else "The sign-in failed"
                lastSending = "$said: ${outcome.message ?: outcome.code}"
            } else {
                Trace.i("sign-in: ok")
                lastSending = null
            }
            onChange?.invoke()
        }

    /** Signs out once what is queued has reached the account, or after a moment without the network. */
    fun signOut() {
        record("account.signout")
        val left = AtomicBoolean(false)
        val leave = {
            if (!left.getAndSet(true)) account.signOut()
        }
        main.postDelayed(leave, SIGN_OUT_WAIT_MS)
        events.post { flush().addOnCompleteListener { leave() } }
    }

    /** Queues a finished recording's small files, with the log so far; its videos stay on the phone. */
    fun queueRecording(folder: File) {
        if (!account.available) return
        guarded(events, "queueing ${folder.name}") {
            Trace.copyTo(folder)
            PendingFolder(folder).fill()
            sendPending()
        }
    }

    /** Queues the recordings an earlier start left unfinished, each with that start's log: how it died. */
    private fun queueOrphans() {
        if (!account.available) return
        guarded(files, "looking for unfinished recordings") {
            val root = CaptureEngine.root(context)
            val dir = Trace.dir(context)
            val folders = root.listFiles().orEmpty().filter { it.isDirectory }
            val found = orphans(folders.associate { it.name to it.list().orEmpty().toList() }, dir.list().orEmpty().toList(), start)
            for (orphan in found) {
                val folder = File(root, orphan.folder)
                Trace.i("diagnostics: ${orphan.folder} was never finished: queued with ${orphan.log ?: "this start's log"}")
                // Before the copy too, whose presence says that the folder was queued once.
                PendingFolder(folder).fill()
                if (orphan.log == null) {
                    Trace.copyTo(folder)
                } else {
                    File(dir, orphan.log).copyTo(File(folder, orphan.log), overwrite = true)
                }
                PendingFolder(folder).fill()
            }
            if (found.isNotEmpty()) sendPending()
        }
    }

    /** Sends the log of this start now, or as soon as the recording, if one runs, is over. */
    fun sendLog() {
        lastSending = "The log is queued."
        onChange?.invoke()
        // On the sender's thread: an earlier copy is not replaced in the middle of its sending.
        guarded(files, "queueing the log") {
            val folder = File(logs, "$LOG_FOLDER$start")
            folder.mkdirs()
            Trace.copyTo(folder)
            PendingFolder(folder).fill()
            sendPending()
        }
    }

    /** Looks for what is pending, unless a look is already queued. */
    private fun sendPending() {
        if (!account.available || sweepQueued.getAndSet(true)) return
        guarded(files, "sending") {
            sweepQueued.set(false)
            // Without a network every folder would only fail; its return calls this again.
            val online = context.getSystemService(ConnectivityManager::class.java).activeNetwork != null
            if (online && uid != null) sender.sweep(listOf(CaptureEngine.root(context), logs))
        }
    }

    private fun onAccount() {
        val now = account.uid
        uid = now
        events.post {
            queue.signedIn = now != null
            if (now != null) flush()
        }
        if (now != null) sendPending()
        onChange?.invoke()
    }

    private fun sayStart() {
        val now = CaptureEngine.BUILD
        val before = settings.lastBuild
        settings.lastBuild = now
        val tsMs = System.currentTimeMillis()
        if (!account.available) return
        guarded(events, "events") {
            // Here and not on the main thread, which has the screen to show; the camera may not answer.
            val camera = runCatching { RearCamera.find(context.getSystemService(CameraManager::class.java)) }.getOrNull()
            add(
                tsMs,
                "app.start",
                mapOf(
                    "previousVersion" to before?.version,
                    "previousCommit" to before?.commit,
                    "updated" to (before != null && before != now),
                    "firstStart" to (before == null),
                    "sdk" to Build.VERSION.SDK_INT,
                    "modes" to camera?.listing,
                    "realtimeTimestamps" to camera?.realtimeTimestamps,
                ),
            )
        }
    }

    // On the events' thread from here.

    private fun add(tsMs: Long, kind: String, facts: Map<String, Any?>) {
        when (queue.add(cloudEvent(tsMs, kind, CaptureEngine.BUILD, device, facts))) {
            EventQueue.Due.NOW -> flush()
            EventQueue.Due.SOON -> events.handler.postDelayed(flushSoon, FLUSH_MS)
            EventQueue.Due.WAIT -> Unit
        }
    }

    /** Writes what is queued; Firestore keeps a batch on the phone until the network takes it. */
    private fun flush(): Task<*> {
        events.handler.removeCallbacks(flushSoon)
        val uid = uid ?: return Tasks.forResult(null)
        val writes =
            queue.take(LocalDate.now().toString()).map { batch ->
                val store = FirebaseFirestore.getInstance()
                val into = store.collection("users").document(uid).collection("events")
                store
                    .runBatch { write -> batch.forEach { write.set(into.document(it.id), it.document) } }
                    .addOnFailureListener { e ->
                        val code = (e as? FirebaseFirestoreException)?.code ?: e.javaClass.simpleName
                        Trace.i("diagnostics: error: ${batch.size} events refused and dropped: $code")
                    }
            }
        return Tasks.whenAll(writes)
    }

    /** Runs [task] on [worker]; what it throws is said, and is never the app's end. */
    private fun guarded(worker: Worker, what: String, task: () -> Unit) =
        worker.post {
            try {
                task()
            } catch (e: Exception) {
                Trace.i("diagnostics: error: $what: $e")
                // The events never record themselves: a failure of theirs could only repeat.
                if (worker === files) error("diagnostics", "$what: $e")
            }
        }

    private inner class Sending : DiagnosticsSender.Listener {
        override fun onSent(folder: String, files: Int, bytes: Long, ms: Long, tries: Int) {
            Trace.i("diagnostics: $folder sent, $files files, $bytes bytes in $ms ms, tries: $tries")
            record("diagnostics.sent", "folder" to folder, "files" to files, "bytes" to bytes, "ms" to ms, "tries" to tries)
            if (folder.startsWith(LOG_FOLDER)) File(logs, folder).deleteRecursively()
            say("$folder: $files files sent")
        }

        override fun onFailed(folder: String, reason: String, files: Int, tries: Int, dropped: Boolean) {
            val how = if (dropped) "refused and dropped" else "not sent yet"
            Trace.i("diagnostics: error: $folder $how ($files files, tries: $tries): $reason")
            record("diagnostics.failed", "folder" to folder, "reason" to reason, "files" to files, "tries" to tries)
            if (dropped && folder.startsWith(LOG_FOLDER)) File(logs, folder).deleteRecursively()
            say("$folder: $files files $how: $reason")
        }

        private fun say(line: String) {
            main.post {
                lastSending = line
                onChange?.invoke()
            }
        }
    }

    private companion object {
        const val LOG_FOLDER = "app-"
        const val FLUSH_MS = 5_000L
        const val SIGN_OUT_WAIT_MS = 3_000L
    }
}
