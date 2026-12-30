import groovy.json.JsonSlurper

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
    id("org.jetbrains.kotlin.plugin.compose")
    id("org.jetbrains.kotlin.plugin.serialization")
}
val mobile = JsonSlurper().parse(rootProject.file("version.json")) as Map<*, *>
if (file("google-services.json").exists()) apply(plugin = "com.google.gms.google-services")
android {
    namespace = "io.github.lachaczm.luneta.android"
    compileSdk = 36
    defaultConfig {
        applicationId = mobile["applicationId"] as String
        minSdk = 26
        targetSdk = 36
        versionCode = (mobile["versionCode"] as Number).toInt()
        versionName = mobile["version"] as String
        testInstrumentationRunner = "androidx.test.runner.AndroidJUnitRunner"
        buildConfigField("String", "RELAY_ORIGIN", "\"" + (System.getenv("LUNETA_RELAY_URL") ?: "https://luneta-relay.lachaczmproton.workers.dev") + "\"")
    }
    val keyPath = System.getenv("LUNETA_ANDROID_KEYSTORE")
    signingConfigs {
        if (!keyPath.isNullOrBlank()) create("release") {
            storeFile = file(keyPath)
            storePassword = System.getenv("LUNETA_ANDROID_STORE_PASSWORD")
            keyAlias = "luneta"
            keyPassword = System.getenv("LUNETA_ANDROID_KEY_PASSWORD")
        }
    }
    buildTypes {
        release {
            isMinifyEnabled = false
            if (!keyPath.isNullOrBlank()) signingConfig = signingConfigs.getByName("release")
        }
    }
    buildFeatures { compose = true; buildConfig = true }
    compileOptions { sourceCompatibility = JavaVersion.VERSION_17; targetCompatibility = JavaVersion.VERSION_17 }
    kotlinOptions { jvmTarget = "17" }
    packaging { resources.excludes += setOf("META-INF/DEPENDENCIES", "META-INF/INDEX.LIST") }
}
tasks.matching { it.name == "preReleaseBuild" }.configureEach {
    doFirst {
        require(file("google-services.json").exists()) { "Release requires the Firebase Android configuration." }
        require(!System.getenv("LUNETA_ANDROID_KEYSTORE").isNullOrBlank()) { "Release requires the persistent Luneta signing key." }
        require(!System.getenv("LUNETA_RELAY_URL").isNullOrBlank()) { "Release requires the deployed HTTPS relay." }
    }
}
dependencies {
    implementation(platform("androidx.compose:compose-bom:2025.12.00"))
    implementation("androidx.activity:activity-compose:1.11.0")
    // ZXing brings Fragment 1.0; Activity Result pickers require the modern registry integration.
    implementation("androidx.fragment:fragment:1.8.9")
    implementation("androidx.lifecycle:lifecycle-runtime-ktx:2.9.4")
    implementation("androidx.lifecycle:lifecycle-runtime-compose:2.9.4")
    implementation("androidx.compose.material3:material3")
    implementation("androidx.compose.material:material-icons-extended")
    implementation("androidx.compose.ui:ui-tooling-preview")
    debugImplementation("androidx.compose.ui:ui-tooling")
    implementation("org.jetbrains.kotlinx:kotlinx-serialization-json:1.9.0")
    implementation("com.squareup.okhttp3:okhttp:4.12.0")
    implementation("com.goterl:lazysodium-android:5.2.0@aar")
    implementation("net.java.dev.jna:jna:5.18.1@aar")
    implementation("com.journeyapps:zxing-android-embedded:4.3.0")
    implementation("io.noties.markwon:core:4.6.2")
    implementation("io.noties.markwon:ext-tables:4.6.2")
    implementation("io.noties.markwon:ext-strikethrough:4.6.2")
    implementation(platform("com.google.firebase:firebase-bom:34.7.0"))
    implementation("com.google.firebase:firebase-messaging")
    implementation("androidx.work:work-runtime-ktx:2.10.5")
    testImplementation("junit:junit:4.13.2")
    androidTestImplementation("androidx.test:runner:1.6.2")
    androidTestImplementation("androidx.test.ext:junit:1.2.1")
}
