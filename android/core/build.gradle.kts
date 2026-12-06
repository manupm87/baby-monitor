import org.gradle.api.tasks.testing.logging.TestExceptionFormat
import org.jetbrains.kotlin.gradle.dsl.JvmTarget

// Núcleo del protocolo entre apps (docs/protocolo-apps.md), sin interfaz, sin red y sin nada de
// Android: solo la biblioteca estándar de Kotlin, javax.crypto y el JSON de kotlinx.
plugins {
    alias(libs.plugins.kotlin.jvm)
}

// Java 17 para que lo use tal cual el módulo de la app; se compila con el JDK que haya (17 o más).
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
    // Los vectores del protocolo son los del repositorio, los mismos que comprueba la web.
    val vectors = rootProject.file("../docs/protocolo-apps-vectores.json")
    inputs.file(vectors).withPropertyName("vectors")
    systemProperty("babymon.vectors", vectors.absolutePath)
    // Los fallos se leen en la consola. El informe HTML se quita: usa el nombre de cada prueba
    // como nombre de archivo, y con tildes falla donde el sistema no usa UTF-8.
    reports.html.required = false
    testLogging {
        events("failed")
        exceptionFormat = TestExceptionFormat.FULL
        showStandardStreams = true
    }
}
