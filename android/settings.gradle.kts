// The baby monitor's Android project. For now only the core (`core`), which is pure Kotlin: it builds and
// tests without the Android SDK. The app will go in a separate `app` module.
pluginManagement {
    repositories {
        gradlePluginPortal()
        mavenCentral()
    }
}

dependencyResolutionManagement {
    repositoriesMode = RepositoriesMode.FAIL_ON_PROJECT_REPOS
    repositories {
        mavenCentral()
    }
}

rootProject.name = "babymonitor"
include(":core")
