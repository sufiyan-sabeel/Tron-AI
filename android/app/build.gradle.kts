plugins {
    id("com.android.application")
}

android {
    namespace = "ai.tron.app"
    compileSdk = 34

    defaultConfig {
        applicationId = "ai.tron.app"
        minSdk = 24
        targetSdk = 34
        versionCode = 5
        versionName = "0.3.1"

        ndk {
            // The universal APK also carries x86_64 so emulators and x86 devices install it.
            abiFilters += listOf("arm64-v8a", "armeabi-v7a", "x86_64")
        }
    }

    signingConfigs {
        create("release") {
            val storePath = System.getenv("TRON_KEYSTORE_PATH")
            if (!storePath.isNullOrBlank()) {
                storeFile = file(storePath)
                storePassword = System.getenv("TRON_KEYSTORE_PASSWORD")
                keyAlias = System.getenv("TRON_KEY_ALIAS")
                keyPassword = System.getenv("TRON_KEY_PASSWORD")
            }
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = false
            // Signed with the project release keystore when the TRON_KEYSTORE_* secrets are configured;
            // otherwise with the Android debug key, so the APK is installable but the signature changes
            // between builds. See android/README.md.
            signingConfig = if (System.getenv("TRON_KEYSTORE_PATH").isNullOrBlank()) {
                signingConfigs.getByName("debug")
            } else {
                signingConfigs.getByName("release")
            }
        }
        debug {
            applicationIdSuffix = ".debug"
        }
    }

    splits {
        abi {
            isEnable = true
            reset()
            // The split list also decides which ABIs go into the universal APK, so x86_64 is listed
            // here: the universal APK then carries arm64-v8a + armeabi-v7a + x86_64 (emulators).
            include("arm64-v8a", "armeabi-v7a", "x86_64")
            isUniversalApk = true
        }
    }

    externalNativeBuild {
        cmake {
            path = file("src/main/cpp/CMakeLists.txt")
            version = "3.22.1"
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
}
