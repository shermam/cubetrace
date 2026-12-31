package io.github.shermam.cubetrace.camera

import com.google.android.gms.tasks.Task
import com.google.firebase.firestore.DocumentReference
import com.google.firebase.firestore.DocumentSnapshot
import com.google.firebase.firestore.FirebaseFirestore
import com.google.firebase.firestore.Query
import com.google.firebase.firestore.Source
import io.github.shermam.cubetrace.camera.core.rig.Cancel
import io.github.shermam.cubetrace.camera.core.rig.Document
import io.github.shermam.cubetrace.camera.core.rig.SignalingStore
import java.util.concurrent.Executor

/** The signaling's documents in Firestore (docs/DATA-MODEL.md §10), with the signed-in account. */
class RigStore(private val uid: () -> String?, private val executor: Executor) : SignalingStore {
    private val store get() = FirebaseFirestore.getInstance()

    // From the server alone: a pairing of the phone's cache may be one the host closed.
    override fun session(sessionId: String, done: (Result<Document?>) -> Unit) =
        answer(store.collection("sessions").document(sessionId).get(Source.SERVER), done, ::document)

    override fun newestSessions(limit: Int, done: (Result<List<Document>>) -> Unit) {
        val newest =
            store
                .collection("sessions")
                .whereEqualTo("owner", uid())
                .orderBy("createdMs", Query.Direction.DESCENDING)
                .limit(limit.toLong())
        answer(newest.get(Source.SERVER), done) { found -> found.documents.mapNotNull(::document) }
    }

    override fun createPeer(sessionId: String, peerId: String, fields: Map<String, Any?>, done: (Throwable?) -> Unit) =
        written(peer(sessionId, peerId).set(fields), done)

    override fun updatePeer(sessionId: String, peerId: String, fields: Map<String, Any?>, done: (Throwable?) -> Unit) =
        written(peer(sessionId, peerId).update(fields), done)

    override fun watchPeer(sessionId: String, peerId: String, next: (Document?) -> Unit): Cancel {
        val listening =
            peer(sessionId, peerId).addSnapshotListener(executor) { snapshot, error ->
                if (error != null) Trace.i("rig: the pairing's document cannot be watched: ${error.code}")
                if (snapshot != null) next(document(snapshot))
            }
        return Cancel(listening::remove)
    }

    override fun addCandidate(sessionId: String, peerId: String, fields: Map<String, Any?>, done: (Throwable?) -> Unit) =
        written(peer(sessionId, peerId).collection("callerCandidates").add(fields), done)

    override fun watchCandidates(sessionId: String, peerId: String, next: (List<Document>) -> Unit): Cancel {
        val candidates = peer(sessionId, peerId).collection("calleeCandidates").orderBy("createdMs")
        val listening =
            candidates.addSnapshotListener(executor) { snapshot, error ->
                if (error != null) Trace.i("rig: the host's candidates cannot be watched: ${error.code}")
                if (snapshot != null) next(snapshot.documents.mapNotNull(::document))
            }
        return Cancel(listening::remove)
    }

    private fun peer(sessionId: String, peerId: String): DocumentReference =
        store.collection("sessions").document(sessionId).collection("peers").document(peerId)

    private fun document(snapshot: DocumentSnapshot): Document? = snapshot.data?.let { Document(snapshot.id, it) }

    private fun <T, R> answer(task: Task<T>, done: (Result<R>) -> Unit, read: (T) -> R) {
        task.addOnCompleteListener(executor) { ended ->
            done(runCatching { read(ended.result) }.recoverCatching { throw ended.exception ?: it })
        }
    }

    private fun written(task: Task<*>, done: (Throwable?) -> Unit) {
        task.addOnCompleteListener(executor) { done(it.exception) }
    }
}
