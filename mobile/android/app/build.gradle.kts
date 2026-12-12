import java.util.Properties

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

// The Oriane key comes from local.properties (gitignored) or the ORIANE_API_KEY env var. Never hard-code it.
val localProps = Properties().apply {
    val f = rootProject.file("local.properties")
    if (f.exists()) f.inputStream().use { load(it) }
}
val orianeKey: String = (project.findProperty("oriane.apiKey") as String?
    ?: localProps.getProperty("oriane.apiKey") ?: System.getenv("ORIANE_API_KEY") ?: "")
val testFeedUrl: String = (project.findProperty("testFeed.url") as String?
    ?: localProps.getProperty("testFeed.url") ?: "http://10.0.2.2:8787/")

android {
    namespace = "xyz.safescroll.app"
    compileSdk = 34

    defaultConfig {
        applicationId = "xyz.safescroll.app"
        minSdk = 26
        targetSdk = 34
        versionCode = 1
        versionName = "0.1.0"
        buildConfigField("String", "ORIANE_API_KEY", "\"$orianeKey\"")
        buildConfigField("String", "TEST_FEED_URL", "\"$testFeedUrl\"")
    }
    buildFeatures { buildConfig = true }
    buildTypes {
        release { isMinifyEnabled = false }
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions { jvmTarget = "17" }
    sourceSets["main"].assets.srcDir(layout.buildDirectory.dir("generated/ssassets"))
}

// Reuse the Chrome extension's JS/CSS/dashboard as-is.
val copyExtension by tasks.registering(Copy::class) {
    from(rootProject.file("../../extension")) { exclude("config.local.json", "manifest.json", "popup.html", "ui/popup.*") }
    from(rootProject.file("../shared"))
    into(layout.buildDirectory.dir("generated/ssassets/extension"))
}
tasks.named("preBuild") { dependsOn(copyExtension) }

dependencies {
    implementation("androidx.webkit:webkit:1.11.0")
    implementation("androidx.core:core-ktx:1.13.1")
}
