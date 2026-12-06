// Proyecto de Android del monitor de bebé. Por ahora solo el núcleo (`core`), que es Kotlin puro:
// se compila y se prueba sin el SDK de Android. La app irá en un módulo `app` aparte.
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

rootProject.name = "babymon"
include(":core")
