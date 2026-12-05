plugins {
    id("com.android.application")
}

android {
    namespace = "ar.vorder.critic"
    compileSdk = 34

    defaultConfig {
        applicationId = "ar.vorder.critic"
        minSdk = 26
        targetSdk = 34
        versionCode = (System.getenv("GITHUB_RUN_NUMBER") ?: "1").toInt()
        versionName = "1.0." + (System.getenv("GITHUB_RUN_NUMBER") ?: "0")
    }

    signingConfigs {
        // Llave fija para que cada APK nuevo se instale encima del anterior sin desinstalar.
        create("butaca") {
            storeFile = file("critic.keystore")
            storePassword = "butaca123"
            keyAlias = "butaca"
            keyPassword = "butaca123"
        }
    }

    buildTypes {
        getByName("release") {
            isMinifyEnabled = false
            signingConfig = signingConfigs.getByName("butaca")
        }
        getByName("debug") {
            signingConfig = signingConfigs.getByName("butaca")
        }
    }

    lint {
        checkReleaseBuilds = false
        abortOnError = false
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
}

dependencies {
    implementation("androidx.webkit:webkit:1.11.0")
}
