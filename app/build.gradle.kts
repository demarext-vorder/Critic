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
        versionName = "1.0." + (System.getenv("GITHUB_RUN_NUMBER") ?: "0") + (System.getenv("CRITIC_VERSION_SUFFIX") ?: "")
    }

    signingConfigs {
        // La clave de firma NO está en el repo: GitHub Actions la arma desde el secreto SIGNING_KEY.
        create("critic") {
            val ks = System.getenv("CRITIC_KEYSTORE")
            if (ks != null) {
                storeFile = file(ks)
                storeType = "PKCS12"
                storePassword = System.getenv("CRITIC_KEY_PASS")
                keyAlias = "critic"
                keyPassword = System.getenv("CRITIC_KEY_PASS")
            }
        }
    }

    buildTypes {
        getByName("release") {
            isMinifyEnabled = false
            if (System.getenv("CRITIC_KEYSTORE") != null) signingConfig = signingConfigs.getByName("critic")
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
    implementation("androidx.core:core:1.12.0")
    implementation("androidx.browser:browser:1.8.0")   // Custom Tabs: páginas de cines dentro de la app
}
