import org.gradle.api.tasks.testing.logging.TestExceptionFormat
import org.jetbrains.kotlin.gradle.dsl.JvmTarget

// The native app protocol core (docs/protocol.md): no UI and nothing from Android, only the Kotlin standard
// library, javax.crypto, java.net and kotlinx's JSON. It builds and tests on any JDK.
plugins {
    alias(libs.plugins.kotlin.jvm)
}

// Java 17, so the app module can use it as is; it builds with whatever JDK there is (17 or later).
java {
    sourceCompatibility = JavaVersion.VERSION_17
    targetCompatibility = JavaVersion.VERSION_17
}

kotlin {
    explicitApi()
    compilerOptions {
        jvmTarget = JvmTarget.JVM_17
        freeCompilerArgs.add("-Xjdk-release=17")
        allWarningsAsErrors = true
    }
}

dependencies {
    implementation(libs.serialization.json)
    testImplementation(kotlin("test"))
}

tasks.test {
    useJUnitPlatform()
    // The shared protocol vectors, the same ones the iOS kit and the reference check.
    val vectors = rootProject.file("../docs/protocol-vectors.json")
    inputs.file(vectors).withPropertyName("vectors")
    systemProperty("babymonitor.vectors", vectors.absolutePath)
    // Failures are read in the console.
    reports.html.required = false
    testLogging {
        events("failed")
        exceptionFormat = TestExceptionFormat.FULL
        showStandardStreams = true
    }
}
