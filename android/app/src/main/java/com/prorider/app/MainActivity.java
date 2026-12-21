package com.prorider.app;

import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.content.Intent;
import android.graphics.Color;
import android.media.AudioAttributes;
import android.media.RingtoneManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.view.View;
import android.view.Window;
import android.webkit.WebView;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.BridgeActivity;
import java.util.ArrayList;
import java.util.List;

public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(ProRiderPermissionsPlugin.class);
        super.onCreate(savedInstanceState);
        applySystemBarProtection();
        createNotificationChannels();
        handleAdditionalSettingsIntent(getIntent());
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        handleAdditionalSettingsIntent(intent);
    }

    /**
     * Triggered when user taps "Additional settings in the app" in Android App Info.
     * Immediately opens the in-app Permissions & Settings hub (Location, Mic, Camera, Notifications, Battery).
     */
    private void handleAdditionalSettingsIntent(Intent intent) {
        if (intent == null) {
            return;
        }
        String action = intent.getAction();
        boolean isPrefsIntent =
            Intent.ACTION_APPLICATION_PREFERENCES.equals(action) ||
            "android.intent.action.APPLICATION_PREFERENCES".equals(action);
        if (!isPrefsIntent) {
            return;
        }
        final String js =
            "try{window.__PR_OPEN_PERMISSIONS__=true;window.dispatchEvent(new CustomEvent('open-prorider-permissions'));}catch(e){}";
        Handler mainHandler = new Handler(Looper.getMainLooper());
        // Fire immediately (warm app) and after page mount (cold start) so the modal always opens reliably
        int[] delaysMs = new int[] { 250, 900, 1800 };
        for (int delay : delaysMs) {
            mainHandler.postDelayed(() -> {
                if (getBridge() != null) {
                    WebView wv = getBridge().getWebView();
                    if (wv != null) {
                        wv.evaluateJavascript(js, null);
                    }
                }
            }, delay);
        }
    }

    private void applySystemBarProtection() {
        Window window = getWindow();
        if (window == null) {
            return;
        }

        // Keep app strictly between the top status bar (battery/clock/camera cutout)
        // and the bottom Android navigation bar — never edge-to-edge fullscreen.
        WindowCompat.setDecorFitsSystemWindows(window, true);

        int systemBarColor = Color.parseColor("#F7F5EE");
        window.setStatusBarColor(systemBarColor);
        window.setNavigationBarColor(systemBarColor);

        View decorView = window.getDecorView();
        decorView.setBackgroundColor(systemBarColor);

        WindowInsetsControllerCompat controller = WindowCompat.getInsetsController(window, decorView);
        if (controller != null) {
            controller.show(WindowInsetsCompat.Type.systemBars());
            controller.setAppearanceLightStatusBars(true);
            controller.setAppearanceLightNavigationBars(true);
        }

        // Android 15/16 (API 35/36) enforces edge-to-edge by default; explicitly pad
        // the root content view by systemBars + displayCutout insets so the WebView
        // stays cleanly below the top bar and above the bottom navigation bar.
        View contentView = findViewById(android.R.id.content);
        if (contentView != null) {
            contentView.setBackgroundColor(systemBarColor);
            ViewCompat.setOnApplyWindowInsetsListener(contentView, (v, insets) -> {
                Insets bars = insets.getInsets(
                    WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout()
                );
                v.setPadding(bars.left, bars.top, bars.right, bars.bottom);
                return insets;
            });
            ViewCompat.requestApplyInsets(contentView);
        }
    }

    private void createNotificationChannels() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) {
            return;
        }

        NotificationManager manager = getSystemService(NotificationManager.class);
        if (manager == null) {
            return;
        }

        Uri defaultSound = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION);
        AudioAttributes audioAttrs = new AudioAttributes.Builder()
            .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
            .setUsage(AudioAttributes.USAGE_NOTIFICATION)
            .build();

        List<NotificationChannel> channels = new ArrayList<>();

        NotificationChannel rideRequests = new NotificationChannel(
            "ride_requests",
            "Ride request notifications",
            NotificationManager.IMPORTANCE_HIGH
        );
        rideRequests.setDescription("All notifications regarding your ride status, driver arrival, and trip updates.");
        rideRequests.enableVibration(true);
        rideRequests.enableLights(true);
        rideRequests.setLightColor(0xFFD4A017);
        rideRequests.setSound(defaultSound, audioAttrs);
        channels.add(rideRequests);

        NotificationChannel newRideRequests = new NotificationChannel(
            "new_ride_requests",
            "New ride request notifications",
            NotificationManager.IMPORTANCE_HIGH
        );
        newRideRequests.setDescription("Priority alerts for new ride requests and passenger fare offers.");
        newRideRequests.enableVibration(true);
        newRideRequests.enableLights(true);
        newRideRequests.setLightColor(0xFFD4A017);
        newRideRequests.setSound(defaultSound, audioAttrs);
        channels.add(newRideRequests);

        NotificationChannel chatMessages = new NotificationChannel(
            "chat_messages",
            "Chat notifications",
            NotificationManager.IMPORTANCE_HIGH
        );
        chatMessages.setDescription("Notifications for messages between passenger and partner.");
        chatMessages.enableVibration(true);
        chatMessages.enableLights(true);
        chatMessages.setLightColor(0xFFD4A017);
        chatMessages.setSound(defaultSound, audioAttrs);
        channels.add(chatMessages);

        NotificationChannel incomingCalls = new NotificationChannel(
            "incoming_calls",
            "Incoming call notifications",
            NotificationManager.IMPORTANCE_HIGH
        );
        incomingCalls.setDescription("Alerts for incoming calls and emergency SOS support.");
        incomingCalls.enableVibration(true);
        incomingCalls.enableLights(true);
        incomingCalls.setLightColor(0xFFD4A017);
        incomingCalls.setSound(defaultSound, audioAttrs);
        channels.add(incomingCalls);

        NotificationChannel locationSharing = new NotificationChannel(
            "location_sharing",
            "Location sharing",
            NotificationManager.IMPORTANCE_LOW
        );
        locationSharing.setDescription("Notifications shown when your live trip location is being shared.");
        channels.add(locationSharing);

        NotificationChannel navigation = new NotificationChannel(
            "navigation",
            "Navigation",
            NotificationManager.IMPORTANCE_LOW
        );
        navigation.setDescription("Active trip navigation and route guidance notification.");
        channels.add(navigation);

        NotificationChannel generalUpdates = new NotificationChannel(
            "general_updates",
            "General notifications",
            NotificationManager.IMPORTANCE_DEFAULT
        );
        generalUpdates.setDescription("General application updates, account alerts, and promotions.");
        generalUpdates.setSound(defaultSound, audioAttrs);
        channels.add(generalUpdates);

        manager.createNotificationChannels(channels);
    }
}
