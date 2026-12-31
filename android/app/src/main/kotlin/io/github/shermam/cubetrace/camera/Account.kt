package io.github.shermam.cubetrace.camera

import android.annotation.SuppressLint
import android.app.Activity
import android.content.Context
import android.os.CancellationSignal
import androidx.credentials.ClearCredentialStateRequest
import androidx.credentials.CredentialManager
import androidx.credentials.CredentialManagerCallback
import androidx.credentials.CustomCredential
import androidx.credentials.GetCredentialRequest
import androidx.credentials.GetCredentialResponse
import androidx.credentials.exceptions.ClearCredentialException
import androidx.credentials.exceptions.GetCredentialCancellationException
import androidx.credentials.exceptions.GetCredentialException
import com.google.android.libraries.identity.googleid.GetSignInWithGoogleOption
import com.google.android.libraries.identity.googleid.GoogleIdTokenCredential
import com.google.firebase.FirebaseApp
import com.google.firebase.auth.FirebaseAuth
import com.google.firebase.auth.FirebaseAuthException
import com.google.firebase.auth.GoogleAuthProvider

/**
 * The Firebase account of the phone, the same as the host's: Google's sign-in through Credential Manager,
 * kept across starts by Firebase. Absent from a build made without `google-services.json`. Used from the
 * main thread. The account's record, `users/{uid}`, is the web app's to write, never this app's.
 */
class Account(private val context: Context) {
    /** How a sign-in ended: [code] and [message] are null when it succeeded. */
    class Outcome(val code: String?, val message: String?, val cancelled: Boolean = false)

    // The Google services plugin makes this resource, only when it ran: R may not have it.
    @SuppressLint("DiscouragedApi")
    private val clientId: String? =
        context.resources
            .getIdentifier("default_web_client_id", "string", context.packageName)
            .takeIf { it != 0 }
            ?.let(context::getString)

    private val auth = if (clientId == null || FirebaseApp.getApps(context).isEmpty()) null else FirebaseAuth.getInstance()

    /** This build knows its Firebase project. */
    val available: Boolean get() = auth != null

    val uid: String? get() = auth?.currentUser?.uid

    /** For the screen alone: never in the log, an event or a file. */
    val email: String? get() = auth?.currentUser?.email

    /** Calls [onChange] soon, with who is signed in already, and at every sign-in and sign-out. */
    fun watch(onChange: () -> Unit) {
        auth?.addAuthStateListener { onChange() }
    }

    fun signIn(activity: Activity, done: (Outcome) -> Unit) {
        val option = GetSignInWithGoogleOption.Builder(clientId ?: return).build()
        CredentialManager.create(context).getCredentialAsync(
            activity,
            GetCredentialRequest.Builder().addCredentialOption(option).build(),
            CancellationSignal(),
            context.mainExecutor,
            object : CredentialManagerCallback<GetCredentialResponse, GetCredentialException> {
                override fun onResult(result: GetCredentialResponse) = enter(result, done)

                override fun onError(e: GetCredentialException) =
                    done(Outcome(e.type, e.message, e is GetCredentialCancellationException))
            },
        )
    }

    private fun enter(response: GetCredentialResponse, done: (Outcome) -> Unit) {
        val credential = response.credential
        val token =
            try {
                check(credential is CustomCredential) { "Not a Google credential: ${credential.type}" }
                GoogleIdTokenCredential.createFrom(credential.data).idToken
            } catch (e: Exception) {
                return done(Outcome(e.javaClass.simpleName, e.message))
            }
        auth?.signInWithCredential(GoogleAuthProvider.getCredential(token, null))?.addOnCompleteListener { task ->
            val e = task.exception
            done(
                if (task.isSuccessful) {
                    Outcome(null, null)
                } else {
                    Outcome((e as? FirebaseAuthException)?.errorCode ?: e?.javaClass?.simpleName ?: "unknown", e?.message)
                },
            )
        }
    }

    fun signOut() {
        auth?.signOut()
        // So that the next sign-in asks which account, instead of taking the last one again.
        CredentialManager.create(context).clearCredentialStateAsync(
            ClearCredentialStateRequest(),
            CancellationSignal(),
            context.mainExecutor,
            object : CredentialManagerCallback<Void?, ClearCredentialException> {
                override fun onResult(result: Void?) = Unit

                override fun onError(e: ClearCredentialException) = Trace.i("sign-out: ${e.type}")
            },
        )
    }
}
