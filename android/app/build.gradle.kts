import groovy.json.JsonSlurper

plugins {
    id("com.android.application")
}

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

    buildFeatures {
        buildConfig = true
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
}

dependencies {
    testImplementation("junit:junit:4.13.2")
    // A JSON parser for the JVM tests (Android's own is a stub there).
    testImplementation("org.apache.groovy:groovy-json:4.0.27")
}
