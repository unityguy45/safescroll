package xyz.safescroll.app

import android.app.Activity
import android.os.Bundle
import android.webkit.WebView

/** Hosts the extension's PIN-protected dashboard.html from app assets. */
class DashboardActivity : Activity() {
    private lateinit var webView: WebView

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        webView = WebView(this).apply { fitsSystemWindows = true }
        setContentView(webView)
        setupSafeWebView(webView, Scripts.engine(this), setOf(ASSET_ORIGIN))
        webView.loadUrl("$ASSET_ORIGIN/assets/extension/dashboard.html")
    }

    @Deprecated("Deprecated in Java")
    override fun onBackPressed() {
        if (webView.canGoBack()) webView.goBack() else super.onBackPressed()
    }
}
