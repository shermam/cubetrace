import groovy.json.JsonSlurper

plugins {
    id("com.android.application")
}

// The Firebase config, which is not in the repository (android/README.md, "The shared key"): without it
// the app is built, runs and records, with no account.
if (file("google-services.json").exists()) {
    apply(plugin = "com.google.gms.google-services")
}

// The key that signs the project's debug builds, so that one installs over another; not in the repository
// either, and without it the machine's own debug key signs.
val projectKey = rootProject.file("keystore/debug.keystore")

// The build the files say wrote them (`app`, docs/DATA-MODEL.md §9), as the web app has it: the
// version of the repository's root package.json and the short SHA of its commit.
val rootPackage = providers.fileContents(rootProject.layout.projectDirectory.file("../package.json")).asText
val appVersion = rootPackage.map { (JsonSlurper().parseText(it) as Map<*, *>)["version"] as String }
val appCommit =
    providers.exec {
        commandLine("git", "rev-parse", "--short=7", "HEAD")
        isIgnoreExitValue = true
    }.standardOutput.asText.map { it.trim().ifEmpty { "unknown" } }

android {
    namespace = "io.github.shermam.cubetrace.camera"
    compileSdk = 37
    buildToolsVersion = "37.0.0"

    defaultConfig {
        applicationId = "io.github.shermam.cubetrace.camera"
        minSdk = 29
        targetSdk = 37
        versionCode = 1
        versionName = appVersion.get()
        buildConfigField("String", "COMMIT", "\"${appCommit.get()}\"")
    }

    signingConfigs {
        getByName("debug") {
            if (projectKey.exists()) {
                storeFile = projectKey
                storePassword = "android"
                keyAlias = "androiddebugkey"
                keyPassword = "android"
            }
        }
    }

    buildFeatures {
        buildConfig = true
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
}

dependencies {
    // The account and the diagnostics (docs/PLAN.md, N2a). Firebase's 35 and googleid's 1.2.1 are compiled
    // with Kotlin 2.4, which the Kotlin of this Android Gradle Plugin (2.2) cannot read.
    implementation(platform("com.google.firebase:firebase-bom:34.19.0"))
    implementation("com.google.firebase:firebase-auth")
    implementation("com.google.firebase:firebase-firestore")
    implementation("com.google.firebase:firebase-functions")
    implementation("androidx.credentials:credentials:1.6.0")
    implementation("androidx.credentials:credentials-play-services-auth:1.6.0")
    implementation("com.google.android.libraries.identity.googleid:googleid:1.2.0")

    testImplementation("junit:junit:4.13.2")
    // A JSON parser for the JVM tests (Android's own is a stub there).
    testImplementation("org.json:json:20251224")
    testImplementation("org.apache.groovy:groovy-json:4.0.27")
}
