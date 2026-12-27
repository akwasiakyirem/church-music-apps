package com.emmanuel.musicreader;

import android.content.ContentResolver;
import android.content.Context;
import android.content.SharedPreferences;
import android.database.Cursor;
import android.net.Uri;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicInteger;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Files that were chosen for, or shared to, the app, copied into the app until they are dealt with. A phone that is short
 * of memory closes the app while its owner is choosing a file, or while a song is being read; from here the work goes on.
 */
final class Inbox {
    private static Inbox one;
    private final Context app;
    private final File dir;
    private final SharedPreferences prefs;
    private final AtomicInteger busy = new AtomicInteger();
    private final ExecutorService copying = Executors.newSingleThreadExecutor();

    static synchronized Inbox of(Context c) {
        if (one == null) one = new Inbox(c.getApplicationContext());
        return one;
    }

    Inbox(Context c) {
        app = c;
        dir = new File(c.getFilesDir(), "pending");
        prefs = c.getSharedPreferences("inbox", 0);
    }

    // written at once (commit), because the app may be closed at any moment after this
    void pickFor(String kind) { prefs.edit().putString("pick", kind == null ? "" : kind).commit(); }

    String pickedFor() {
        String k = prefs.getString("pick", "");
        prefs.edit().remove("pick").commit();
        return k;
    }

    /** Copies the files, then runs done (on another thread). If they cannot be copied, that is what is kept. */
    void keep(final String kind, final Uri[] files, final Runnable done) {
        busy.incrementAndGet();
        copying.execute(new Runnable() { public void run() {
            try { copy(kind, files); } finally { busy.decrementAndGet(); }
            done.run();
        } });
    }

    /** Files are still being copied. */
    boolean coming() { return busy.get() > 0; }

    private void copy(String kind, Uri[] files) {
        String id = Long.toString(System.currentTimeMillis(), 36);
        JSONObject o = new JSONObject();
        try {
            o.put("id", id).put("kind", kind).put("tries", 0);
            JSONArray list = new JSONArray();
            clear(id);
            dir.mkdirs();
            try {
                for (int i = 0; i < files.length; i++) {
                    list.put(describe(files[i]));
                    InputStream in = app.getContentResolver().openInputStream(files[i]);
                    if (in == null) throw new Exception("the file could not be opened");
                    OutputStream out = new FileOutputStream(new File(dir, id + "-" + i));
                    try {
                        byte[] b = new byte[1 << 16];
                        for (int n; (n = in.read(b)) > 0; ) out.write(b, 0, n);
                    } finally { out.close(); in.close(); }
                }
            } catch (Exception e) { o.put("error", e.getMessage() == null ? e.getClass().getSimpleName() : e.getMessage()); }
            o.put("files", list);
            synchronized (this) { prefs.edit().putString("pending", o.toString()).commit(); }
        } catch (org.json.JSONException e) { /* cannot happen: plain names and numbers */ }
    }

    private JSONObject describe(Uri u) throws org.json.JSONException {
        ContentResolver r = app.getContentResolver();
        String name = null, type = null;
        try (Cursor c = r.query(u, new String[]{"_display_name"}, null, null, null)) {
            if (c != null && c.moveToFirst()) name = c.getString(0);
        } catch (Exception e) { /* no name */ }
        try { type = r.getType(u); } catch (Exception e) { /* no type */ }
        if (name == null || name.isEmpty()) name = u.getLastPathSegment() == null ? "song" : u.getLastPathSegment();
        return new JSONObject().put("name", name).put("type", type == null ? "" : type);
    }

    synchronized String pending() { return prefs.getString("pending", ""); }

    private JSONObject current(String id) {
        try {
            JSONObject o = new JSONObject(pending());
            return o.getString("id").equals(id) ? o : null;
        } catch (org.json.JSONException e) { return null; }
    }

    synchronized void tryNow(String id) {
        JSONObject o = current(id);
        if (o == null) return;
        try { prefs.edit().putString("pending", o.put("tries", o.optInt("tries") + 1).toString()).commit(); } catch (org.json.JSONException e) { /* cannot happen */ }
    }

    synchronized void done(String id) {
        if (current(id) == null) return;                    // something newer has come in meanwhile
        prefs.edit().remove("pending").commit();
        File[] all = dir.listFiles();
        if (all != null) for (File f : all) if (f.getName().startsWith(id + "-")) f.delete();
    }

    /** Leaves only the files of this id. */
    private void clear(String id) {
        File[] all = dir.listFiles();
        if (all != null) for (File f : all) if (!f.getName().startsWith(id + "-")) f.delete();
    }

    InputStream open(String name) throws Exception {
        if (!name.matches("[a-z0-9]+-[0-9]+")) throw new Exception("no such file");
        return new FileInputStream(new File(dir, name));
    }
}
