package com.choirbookpro.app;

import android.content.Intent;
import android.database.Cursor;
import android.net.Uri;
import android.os.Bundle;
import android.provider.OpenableColumns;
import com.capacitorjs.plugins.app.AppPlugin;
import com.getcapacitor.BridgeActivity;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;

// (2026-07-13) handle Open-With .gsma/.gsm intents & universal back; prev: back only
public class MainActivity extends BridgeActivity {
    public static volatile String pendingImportFilename = null;
    public static volatile String pendingImportContent = null;

    @Override
    public void onCreate(Bundle savedInstanceState) {
        // (2026-07-13) let capacitor auto-register plugins with config; prev: manual
        registerPlugin(GoogleOneTapPlugin.class);
        super.onCreate(savedInstanceState);
        captureIncomingGsmaIntent(getIntent());
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        captureIncomingGsmaIntent(intent);
    }

    private void captureIncomingGsmaIntent(Intent intent) {
        if (intent == null || !Intent.ACTION_VIEW.equals(intent.getAction())) return;
        Uri uri = intent.getData();
        if (uri == null) return;
        String scheme = uri.getScheme();
        if (!"content".equals(scheme) && !"file".equals(scheme)) return;
        String name = resolveDisplayName(uri);
        String lower = name != null ? name.toLowerCase() : "";
        if (!lower.endsWith(".gsma") && !lower.endsWith(".gsm") && !lower.endsWith(".txt")) {
            // Still inspect content if mime was octet-stream without clear extension
            if (!lower.isEmpty() && lower.contains(".")) return;
        }
        try (InputStream is = getContentResolver().openInputStream(uri)) {
            if (is == null) return;
            ByteArrayOutputStream bos = new ByteArrayOutputStream();
            byte[] buf = new byte[8192];
            int n;
            while ((n = is.read(buf)) > 0) {
                bos.write(buf, 0, n);
            }
            String text = new String(bos.toByteArray(), StandardCharsets.UTF_8);
            if (text.trim().isEmpty()) return;
            pendingImportFilename = (name != null && !name.isEmpty()) ? name : "imported.gsma";
            pendingImportContent = text;
            if (bridge != null && bridge.getWebView() != null) {
                runOnUiThread(() -> bridge.getWebView().evaluateJavascript(
                    "(function(){ if(window.handleIncomingGsmaImport) window.handleIncomingGsmaImport(); })();",
                    null
                ));
            }
        } catch (Exception ignored) {}
    }

    private String resolveDisplayName(Uri uri) {
        try (Cursor c = getContentResolver().query(uri, new String[]{OpenableColumns.DISPLAY_NAME}, null, null, null)) {
            if (c != null && c.moveToFirst()) {
                int idx = c.getColumnIndex(OpenableColumns.DISPLAY_NAME);
                if (idx >= 0) return c.getString(idx);
            }
        } catch (Exception ignored) {}
        String seg = uri.getLastPathSegment();
        return seg != null ? seg : "imported.gsma";
    }

    @Override
    public void onBackPressed() {
        if (bridge != null && bridge.getWebView() != null) {
            bridge.getWebView().evaluateJavascript(
                "(function(){ return !!(window.handleUniversalBack && window.handleUniversalBack()); })();",
                value -> {
                    if (!"true".equals(value)) {
                        runOnUiThread(() -> MainActivity.super.onBackPressed());
                    }
                }
            );
            return;
        }
        super.onBackPressed();
    }
}
