package xyz.safescroll.app

import android.annotation.SuppressLint
import android.app.Activity
import android.net.Uri
import android.webkit.CookieManager
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.webkit.WebViewAssetLoader
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import org.json.JSONObject

const val ASSET_ORIGIN = "https://appassets.androidplatform.net"

object Scripts {
    private fun read(a: Activity, path: String) = a.assets.open("extension/$path").bufferedReader().use { it.readText() }
    private fun iife(src: String) = "(function(){\n$src\n})();\n"

    /** chrome.* shim + theme catalogue + the extension's background logic. */
    fun engine(a: Activity): String =
        read(a, "android-shim.js") + iife(read(a, "src/themes.js")) + iife(read(a, "src/background.js")) +
            "window.__ssSetPhase && __ssSetPhase('content');\n"

    /** Engine + content CSS + content script, injected into feed pages before they render. */
    fun feed(a: Activity): String {
        val css = JSONObject.quote(read(a, "src/content.css"))
        return engine(a) +
            "(function(){var s=document.createElement('style');s.textContent=$css;(document.head||document.documentElement).appendChild(s);})();\n" +
            iife(read(a, "src/content.js")) + iife(read(a, "src/usage.js"))
    }
}

fun originOf(url: String): String {
    val u = Uri.parse(url)
    return "${u.scheme}://${u.host}" + if (u.port != -1) ":${u.port}" else ""
}

@SuppressLint("SetJavaScriptEnabled")
fun Activity.setupSafeWebView(webView: WebView, script: String, origins: Set<String>) {
    WebView.setWebContentsDebuggingEnabled(BuildConfig.DEBUG)
    with(webView.settings) {
        javaScriptEnabled = true
        domStorageEnabled = true
        mediaPlaybackRequiresUserGesture = true
    }
    CookieManager.getInstance().setAcceptThirdPartyCookies(webView, true)
    webView.addJavascriptInterface(SafeBridge(this, webView), "SafeScrollNative")
    check(WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT)) { "WebView too old: update Android System WebView" }
    WebViewCompat.addDocumentStartJavaScript(webView, script, origins)
    val loader = WebViewAssetLoader.Builder().addPathHandler("/assets/", WebViewAssetLoader.AssetsPathHandler(this)).build()
    webView.webViewClient = object : WebViewClient() {
        override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse? =
            loader.shouldInterceptRequest(request.url)

        override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
            val scheme = request.url.scheme ?: return true
            return scheme != "http" && scheme != "https" // block intent:// "open in app" redirects
        }
    }
}
