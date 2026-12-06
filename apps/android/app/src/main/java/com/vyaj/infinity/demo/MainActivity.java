package com.vyaj.infinity.demo;

import android.app.Activity;
import android.os.Bundle;
import android.net.Uri;
import android.view.View;
import android.view.WindowManager;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.webkit.WebChromeClient;
import android.widget.FrameLayout;
import android.widget.Toast;

import androidx.webkit.WebViewAssetLoader;

import java.io.ByteArrayInputStream;
import java.nio.charset.StandardCharsets;
import java.util.Collections;

/**
 * Offline synthetic test container, not a production biometric/credential bridge.
 * Local trusted app assets only. Backgrounding destroys the view (not IndexedDB);
 * resume always loads the encrypted login screen with no restored memory session.
 */
public final class MainActivity extends Activity {
    private static final String HOST = "appassets.androidplatform.net";
    private static final String ENTRY = "https://" + HOST + "/assets/index.html?secure=1";
    private FrameLayout root;
    private WebView web;
    private WebViewAssetLoader loader;

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
        root = new FrameLayout(this);
        setContentView(root);
        loader = new WebViewAssetLoader.Builder()
            .addPathHandler("/assets/", new WebViewAssetLoader.AssetsPathHandler(this))
            .build();
    }

    private static boolean localAsset(Uri u) {
        if (u == null || !"https".equals(u.getScheme()) || !HOST.equals(u.getHost())
            || u.getPort() != -1 || u.getUserInfo() != null) return false;
        String path = u.getEncodedPath();
        return path != null && path.matches("/assets/[A-Za-z0-9_/-]+\\.(html|js|mjs|css|png|webmanifest)")
            && !path.contains("//") && (u.getQuery() == null || "secure=1".equals(u.getQuery()));
    }
    private static boolean allowedNavigation(Uri u) {
        return localAsset(u) && ("index.html".equals(u.getLastPathSegment()) && "secure=1".equals(u.getQuery())
            || "migration-review.html".equals(u.getLastPathSegment()) && u.getQuery() == null);
    }
    private static WebResourceResponse denied() {
        return new WebResourceResponse("text/plain","UTF-8",403,"Forbidden",
            Collections.singletonMap("Cache-Control","no-store"),
            new ByteArrayInputStream("Blocked".getBytes(StandardCharsets.UTF_8)));
    }

    @Override protected void onResume() {
        super.onResume();
        if (web != null) return;
        WebView view = new WebView(this);
        web = view;
        WebSettings settings = view.getSettings();
        settings.setJavaScriptEnabled(true); // Required by bundled financial application.
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setAllowFileAccessFromFileURLs(false);
        settings.setAllowUniversalAccessFromFileURLs(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setJavaScriptCanOpenWindowsAutomatically(false);
        settings.setSupportMultipleWindows(false);
        WebView.setWebContentsDebuggingEnabled(false);
        view.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest req) {
                return !req.isForMainFrame() || !"GET".equals(req.getMethod()) || !allowedNavigation(req.getUrl());
            }
            @Override public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest req) {
                if (!"GET".equals(req.getMethod()) || !localAsset(req.getUrl())) return denied();
                WebResourceResponse response = loader.shouldInterceptRequest(req.getUrl());
                return response == null ? denied() : response;
            }
        });
        // Javascript confirm/prompt required by synthetic financial UI and critical PIN.
        view.setWebChromeClient(new WebChromeClient());
        // Do not silently claim that WebView supports Blob downloads or a safe native file bridge.
        view.setDownloadListener((url,agent,disposition,mime,length) ->
            Toast.makeText(this,"Use the browser demo for verified file export; native file bridge is not enabled.",Toast.LENGTH_LONG).show());
        root.addView(view,new FrameLayout.LayoutParams(-1,-1));
        view.loadUrl(ENTRY);
    }

    private void concealAndDestroy() {
        WebView old = web;
        web = null;
        if (old == null) return;
        old.setVisibility(View.INVISIBLE);
        root.removeView(old);
        old.stopLoading();
        old.destroy();
    }
    @Override protected void onPause() {
        // Fail closed even if JavaScript is busy/hung. Never clear IndexedDB or app data.
        concealAndDestroy();
        super.onPause();
    }
    @Override protected void onDestroy() { concealAndDestroy(); super.onDestroy(); }
    @Override public void onBackPressed() {
        if (web != null && web.canGoBack()) web.goBack();
        else super.onBackPressed();
    }
}
