plugins {
    // Since AGP 9 the plugin compiles Kotlin itself: no Kotlin plugin of its own is applied.
    id("com.android.application") version "9.5.3" apply false
    // Applied by app/build.gradle.kts, and only where the Firebase config is.
    id("com.google.gms.google-services") version "4.6.0" apply false
}
