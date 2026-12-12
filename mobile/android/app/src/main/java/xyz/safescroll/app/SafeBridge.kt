package xyz.safescroll.app

import android.Manifest
import android.app.Activity
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import android.util.Base64
import android.webkit.JavascriptInterface
import android.webkit.WebView
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import org.json.JSONArray
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.Executors

/** Native side of android-shim.js: storage, notifications and Oriane HTTP (the API key never reaches page JS). */
class SafeBridge(private val activity: Activity, private val webView: WebView) {
    private val prefs = activity.getSharedPreferences("ss_storage", Context.MODE_PRIVATE)

    @JavascriptInterface
    fun storageGet(keysJson: String): String {
        val keys = if (keysJson == "null") prefs.all.keys.toList() else JSONArray(keysJson).let { a -> List(a.length()) { a.getString(it) } }
        val out = StringBuilder("{")
        var first = true
        for (k in keys) {
            val v = prefs.getString(k, null) ?: continue
            if (!first) out.append(',')
            first = false
            out.append(JSONObject.quote(k)).append(':').append(v)
        }
        return out.append('}').toString()
    }

    @JavascriptInterface
    fun storageSet(pairsJson: String) {
        val pairs = JSONArray(pairsJson)
        val edit = prefs.edit()
        for (i in 0 until pairs.length()) {
            val p = pairs.getJSONArray(i)
            if (p.isNull(1)) edit.remove(p.getString(0)) else edit.putString(p.getString(0), p.getString(1))
        }
        edit.apply()
    }

    @JavascriptInterface
    fun storageRemove(keysJson: String) {
        val keys = JSONArray(keysJson)
        val edit = prefs.edit()
        for (i in 0 until keys.length()) edit.remove(keys.getString(i))
        edit.apply()
    }

    @JavascriptInterface
    fun hasNativeKey(): Boolean = BuildConfig.ORIANE_API_KEY.isNotEmpty()

    @JavascriptInterface
    fun openDashboard() {
        activity.runOnUiThread { activity.startActivity(Intent(activity, DashboardActivity::class.java)) }
    }

    @JavascriptInterface
    fun notify(title: String, message: String) {
        val ctx = activity.applicationContext
        if (Build.VERSION.SDK_INT >= 33 &&
            ContextCompat.checkSelfPermission(ctx, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
        ) return
        val nm = ctx.getSystemService(NotificationManager::class.java)
        nm.createNotificationChannel(NotificationChannel(CHANNEL, "Trend alerts", NotificationManager.IMPORTANCE_DEFAULT))
        val open = PendingIntent.getActivity(
            ctx, 0, Intent(ctx, DashboardActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK), PendingIntent.FLAG_IMMUTABLE
        )
        val n = NotificationCompat.Builder(ctx, CHANNEL)
            .setSmallIcon(R.drawable.ic_shield)
            .setContentTitle(title)
            .setContentText(message)
            .setStyle(NotificationCompat.BigTextStyle().bigText(message))
            .setContentIntent(open)
            .setAutoCancel(true)
            .build()
        NotificationManagerCompat.from(ctx).notify((System.currentTimeMillis() % Int.MAX_VALUE).toInt(), n)
    }

    @JavascriptInterface
    fun http(id: Int, argJson: String) {
        io.execute {
            var status = 599
            var body = ByteArray(0)
            try {
                val a = JSONObject(argJson)
                val url = a.getString("url")
                require(url.startsWith(ORIANE)) { "Only Oriane requests are allowed" }
                val conn = URL(url).openConnection() as HttpURLConnection
                conn.requestMethod = a.optString("method", "GET")
                conn.connectTimeout = 15000
                conn.readTimeout = 60000
                a.optJSONObject("headers")?.let { h ->
                    h.keys().forEach { k ->
                        var v = h.getString(k)
                        if (k.equals("Authorization", true) && v == "Bearer __native__") v = "Bearer ${BuildConfig.ORIANE_API_KEY}"
                        conn.setRequestProperty(k, v)
                    }
                }
                if (!a.isNull("body")) {
                    conn.doOutput = true
                    conn.outputStream.use { it.write(a.getString("body").toByteArray()) }
                }
                status = conn.responseCode
                body = ((if (status >= 400) conn.errorStream else conn.inputStream)?.use { it.readBytes() }) ?: ByteArray(0)
            } catch (e: Exception) {
                body = JSONObject().put("error", JSONObject().put("message", e.message ?: "Network error")).toString().toByteArray()
            }
            val b64 = Base64.encodeToString(body, Base64.NO_WRAP)
            webView.post {
                webView.evaluateJavascript("window.__ssNative&&__ssNative.resolve($id,{status:$status,body:'$b64'})", null)
            }
        }
    }

    companion object {
        private const val CHANNEL = "trend_alerts"
        private const val ORIANE = "https://connect.oriane.xyz/"
        private val io = Executors.newFixedThreadPool(4)
    }
}
