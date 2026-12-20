package com.orbit.workspace

import android.app.Activity
import android.content.Intent
import android.graphics.Color
import android.net.Uri
import android.os.Bundle
import android.view.Gravity
import android.view.View
import android.webkit.CookieManager
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Button
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.ProgressBar
import android.widget.TextView
import com.chaquo.python.Python
import com.chaquo.python.android.AndroidPlatform
import java.io.File
import java.net.HttpURLConnection
import java.net.URL

class MainActivity : Activity() {
    private lateinit var root: FrameLayout
    private lateinit var webView: WebView
    private lateinit var loadingText: TextView
    private val localUrl = "http://127.0.0.1:8765/"

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        window.statusBarColor = Color.rgb(9, 12, 18)
        window.navigationBarColor = Color.rgb(9, 12, 18)
        showLoading("Starting ORBIT…")
        prepareAndStartBackend()
    }

    private fun showLoading(message: String) {
        root = FrameLayout(this).apply {
            setBackgroundColor(Color.rgb(9, 12, 18))
        }
        val panel = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER
            setPadding(32, 32, 32, 32)
        }
        val brand = TextView(this).apply {
            text = "◉  ORBIT"
            textSize = 30f
            setTextColor(Color.rgb(53, 214, 176))
            gravity = Gravity.CENTER
        }
        val progress = ProgressBar(this)
        loadingText = TextView(this).apply {
            text = message
            textSize = 14f
            setTextColor(Color.rgb(190, 198, 211))
            gravity = Gravity.CENTER
            setPadding(0, 24, 0, 0)
        }
        panel.addView(brand)
        panel.addView(progress)
        panel.addView(loadingText)
        root.addView(
            panel,
            FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT
            )
        )
        setContentView(root)
    }

    private fun prepareAndStartBackend() {
        Thread {
            try {
                copyAssetFolder("orbit/static", File(filesDir, "orbit/static"))

                if (!Python.isStarted()) {
                    Python.start(AndroidPlatform(applicationContext))
                }
                val python = Python.getInstance()
                val started = python.getModule("orbit_android_server")
                    .callAttr("start_server", filesDir.absolutePath)
                    .toBoolean()
                check(started) { "The ORBIT backend did not start." }

                var ready = false
                var lastError = "The local service is not responding."
                repeat(40) {
                    try {
                        val connection = URL("${localUrl}api/health")
                            .openConnection() as HttpURLConnection
                        connection.connectTimeout = 1000
                        connection.readTimeout = 1000
                        connection.requestMethod = "GET"
                        val code = connection.responseCode
                        if (code == 200) {
                            ready = true
                            connection.disconnect()
                            return@repeat
                        }
                        lastError = "Health check returned HTTP $code."
                        connection.disconnect()
                    } catch (error: Exception) {
                        lastError = error.message ?: lastError
                        Thread.sleep(250)
                    }
                }
                if (!ready) throw IllegalStateException(lastError)

                runOnUiThread { showWebApp() }
            } catch (error: Exception) {
                runOnUiThread {
                    showFailure(error.message ?: "Unknown startup error")
                }
            }
        }.start()
    }

    private fun copyAssetFolder(assetPath: String, destination: File) {
        destination.mkdirs()
        val children = assets.list(assetPath) ?: emptyArray()
        if (children.isEmpty()) {
            assets.open(assetPath).use { input ->
                destination.outputStream().use { output -> input.copyTo(output) }
            }
            return
        }
        for (child in children) {
            copyAssetFolder("$assetPath/$child", File(destination, child))
        }
    }

    private fun showWebApp() {
        webView = WebView(this).apply {
            setBackgroundColor(Color.rgb(9, 12, 18))
            settings.javaScriptEnabled = true
            settings.domStorageEnabled = true
            settings.databaseEnabled = true
            settings.loadsImagesAutomatically = true
            settings.allowFileAccess = false
            settings.allowContentAccess = false
            settings.javaScriptCanOpenWindowsAutomatically = false
            settings.mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
            settings.cacheMode = WebSettings.LOAD_DEFAULT

            webViewClient = object : WebViewClient() {
                override fun shouldOverrideUrlLoading(
                    view: WebView?,
                    request: WebResourceRequest?
                ): Boolean {
                    val uri = request?.url ?: return false
                    val host = uri.host.orEmpty()
                    if (host == "127.0.0.1" || host == "localhost") return false
                    if (uri.scheme == "https" || uri.scheme == "http") {
                        startActivity(Intent(Intent.ACTION_VIEW, uri))
                        return true
                    }
                    return false
                }
            }
            webChromeClient = WebChromeClient()
        }

        CookieManager.getInstance().setAcceptCookie(true)
        CookieManager.getInstance().setAcceptThirdPartyCookies(webView, false)
        setContentView(webView)
        webView.loadUrl(localUrl)
    }

    private fun showFailure(message: String) {
        val panel = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER
            setPadding(32, 32, 32, 32)
            setBackgroundColor(Color.rgb(9, 12, 18))
        }
        val title = TextView(this).apply {
            text = "ORBIT could not start"
            textSize = 22f
            setTextColor(Color.WHITE)
            gravity = Gravity.CENTER
        }
        val detail = TextView(this).apply {
            text = message
            textSize = 13f
            setTextColor(Color.LTGRAY)
            gravity = Gravity.CENTER
            setPadding(0, 16, 0, 24)
        }
        val retry = Button(this).apply {
            text = "Retry"
            setOnClickListener { showLoading("Starting ORBIT…"); prepareAndStartBackend() }
        }
        panel.addView(title)
        panel.addView(detail)
        panel.addView(retry)
        root.removeAllViews()
        root.addView(
            panel,
            FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT
            )
        )
    }

    @Suppress("DEPRECATION")
    override fun onBackPressed() {
        if (::webView.isInitialized && webView.canGoBack()) {
            webView.goBack()
        } else {
            super.onBackPressed()
        }
    }
}
