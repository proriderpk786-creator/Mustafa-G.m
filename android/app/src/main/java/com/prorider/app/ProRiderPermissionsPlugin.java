package com.prorider.app;

import android.Manifest;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.PowerManager;
import android.provider.Settings;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.content.ContextCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

@CapacitorPlugin(
    name = "ProRiderPermissions",
    permissions = {
        @Permission(
            alias = "location",
            strings = { Manifest.permission.ACCESS_COARSE_LOCATION, Manifest.permission.ACCESS_FINE_LOCATION }
        ),
        @Permission(
            alias = "background_location",
            strings = { Manifest.permission.ACCESS_BACKGROUND_LOCATION }
        ),
        @Permission(
            alias = "notifications",
            strings = { Manifest.permission.POST_NOTIFICATIONS }
        ),
        @Permission(
            alias = "camera",
            strings = { Manifest.permission.CAMERA }
        ),
        @Permission(
            alias = "microphone",
            strings = { Manifest.permission.RECORD_AUDIO }
        ),
        @Permission(
            alias = "phone_call",
            strings = { Manifest.permission.CALL_PHONE }
        ),
        @Permission(
            alias = "contacts",
            strings = { Manifest.permission.READ_CONTACTS }
        ),
        @Permission(
            alias = "physical_activity",
            strings = { Manifest.permission.ACTIVITY_RECOGNITION }
        ),
        @Permission(
            alias = "gallery_modern",
            strings = { Manifest.permission.READ_MEDIA_IMAGES }
        ),
        @Permission(
            alias = "gallery_legacy",
            strings = { Manifest.permission.READ_EXTERNAL_STORAGE }
        ),
        @Permission(
            alias = "nearby_devices",
            strings = { Manifest.permission.BLUETOOTH_CONNECT }
        )
    }
)
public class ProRiderPermissionsPlugin extends Plugin {

    private String checkSingleState(String permission) {
        Context ctx = getContext();
        if (ctx == null) return "prompt";
        return ContextCompat.checkSelfPermission(ctx, permission) == PackageManager.PERMISSION_GRANTED
            ? "granted"
            : "prompt";
    }

    private String getLocationState() {
        String fine = checkSingleState(Manifest.permission.ACCESS_FINE_LOCATION);
        String coarse = checkSingleState(Manifest.permission.ACCESS_COARSE_LOCATION);
        return ("granted".equals(fine) || "granted".equals(coarse)) ? "granted" : "prompt";
    }

    private String getBackgroundLocationState() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) {
            return getLocationState();
        }
        return checkSingleState(Manifest.permission.ACCESS_BACKGROUND_LOCATION);
    }

    private String getNotificationsState() {
        Context ctx = getContext();
        if (ctx == null) return "prompt";
        boolean enabledInSystem = NotificationManagerCompat.from(ctx).areNotificationsEnabled();
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            boolean granted = ContextCompat.checkSelfPermission(ctx, Manifest.permission.POST_NOTIFICATIONS)
                == PackageManager.PERMISSION_GRANTED;
            return (granted && enabledInSystem) ? "granted" : "prompt";
        }
        return enabledInSystem ? "granted" : "denied";
    }

    private String getGalleryState() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            return checkSingleState(Manifest.permission.READ_MEDIA_IMAGES);
        }
        return checkSingleState(Manifest.permission.READ_EXTERNAL_STORAGE);
    }

    private String getNearbyDevicesState() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            return checkSingleState(Manifest.permission.BLUETOOTH_CONNECT);
        }
        return "granted";
    }

    private String getPhysicalActivityState() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            return checkSingleState(Manifest.permission.ACTIVITY_RECOGNITION);
        }
        return "granted";
    }

    private String getOverlayState() {
        Context ctx = getContext();
        if (ctx == null) return "prompt";
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            return Settings.canDrawOverlays(ctx) ? "granted" : "prompt";
        }
        return "granted";
    }

    private String getModifySystemState() {
        Context ctx = getContext();
        if (ctx == null) return "prompt";
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            return Settings.System.canWrite(ctx) ? "granted" : "prompt";
        }
        return "granted";
    }

    private String getBatteryUnrestrictedState() {
        Context ctx = getContext();
        if (ctx == null) return "prompt";
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            PowerManager pm = (PowerManager) ctx.getSystemService(Context.POWER_SERVICE);
            if (pm != null) {
                return pm.isIgnoringBatteryOptimizations(ctx.getPackageName()) ? "granted" : "prompt";
            }
        }
        return "granted";
    }

    private JSObject buildStatusSnapshot() {
        JSObject ret = new JSObject();
        ret.put("location", getLocationState());
        ret.put("background_location", getBackgroundLocationState());
        ret.put("notifications", getNotificationsState());
        ret.put("camera", checkSingleState(Manifest.permission.CAMERA));
        ret.put("microphone", checkSingleState(Manifest.permission.RECORD_AUDIO));
        ret.put("phone_call", checkSingleState(Manifest.permission.CALL_PHONE));
        ret.put("contacts", checkSingleState(Manifest.permission.READ_CONTACTS));
        ret.put("physical_activity", getPhysicalActivityState());
        ret.put("gallery", getGalleryState());
        ret.put("nearby_devices", getNearbyDevicesState());
        ret.put("display_overlay", getOverlayState());
        ret.put("modify_system", getModifySystemState());
        ret.put("battery_unrestricted", getBatteryUnrestrictedState());
        return ret;
    }

    @PluginMethod
    public void getPermissionStatuses(PluginCall call) {
        call.resolve(buildStatusSnapshot());
    }

    @PluginMethod
    public void requestPermissionKey(PluginCall call) {
        String key = call.getString("key", "");
        if (key == null || key.isEmpty()) {
            call.reject("Missing permission key");
            return;
        }

        if ("notifications".equals(key)) {
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) {
                JSObject ret = new JSObject();
                ret.put("state", getNotificationsState());
                call.resolve(ret);
                return;
            }
            requestPermissionForAlias("notifications", call, "permissionResultCallback");
            return;
        }

        if ("background_location".equals(key)) {
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) {
                if ("granted".equals(getLocationState())) {
                    JSObject ret = new JSObject();
                    ret.put("state", "granted");
                    call.resolve(ret);
                } else {
                    requestPermissionForAlias("location", call, "permissionResultCallback");
                }
                return;
            }
            if (!"granted".equals(getLocationState())) {
                // Android 11+ requires foreground location before background location
                requestPermissionForAlias("location", call, "permissionResultCallback");
                return;
            }
            requestPermissionForAlias("background_location", call, "permissionResultCallback");
            return;
        }

        if ("gallery".equals(key)) {
            String alias = Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU
                ? "gallery_modern"
                : "gallery_legacy";
            requestPermissionForAlias(alias, call, "permissionResultCallback");
            return;
        }

        if ("nearby_devices".equals(key)) {
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) {
                JSObject ret = new JSObject();
                ret.put("state", "granted");
                call.resolve(ret);
                return;
            }
            requestPermissionForAlias("nearby_devices", call, "permissionResultCallback");
            return;
        }

        if ("physical_activity".equals(key)) {
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) {
                JSObject ret = new JSObject();
                ret.put("state", "granted");
                call.resolve(ret);
                return;
            }
            requestPermissionForAlias("physical_activity", call, "permissionResultCallback");
            return;
        }

        if ("display_overlay".equals(key)) {
            openDisplayOverlaySettings(call);
            return;
        }

        if ("modify_system".equals(key)) {
            openModifySystemSettings(call);
            return;
        }

        if ("battery_unrestricted".equals(key)) {
            openBatteryOptimizationSettings(call);
            return;
        }

        if (
            "location".equals(key) ||
            "camera".equals(key) ||
            "microphone".equals(key) ||
            "phone_call".equals(key) ||
            "contacts".equals(key)
        ) {
            requestPermissionForAlias(key, call, "permissionResultCallback");
            return;
        }

        JSObject ret = new JSObject();
        ret.put("state", "granted");
        call.resolve(ret);
    }

    @PermissionCallback
    private void permissionResultCallback(PluginCall call) {
        String key = call.getString("key", "");
        String resolvedState = "prompt";

        if ("location".equals(key)) {
            resolvedState = getLocationState();
        } else if ("background_location".equals(key)) {
            resolvedState = getBackgroundLocationState();
        } else if ("notifications".equals(key)) {
            resolvedState = getNotificationsState();
        } else if ("camera".equals(key)) {
            PermissionState st = getPermissionState("camera");
            resolvedState = st == PermissionState.GRANTED ? "granted" : (st == PermissionState.DENIED ? "denied" : "prompt");
        } else if ("microphone".equals(key)) {
            PermissionState st = getPermissionState("microphone");
            resolvedState = st == PermissionState.GRANTED ? "granted" : (st == PermissionState.DENIED ? "denied" : "prompt");
        } else if ("phone_call".equals(key)) {
            PermissionState st = getPermissionState("phone_call");
            resolvedState = st == PermissionState.GRANTED ? "granted" : (st == PermissionState.DENIED ? "denied" : "prompt");
        } else if ("contacts".equals(key)) {
            PermissionState st = getPermissionState("contacts");
            resolvedState = st == PermissionState.GRANTED ? "granted" : (st == PermissionState.DENIED ? "denied" : "prompt");
        } else if ("physical_activity".equals(key)) {
            resolvedState = getPhysicalActivityState();
        } else if ("gallery".equals(key)) {
            resolvedState = getGalleryState();
        } else if ("nearby_devices".equals(key)) {
            resolvedState = getNearbyDevicesState();
        }

        JSObject ret = new JSObject();
        ret.put("state", resolvedState);
        ret.put("statuses", buildStatusSnapshot());
        call.resolve(ret);
    }

    @PluginMethod
    public void openAppSettings(PluginCall call) {
        if (getActivity() == null) {
            call.reject("Activity unavailable");
            return;
        }
        Intent intent = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS);
        Uri uri = Uri.fromParts("package", getContext().getPackageName(), null);
        intent.setData(uri);
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        getActivity().startActivity(intent);
        call.resolve();
    }

    @PluginMethod
    public void openNotificationSettings(PluginCall call) {
        if (getActivity() == null) {
            call.reject("Activity unavailable");
            return;
        }
        Intent intent;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            intent = new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS);
            intent.putExtra(Settings.EXTRA_APP_PACKAGE, getContext().getPackageName());
        } else {
            intent = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS);
            intent.setData(Uri.fromParts("package", getContext().getPackageName(), null));
        }
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        getActivity().startActivity(intent);
        call.resolve();
    }

    @PluginMethod
    public void openDisplayOverlaySettings(PluginCall call) {
        if (getActivity() == null) {
            call.reject("Activity unavailable");
            return;
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            Intent intent = new Intent(
                Settings.ACTION_MANAGE_OVERLAY_PERMISSION,
                Uri.parse("package:" + getContext().getPackageName())
            );
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getActivity().startActivity(intent);
        }
        JSObject ret = new JSObject();
        ret.put("state", getOverlayState());
        ret.put("statuses", buildStatusSnapshot());
        call.resolve(ret);
    }

    @PluginMethod
    public void openModifySystemSettings(PluginCall call) {
        if (getActivity() == null) {
            call.reject("Activity unavailable");
            return;
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            Intent intent = new Intent(
                Settings.ACTION_MANAGE_WRITE_SETTINGS,
                Uri.parse("package:" + getContext().getPackageName())
            );
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getActivity().startActivity(intent);
        }
        JSObject ret = new JSObject();
        ret.put("state", getModifySystemState());
        ret.put("statuses", buildStatusSnapshot());
        call.resolve(ret);
    }

    @PluginMethod
    public void openBatteryOptimizationSettings(PluginCall call) {
        if (getActivity() == null) {
            call.reject("Activity unavailable");
            return;
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            Intent intent = new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS);
            intent.setData(Uri.parse("package:" + getContext().getPackageName()));
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            try {
                getActivity().startActivity(intent);
            } catch (Exception ignored) {
                Intent fallback = new Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS);
                fallback.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                getActivity().startActivity(fallback);
            }
        }
        JSObject ret = new JSObject();
        ret.put("state", getBatteryUnrestrictedState());
        ret.put("statuses", buildStatusSnapshot());
        call.resolve(ret);
    }
}
