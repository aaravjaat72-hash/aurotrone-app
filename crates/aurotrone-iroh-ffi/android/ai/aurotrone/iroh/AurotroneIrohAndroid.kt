package ai.aurotrone.iroh

import android.content.Context

/** Call from Application.onCreate before any endpoint is bound. */
object AurotroneIrohAndroid {
    init { System.loadLibrary("aurotrone_iroh_ffi") }

    fun install(context: Context) = installNative(context.applicationContext)

    @JvmStatic private external fun installNative(application: Context)
}
