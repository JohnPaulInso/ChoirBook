package com.choirbookpro.app;

import android.content.Intent;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.provider.OpenableColumns;
import android.view.InputDevice;
import android.view.KeyEvent;
import android.view.MotionEvent;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.capacitorjs.plugins.app.AppPlugin;
import com.getcapacitor.BridgeActivity;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;

// (2026-07-13) handle Open-With .gsma/.gsm intents & universal back; prev: back only
public class MainActivity extends BridgeActivity {
    public static volatile String pendingImportFilename = null;
    public static volatile String pendingImportContent = null;
    // (2026-07-13) full Attack Shark mouse PPT combos on Android (tap/hold/scroll/chord); prev: basic 3/4
    public static volatile boolean pptModeActive = false;
    private long lastMouseSideBtnMs = 0L;
    private boolean fwdBtnHeld = false;
    private boolean fwdBtnUsed = false;
    private boolean backBtnHeld = false;
    private boolean backBtnUsed = false;
    private boolean midBtnHeld = false;
    private boolean midBtnHoldFired = false;
    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private final Runnable midHoldRunnable = () -> {
        if (midBtnHeld && pptModeActive) {
            midBtnHoldFired = true;
            emitPptMouseSide("blank");
        }
    };

    private void emitPptMouseSide(String dir) {
        boolean noThrottle = "zoom_in".equals(dir) || "zoom_out".equals(dir) || "sec_next".equals(dir) || "sec_prev".equals(dir);
        long now = SystemClock.uptimeMillis();
        if (!noThrottle && now - lastMouseSideBtnMs < 150L) return;
        if (!noThrottle) lastMouseSideBtnMs = now;
        if (bridge != null && bridge.getWebView() != null) {
            final String safeDir = dir;
            runOnUiThread(() -> bridge.getWebView().evaluateJavascript(
                "(function(){ if(window.__cbpPptSideBtn) window.__cbpPptSideBtn('" + safeDir + "'); })();",
                null
            ));
        }
    }

    @Override
    public boolean dispatchKeyEvent(KeyEvent event) {
        if (pptModeActive && event != null) {
            int kc = event.getKeyCode();
            boolean fromMouse = (event.getSource() & InputDevice.SOURCE_MOUSE) == InputDevice.SOURCE_MOUSE
                || (event.getSource() & InputDevice.SOURCE_MOUSE_RELATIVE) == InputDevice.SOURCE_MOUSE_RELATIVE;
            if (kc == KeyEvent.KEYCODE_FORWARD) {
                if (event.getAction() == KeyEvent.ACTION_DOWN && event.getRepeatCount() == 0) {
                    fwdBtnHeld = true;
                    fwdBtnUsed = false;
                } else if (event.getAction() == KeyEvent.ACTION_UP) {
                    boolean used = fwdBtnUsed;
                    fwdBtnHeld = false;
                    fwdBtnUsed = false;
                    if (!used) emitPptMouseSide("next");
                }
                return true;
            }
            if (kc == KeyEvent.KEYCODE_BACK && fromMouse) {
                if (event.getAction() == KeyEvent.ACTION_DOWN && event.getRepeatCount() == 0) {
                    backBtnHeld = true;
                    backBtnUsed = false;
                } else if (event.getAction() == KeyEvent.ACTION_UP) {
                    boolean used = backBtnUsed;
                    backBtnHeld = false;
                    backBtnUsed = false;
                    if (!used) emitPptMouseSide("prev");
                }
                return true;
            }
        }
        return super.dispatchKeyEvent(event);
    }

    private boolean handleMouseButtons(MotionEvent event) {
        if (!pptModeActive || event == null || Build.VERSION.SDK_INT < Build.VERSION_CODES.M) return false;
        int action = event.getActionMasked();
        // (2026-07-13) swallow mouse touch events during thumb-button combos; prev: leaked click to stage
        boolean fromMouse = event.isFromSource(InputDevice.SOURCE_MOUSE)
            || event.isFromSource(InputDevice.SOURCE_MOUSE_RELATIVE);
        if (fromMouse && (fwdBtnHeld || backBtnHeld)
            && (action == MotionEvent.ACTION_DOWN || action == MotionEvent.ACTION_MOVE || action == MotionEvent.ACTION_UP)) {
            return true;
        }
        if (action == MotionEvent.ACTION_SCROLL) {
            float vScroll = event.getAxisValue(MotionEvent.AXIS_VSCROLL);
            if (Math.abs(vScroll) > 0.01f) {
                // (2026-07-13) swap thumb+scroll: Front=sections, Rear=zoom; prev: Front=zoom, Rear=sections
                if (fwdBtnHeld) {
                    fwdBtnUsed = true;
                    emitPptMouseSide(vScroll < 0 ? "sec_next" : "sec_prev");
                    return true;
                }
                if (backBtnHeld) {
                    backBtnUsed = true;
                    emitPptMouseSide(vScroll > 0 ? "zoom_in" : "zoom_out");
                    return true;
                }
            }
            return false;
        }
        if (action == MotionEvent.ACTION_BUTTON_PRESS || action == MotionEvent.ACTION_BUTTON_RELEASE) {
            int btn = event.getActionButton();
            if (btn == MotionEvent.BUTTON_PRIMARY && (fwdBtnHeld || backBtnHeld)) {
                if (action == MotionEvent.ACTION_BUTTON_PRESS) {
                    if (fwdBtnHeld) { fwdBtnUsed = true; emitPptMouseSide("slide_first"); }
                    else if (backBtnHeld) { backBtnUsed = true; emitPptMouseSide("theme"); }
                }
                return true;
            }
            // (2026-07-13) Front+Right=last slide, Rear+Right=cycle 1L-4L, plain Right=corner prev; prev: leaked Back
            if (btn == MotionEvent.BUTTON_SECONDARY) {
                if (action == MotionEvent.ACTION_BUTTON_PRESS) {
                    if (fwdBtnHeld) { fwdBtnUsed = true; emitPptMouseSide("slide_last"); }
                    else if (backBtnHeld) { backBtnUsed = true; emitPptMouseSide("lines"); }
                    else if (bridge != null && bridge.getWebView() != null) {
                        int w = Math.max(1, bridge.getWebView().getWidth());
                        int h = Math.max(1, bridge.getWebView().getHeight());
                        final float xr = event.getX() / (float) w;
                        final float yr = event.getY() / (float) h;
                        runOnUiThread(() -> bridge.getWebView().evaluateJavascript(
                            "(function(){ if(window.__cbpPptRightClick) window.__cbpPptRightClick(" + xr + "," + yr + "); })();",
                            null
                        ));
                    }
                }
                return true;
            }
            if (btn == MotionEvent.BUTTON_BACK) {
                if (action == MotionEvent.ACTION_BUTTON_PRESS) {
                    backBtnHeld = true;
                    backBtnUsed = false;
                } else {
                    boolean used = backBtnUsed;
                    backBtnHeld = false;
                    backBtnUsed = false;
                    if (!used) emitPptMouseSide("prev");
                }
                return true;
            }
            if (btn == MotionEvent.BUTTON_FORWARD) {
                if (action == MotionEvent.ACTION_BUTTON_PRESS) {
                    fwdBtnHeld = true;
                    fwdBtnUsed = false;
                } else {
                    boolean used = fwdBtnUsed;
                    fwdBtnHeld = false;
                    fwdBtnUsed = false;
                    if (!used) emitPptMouseSide("next");
                }
                return true;
            }
            if (btn == MotionEvent.BUTTON_TERTIARY) {
                // (2026-07-13) Rear thumb + Middle click toggles PPT church logos ON/OFF; prev: wheel only
                if (backBtnHeld) {
                    if (action == MotionEvent.ACTION_BUTTON_PRESS) {
                        backBtnUsed = true;
                        emitPptMouseSide("branding");
                    }
                    return true;
                }
                if (action == MotionEvent.ACTION_BUTTON_PRESS) {
                    midBtnHeld = true;
                    midBtnHoldFired = false;
                    mainHandler.removeCallbacks(midHoldRunnable);
                    mainHandler.postDelayed(midHoldRunnable, 550L);
                } else {
                    mainHandler.removeCallbacks(midHoldRunnable);
                    boolean fired = midBtnHoldFired;
                    midBtnHeld = false;
                    midBtnHoldFired = false;
                    if (!fired) emitPptMouseSide("auto_toggle");
                }
                return true;
            }
        }
        return false;
    }

    @Override
    public boolean dispatchGenericMotionEvent(MotionEvent event) {
        if (handleMouseButtons(event)) return true;
        return super.dispatchGenericMotionEvent(event);
    }

    @Override
    public boolean dispatchTouchEvent(MotionEvent event) {
        if (handleMouseButtons(event)) return true;
        return super.dispatchTouchEvent(event);
    }

    @Override
    public void onCreate(Bundle savedInstanceState) {
        // (2026-07-13) let capacitor auto-register plugins with config; prev: manual
        registerPlugin(GoogleOneTapPlugin.class);
        super.onCreate(savedInstanceState);
        // (2026-07-13) force white status bar icons on dark app theme; prev: dark icons on some phones
        try {
            WindowInsetsControllerCompat wic = WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView());
            if (wic != null) {
                wic.setAppearanceLightStatusBars(false);
                wic.setAppearanceLightNavigationBars(false);
            }
        } catch (Exception ignored) {}
        // (2026-07-13) clear stale WebView cache whenever APK is updated; prev: served old cached bundle
        try {
            long apkTs = getPackageManager().getPackageInfo(getPackageName(), 0).lastUpdateTime;
            android.content.SharedPreferences prefs = getSharedPreferences("cbp_apk_meta", MODE_PRIVATE);
            if (prefs.getLong("last_apk_ts", 0L) != apkTs) {
                prefs.edit().putLong("last_apk_ts", apkTs).apply();
                if (bridge != null && bridge.getWebView() != null) {
                    bridge.getWebView().clearCache(true);
                }
            }
        } catch (Exception ignored) {}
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
