package com.orbit.workspace;

import android.app.Activity;
import android.content.Intent;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;
import android.view.Gravity;
import android.webkit.CookieManager;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.TextView;

import com.chaquo.python.Python;
import com.chaquo.python.android.AndroidPlatform;

import java.io.File;
import java.net.HttpURLConnection;
import java.net.URL;

public class MainActivity extends Activity {
    private static final String LOCAL_URL = "http://127.0.0.1:8765/";
    private FrameLayout root;
    private WebView webView;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        getWindow().setStatusBarColor(Color.rgb(9, 12, 18));
        getWindow().setNavigationBarColor(Color.rgb(9, 12, 18));
        showLoading("Starting ORBIT…");
        prepareAndStartBackend();
    }

    private void showLoading(String message) {
        root = new FrameLayout(this);
        root.setBackgroundColor(Color.rgb(9, 12, 18));

        LinearLayout panel = new LinearLayout(this);
        panel.setOrientation(LinearLayout.VERTICAL);
        panel.setGravity(Gravity.CENTER);
        panel.setPadding(32, 32, 32, 32);

        TextView brand = new TextView(this);
        brand.setText("◉  ORBIT");
        brand.setTextSize(30);
        brand.setTextColor(Color.rgb(53, 214, 176));
        brand.setGravity(Gravity.CENTER);

        ProgressBar progress = new ProgressBar(this);
        TextView status = new TextView(this);
        status.setText(message);
        status.setTextSize(14);
        status.setTextColor(Color.rgb(190, 198, 211));
        status.setGravity(Gravity.CENTER);
        status.setPadding(0, 24, 0, 0);

        panel.addView(brand);
        panel.addView(progress);
        panel.addView(status);
        root.addView(panel, new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT
        ));
        setContentView(root);
    }

    private void prepareAndStartBackend() {
        new Thread(() -> {
            try {
                copyAssetFolder("orbit/static", new File(getFilesDir(), "orbit/static"));

                if (!Python.isStarted()) {
                    Python.start(new AndroidPlatform(getApplicationContext()));
                }
                boolean started = Python.getInstance()
                        .getModule("orbit_android_server")
                        .callAttr("start_server", getFilesDir().getAbsolutePath())
                        .toBoolean();
                if (!started) {
                    throw new IllegalStateException("The ORBIT backend did not start.");
                }

                boolean ready = false;
                String lastError = "The local service is not responding.";
                for (int attempt = 0; attempt < 40; attempt++) {
                    HttpURLConnection connection = null;
                    try {
                        connection = (HttpURLConnection) new URL(LOCAL_URL + "api/health").openConnection();
                        connection.setConnectTimeout(1000);
                        connection.setReadTimeout(1000);
                        connection.setRequestMethod("GET");
                        int code = connection.getResponseCode();
                        if (code == 200) {
                            ready = true;
                            break;
                        }
                        lastError = "Health check returned HTTP " + code + ".";
                    } catch (Exception error) {
                        if (error.getMessage() != null) lastError = error.getMessage();
                        Thread.sleep(250);
                    } finally {
                        if (connection != null) connection.disconnect();
                    }
                }
                if (!ready) throw new IllegalStateException(lastError);
                runOnUiThread(this::showWebApp);
            } catch (Exception error) {
                final String message = error.getMessage() == null ? "Unknown startup error" : error.getMessage();
                runOnUiThread(() -> showFailure(message));
            }
        }, "orbit-bootstrap").start();
    }

    private void copyAssetFolder(String assetPath, File destination) throws Exception {
        // Try opening the path as a file first. AssetManager.list() alone is
        // ambiguous for empty directories and can otherwise leave a directory
        // where a file (for example app.js) must be written on a retry.
        try (java.io.InputStream input = getAssets().open(assetPath)) {
            if (destination.isDirectory()) {
                deleteRecursively(destination);
            }
            File parent = destination.getParentFile();
            if (parent != null && !parent.exists() && !parent.mkdirs()) {
                throw new IllegalStateException("Unable to create app storage.");
            }
            try (java.io.FileOutputStream output = new java.io.FileOutputStream(destination)) {
                byte[] buffer = new byte[8192];
                int count;
                while ((count = input.read(buffer)) != -1) output.write(buffer, 0, count);
            }
            return;
        } catch (java.io.FileNotFoundException notAFile) {
            // A directory cannot be opened as a stream; enumerate its children.
        }

        if (destination.exists() && !destination.isDirectory()) {
            if (!destination.delete()) {
                throw new IllegalStateException("Unable to replace asset path: " + destination);
            }
        }
        if (!destination.exists() && !destination.mkdirs()) {
            throw new IllegalStateException("Unable to create app storage: " + destination);
        }

        String[] children = getAssets().list(assetPath);
        if (children == null || children.length == 0) {
            throw new java.io.FileNotFoundException("Missing packaged asset: " + assetPath);
        }
        for (String child : children) {
            copyAssetFolder(assetPath + "/" + child, new File(destination, child));
        }
    }

    private void deleteRecursively(File target) {
        File[] children = target.listFiles();
        if (children != null) {
            for (File child : children) deleteRecursively(child);
        }
        // Best effort; the subsequent write reports a useful error if it fails.
        target.delete();
    }

    private void showWebApp() {
        webView = new WebView(this);
        webView.setBackgroundColor(Color.rgb(9, 12, 18));

        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setDatabaseEnabled(true);
        settings.setLoadsImagesAutomatically(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setJavaScriptCanOpenWindowsAutomatically(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setCacheMode(WebSettings.LOAD_DEFAULT);

        webView.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                String host = uri.getHost() == null ? "" : uri.getHost();
                if ("127.0.0.1".equals(host) || "localhost".equals(host)) return false;
                if ("https".equals(uri.getScheme()) || "http".equals(uri.getScheme())) {
                    startActivity(new Intent(Intent.ACTION_VIEW, uri));
                    return true;
                }
                return false;
            }
        });
        webView.setWebChromeClient(new WebChromeClient());

        CookieManager cookies = CookieManager.getInstance();
        cookies.setAcceptCookie(true);
        cookies.setAcceptThirdPartyCookies(webView, false);

        setContentView(webView);
        webView.loadUrl(LOCAL_URL);
    }

    private void showFailure(String message) {
        LinearLayout panel = new LinearLayout(this);
        panel.setOrientation(LinearLayout.VERTICAL);
        panel.setGravity(Gravity.CENTER);
        panel.setPadding(32, 32, 32, 32);
        panel.setBackgroundColor(Color.rgb(9, 12, 18));

        TextView title = new TextView(this);
        title.setText("ORBIT could not start");
        title.setTextSize(22);
        title.setTextColor(Color.WHITE);
        title.setGravity(Gravity.CENTER);

        TextView detail = new TextView(this);
        detail.setText(message);
        detail.setTextSize(13);
        detail.setTextColor(Color.LTGRAY);
        detail.setGravity(Gravity.CENTER);
        detail.setPadding(0, 16, 0, 24);

        Button retry = new Button(this);
        retry.setText("Retry");
        retry.setOnClickListener(view -> {
            showLoading("Starting ORBIT…");
            prepareAndStartBackend();
        });

        panel.addView(title);
        panel.addView(detail);
        panel.addView(retry);

        root.removeAllViews();
        root.addView(panel, new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT
        ));
    }

    @Override
    @SuppressWarnings("deprecation")
    public void onBackPressed() {
        if (webView != null && webView.canGoBack()) {
            webView.goBack();
        } else {
            super.onBackPressed();
        }
    }
}
