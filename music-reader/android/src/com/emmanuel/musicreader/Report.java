package com.emmanuel.musicreader;

import android.app.ActivityManager;
import android.content.Context;
import android.os.Build;
import java.util.List;
import org.json.JSONArray;
import org.json.JSONObject;

/** What the app can say about this device when the music reader was cut short. */
final class Report {
    private Report() { }

    /** A line about something that went wrong, kept for the next report. */
    static void note(Context c, String what) {
        c.getSharedPreferences("report", 0).edit().putString("note", what).putLong("at", System.currentTimeMillis()).commit();
    }

    static String of(Context c) {
        JSONObject o = new JSONObject();
        try {
            o.put("phone", Build.MANUFACTURER + " " + Build.MODEL).put("android", Build.VERSION.RELEASE).put("app", c.getPackageManager().getPackageInfo(c.getPackageName(), 0).versionName);
            ActivityManager am = (ActivityManager) c.getSystemService(Context.ACTIVITY_SERVICE);
            ActivityManager.MemoryInfo m = new ActivityManager.MemoryInfo();
            am.getMemoryInfo(m);
            o.put("memory", m.totalMem >> 20).put("free", m.availMem >> 20).put("low", m.lowMemory).put("space", c.getFilesDir().getUsableSpace() >> 20);
            android.content.SharedPreferences p = c.getSharedPreferences("report", 0);
            if (p.contains("note")) o.put("note", p.getString("note", "")).put("noteAt", p.getLong("at", 0));
            if (Build.VERSION.SDK_INT >= 30) o.put("ends", ends(c, am));
        } catch (Exception e) {
            try { o.put("problem", String.valueOf(e)); } catch (Exception x) { /* nothing more to say */ }
        }
        return o.toString();
    }

    /** Why this app's processes last ended (Android 11+), newest first. By name, because the android.jar used for building is older. */
    private static JSONArray ends(Context c, ActivityManager am) throws Exception {
        JSONArray a = new JSONArray();
        List<?> list = (List<?>) ActivityManager.class.getMethod("getHistoricalProcessExitReasons", String.class, int.class, int.class).invoke(am, null, 0, 6);
        for (Object x : list) {
            Class<?> k = x.getClass();
            String name = String.valueOf(k.getMethod("getProcessName").invoke(x));
            a.put(new JSONObject()
                .put("part", name.endsWith(":reader") ? "reader" : name.contains("sandboxed") ? "page" : "app")
                .put("reason", k.getMethod("getReason").invoke(x)).put("status", k.getMethod("getStatus").invoke(x))
                .put("mb", ((Long) k.getMethod("getRss").invoke(x)) >> 10).put("at", k.getMethod("getTimestamp").invoke(x)));
        }
        return a;
    }
}
