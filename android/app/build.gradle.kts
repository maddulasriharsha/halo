plugins {
    id("com.android.application")
}

android {
    namespace = "com.sriharsha.halo"
    compileSdk = 36

    defaultConfig {
        applicationId = "com.sriharsha.halo"
        minSdk = 26          // Android 8: drawing over other apps the modern way
        targetSdk = 36
        versionCode = 1
        versionName = "1.0.0"
    }

    buildTypes {
        release {
            optimization { enable = false }
        }
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
}

// The full-screen lyrics are the desktop app's own page (stage.html and its scripts), copied in at build time so the
// phone always shows exactly what the desktop shows. A small script (android-shim.js) stands in for the desktop app.
val desktop = rootProject.file("..")
val webOut = file("src/main/assets/web")
val copyWeb by tasks.registering(Copy::class) {
    from(desktop) {
        include("stage.html", "shared.js", "views2.js", "lineanim.js", "edge.js", "panel.js", "share.js", "translit.js")
        filter { line: String -> line.replace("<script src=\"edge.js\"></script>", "<script src=\"android-shim.js\"></script>\n<script src=\"edge.js\"></script>")
            .replace("</head>", "<link rel=\"stylesheet\" href=\"android.css\">\n</head>")
            .replace("halo@windows:~\$", "halo@android:~\$") }
    }
    from(file("src/main/web"))
    into(webOut)
}
tasks.named("preBuild") { dependsOn(copyWeb) }
