package xyz.safescroll.app

import android.Manifest
import android.app.Activity
import android.content.Context
import android.content.Intent
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.os.Build
import android.os.Bundle
import android.util.TypedValue
import android.view.Gravity
import android.view.View
import android.widget.ImageButton
import android.widget.LinearLayout
import android.widget.TextView
import android.webkit.WebView

class MainActivity : Activity() {
    private lateinit var webView: WebView
    private lateinit var tabs: List<TextView>
    private val prefs by lazy { getSharedPreferences("ss_app", Context.MODE_PRIVATE) }

    private val sources = listOf("Test feed" to BuildConfig.TEST_FEED_URL, "Instagram" to "https://www.instagram.com/")

    private fun dp(v: Int) = TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, v.toFloat(), resources.displayMetrics).toInt()
    private fun pill(color: Int, radius: Int) = GradientDrawable().apply { setColor(color); cornerRadius = dp(radius).toFloat() }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        if (Build.VERSION.SDK_INT >= 33) requestPermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS), 1)

        val root = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; fitsSystemWindows = true; setBackgroundColor(Color.WHITE) }
        val bar = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            setPadding(dp(16), dp(8), dp(8), dp(8))
        }
        bar.addView(TextView(this).apply {
            text = "SafeScroll"
            textSize = 20f
            typeface = Typeface.DEFAULT_BOLD
            setTextColor(Color.parseColor("#111113"))
        }, LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f))

        val seg = LinearLayout(this).apply { background = pill(Color.parseColor("#F1F1F4"), 10); setPadding(dp(3), dp(3), dp(3), dp(3)) }
        tabs = sources.mapIndexed { i, (label, _) ->
            TextView(this).apply {
                text = label
                textSize = 13f
                typeface = Typeface.DEFAULT_BOLD
                setPadding(dp(12), dp(6), dp(12), dp(6))
                contentDescription = "Show $label"
                setOnClickListener { select(i) }
            }.also { seg.addView(it) }
        }
        bar.addView(seg)
        bar.addView(ImageButton(this).apply {
            setImageResource(R.drawable.ic_shield)
            background = null
            contentDescription = "Parent dashboard"
            setPadding(dp(12), dp(8), dp(8), dp(8))
            setOnClickListener { startActivity(Intent(this@MainActivity, DashboardActivity::class.java)) }
        })
        root.addView(bar)
        root.addView(View(this).apply { setBackgroundColor(Color.parseColor("#E8E8EC")) }, LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, 1))

        webView = WebView(this)
        root.addView(webView, LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, 0, 1f))
        setContentView(root)

        setupSafeWebView(webView, Scripts.feed(this), setOf("https://www.instagram.com", originOf(BuildConfig.TEST_FEED_URL)))
        select(prefs.getInt("source", 0))
    }

    private fun select(i: Int) {
        prefs.edit().putInt("source", i).apply()
        tabs.forEachIndexed { j, t ->
            t.background = if (i == j) pill(Color.parseColor("#111113"), 8) else null
            t.setTextColor(if (i == j) Color.WHITE else Color.parseColor("#6F6F77"))
        }
        webView.loadUrl(sources[i].second)
    }

    override fun onPause() {
        webView.onPause() // marks the page hidden so the usage timer stops
        super.onPause()
    }

    override fun onResume() {
        super.onResume()
        webView.onResume()
        // Pick up settings changed in the parent dashboard.
        webView.evaluateJavascript("window.__ssNative&&__ssNative.settingsChanged()", null)
    }

    @Deprecated("Deprecated in Java")
    override fun onBackPressed() {
        if (webView.canGoBack()) webView.goBack() else super.onBackPressed()
    }
}
