package org.mangalia.studio;

import android.os.Bundle;
import android.view.View;
import android.webkit.WebView;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    private boolean webViewConfigured = false;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        configureWebViewOnce();
    }

    @Override
    public void onStart() {
        super.onStart();
        configureWebViewOnce();
    }

    private void configureWebViewOnce() {
        if (webViewConfigured) {
            return;
        }
        if (this.bridge != null && this.bridge.getWebView() != null) {
            WebView webView = this.bridge.getWebView();
            webView.setVerticalScrollBarEnabled(false);
            webView.setHorizontalScrollBarEnabled(false);
            webView.setOverScrollMode(View.OVER_SCROLL_NEVER);
            webView.setFocusable(true);
            webView.setFocusableInTouchMode(true);
            webViewConfigured = true;
        }
    }
}
