package io.github.shermam.cubetrace.camera

import android.os.Handler
import android.os.HandlerThread
import java.util.concurrent.CountDownLatch
import java.util.concurrent.Executor

/** A thread with a queue: everything a part of the capture owns is touched on its own. */
class Worker(name: String, priority: Int) {
    private val thread = HandlerThread(name, priority).apply { start() }
    val handler = Handler(thread.looper)

    /** Runs on this thread; dropped once the worker is quitting. */
    val executor = Executor { handler.post(it) }

    fun post(task: () -> Unit) {
        handler.post(task)
    }

    /** Runs [task] on this thread and waits for it, giving its result or throwing its exception. */
    fun <T> call(task: () -> T): T {
        var result: Result<T>? = null
        val done = CountDownLatch(1)
        val posted =
            handler.post {
                result = runCatching(task)
                done.countDown()
            }
        check(posted) { "The thread ${thread.name} has ended." }
        done.await()
        return result!!.getOrThrow()
    }

    /** Ends the thread after what is already queued. */
    fun quit() {
        thread.quitSafely()
    }
}
