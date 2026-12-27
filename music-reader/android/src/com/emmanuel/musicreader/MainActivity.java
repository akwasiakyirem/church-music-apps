package com.emmanuel.musicreader;

import android.app.Activity;
import android.content.ContentValues;
import android.content.Intent;
import android.os.Build;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.OutputStream;
import android.content.res.AssetManager;
import android.net.Uri;
import android.os.Bundle;
import android.view.WindowManager;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import java.io.InputStream;
import java.util.HashMap;
import java.util.Map;

public class MainActivity extends Activity {
    // Assets are served from an https origin so that fetch(), IndexedDB and localStorage all work normally.
    private static final String HOST = "appassets.androidplatform.net";
    private static final String START_URL = "https://" + HOST + "/assets/index.html";
    private WebView web;
    private ValueCallback<Uri[]> fileCallback;
    private static final int PICK_FILE = 41;
    private static final String HYMNAL = "com.emmanuel.hymnal";
    private OutputStream out;                              // the file that is coming from the page
    private File made;
    private String outId = "";
    private Reader reader;
    private Inbox inbox;
    private static volatile MainActivity open;             // the one on the screen now

    /** Small bridge from the page: the reader, chosen files, and the finished song files. */
    public class Bridge {
        /** A finished file comes from the page in pieces: its number, or "" if it cannot be written. */
        @JavascriptInterface
        public synchronized String fileStart(String name) {
            try {
                if (out != null) out.close();
                File all = SongFiles.folder(MainActivity.this);
                File[] old = all.listFiles();
                if (old != null) for (File d : old) if (System.currentTimeMillis() - d.lastModified() > 86400000L) { File[] in = d.listFiles(); if (in != null) for (File f : in) f.delete(); d.delete(); }
                String id = Long.toString(System.currentTimeMillis());
                File dir = new File(all, id);
                dir.mkdirs();
                made = new File(dir, new File(name).getName());
                out = new FileOutputStream(made);
                return outId = id;
            } catch (Exception e) { return ""; }
        }

        @JavascriptInterface
        public synchronized boolean filePart(String id, String piece) {
            if (out == null || !id.equals(outId)) return false;
            try { out.write(android.util.Base64.decode(piece, android.util.Base64.DEFAULT)); return true; } catch (Exception e) { return false; }
        }

        /** Everything has come. how: "hymnal" opens it in SDA Hymnal Studio, "share" asks where to, "save" puts it in Download. Returns what to tell the person. */
        @JavascriptInterface
        public synchronized String fileEnd(String id, String how) {
            if (out == null || !id.equals(outId)) return "The file could not be saved.";
            try {
                out.close();
                out = null;
                String type = made.getName().endsWith(".zip") ? "application/zip" : made.getName().endsWith(".pdf") ? "application/pdf" : SongFiles.MXL;
                if (how.equals("save") && Build.VERSION.SDK_INT >= 29) {
                    ContentValues v = new ContentValues();
                    v.put("_display_name", made.getName());
                    v.put("mime_type", "application/octet-stream");       // keeps the ending of the name as it is
                    v.put("relative_path", "Download/");
                    Uri u = getContentResolver().insert(Uri.parse("content://media/external/downloads"), v);
                    if (u == null) throw new Exception("no place to save it");
                    OutputStream to = getContentResolver().openOutputStream(u);
                    InputStream in = new FileInputStream(made);
                    byte[] b = new byte[1 << 16];
                    for (int n; (n = in.read(b)) > 0; ) to.write(b, 0, n);
                    in.close();
                    to.close();
                    return "Saved in Download as " + made.getName() + ".";
                }
                Intent i = new Intent(Intent.ACTION_SEND);
                Uri u = SongFiles.link(made);
                i.setType(type);
                i.putExtra(Intent.EXTRA_STREAM, u);
                i.setClipData(android.content.ClipData.newRawUri(made.getName(), u));
                i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                if (how.equals("hymnal")) {
                    // before 2.6.0 (17) the hymn app took only the notes and left the pages out
                    try { if (getPackageManager().getPackageInfo(HYMNAL, 0).versionCode < 17) return "SDA Hymnal Studio on this phone is an older version that leaves out your pages. Install the newest one, then try again."; } catch (android.content.pm.PackageManager.NameNotFoundException e) { /* said below */ }
                    i.setClassName(HYMNAL, HYMNAL + ".MainActivity");
                    try { startActivity(i); return ""; } catch (android.content.ActivityNotFoundException e) { return "SDA Hymnal Studio is not on this phone. Save or share the song instead."; }
                }
                startActivity(Intent.createChooser(i, made.getName()));      // Android 9 and older save through the share sheet too
                return "";
            } catch (Exception e) { return "The file could not be saved: " + (e.getMessage() == null ? e.getClass().getSimpleName() : e.getMessage()); }
        }

        @JavascriptInterface
        public void shareText(String subject, String text) {
            final Intent i = new Intent(Intent.ACTION_SEND);
            i.setType("text/plain");
            i.putExtra(Intent.EXTRA_SUBJECT, subject);
            i.putExtra(Intent.EXTRA_TEXT, text);
            runOnUiThread(new Runnable() { public void run() { startActivity(Intent.createChooser(i, null)); } });
        }

        /** Reads one line of printed music (1280 x 256 grey picture, base64). The answer goes to window.__omr(id, symbols, error). */
        @JavascriptInterface
        public void omrRead(final String id, final String picture, final boolean light) {
            final byte[] px = android.util.Base64.decode(picture, android.util.Base64.DEFAULT);
            runOnUiThread(new Runnable() { public void run() { if (reader != null) reader.read(id, px, light); } });
        }

        /** Stops reading and gives the memory back. */
        @JavascriptInterface
        public void omrClose() {
            runOnUiThread(new Runnable() { public void run() { if (reader != null) reader.close(); } });
        }

        /** What the next chosen file is for ("song"): remembered, because Android may close the app while files are being chosen. */
        @JavascriptInterface
        public void pickFor(String kind) { inbox.pickFor(kind); }

        /** The files that were chosen for, or shared to, the app and are not dealt with yet, as JSON; "" if there are none. */
        @JavascriptInterface
        public String pending() { return inbox.pending(); }

        /** Whether chosen files are still being copied into the app. */
        @JavascriptInterface
        public boolean coming() { return inbox.coming(); }

        /** Work on the chosen files begins now. Counted, so that the next start knows when it was cut short. */
        @JavascriptInterface
        public void pendingTry(String id) { inbox.tryNow(id); }

        /** The chosen files are dealt with. */
        @JavascriptInterface
        public void pendingDone(String id) { inbox.done(id); }

        /** Facts about this device and why the app or its reader last closed, as JSON. Stays on the device unless the person shares it. */
        @JavascriptInterface
        public String deviceReport() { return Report.of(MainActivity.this); }
    }

    /** A file opened with, or shared to, the app: kept, then the page is told. */
    private void share(Intent i) {
        if (i == null) return;
        if (Intent.ACTION_SEND_MULTIPLE.equals(i.getAction())) {
            java.util.ArrayList<Uri> l = i.getParcelableArrayListExtra(Intent.EXTRA_STREAM);
            if (l != null) for (java.util.Iterator<Uri> n = l.iterator(); n.hasNext(); ) if (!"content".equals(n.next().getScheme())) n.remove();
            if (l != null && !l.isEmpty()) keep("song", l.toArray(new Uri[0]));
            return;
        }
        Uri u = Intent.ACTION_VIEW.equals(i.getAction()) ? i.getData() : Intent.ACTION_SEND.equals(i.getAction()) ? (Uri) i.getParcelableExtra(Intent.EXTRA_STREAM) : null;
        if (u == null || !"content".equals(u.getScheme())) return;
        keep("song", new Uri[]{u});
    }

    private void keep(String kind, Uri[] files) {
        tell("window.App&&App.fileComing&&App.fileComing()");
        inbox.keep(kind, files, new Runnable() { public void run() { tell("window.App&&App.openPending&&App.openPending()"); } });
    }

    /** Runs a line of script in the page that is on the screen now, which need not be the one this began with. */
    private static void tell(final String js) {
        final MainActivity a = open;
        if (a != null) a.runOnUiThread(new Runnable() { public void run() { if (a.web != null) a.web.evaluateJavascript(js, null); } });
    }

    @Override
    protected void onNewIntent(Intent i) {
        super.onNewIntent(i);
        share(i);
    }

    private static String mime(String path) {
        String p = path.toLowerCase();
        if (p.endsWith(".html")) return "text/html";
        if (p.endsWith(".js")) return "application/javascript";
        if (p.endsWith(".css")) return "text/css";
        if (p.endsWith(".json")) return "application/json";
        if (p.endsWith(".webp")) return "image/webp";
        if (p.endsWith(".png")) return "image/png";
        if (p.endsWith(".ogg")) return "audio/ogg";
        if (p.endsWith(".woff2")) return "font/woff2";
        if (p.endsWith(".svg")) return "image/svg+xml";
        if (p.endsWith(".wasm")) return "application/wasm";
        if (p.endsWith(".txt")) return "text/plain";
        return "application/octet-stream";
    }

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        open = this;
        inbox = Inbox.of(this);
        reader = new Reader(this, new Reader.Answer() {
            public void read(String id, String out, String err) {
                if (web != null) web.evaluateJavascript("window.__omr&&__omr(" + org.json.JSONObject.quote(id) + "," + (out == null ? "null" : org.json.JSONObject.quote(out)) + "," + (err == null ? "null" : org.json.JSONObject.quote(err)) + ")", null);
            }
        });
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        getWindow().setStatusBarColor(0xFF0F5C50);
        getWindow().setNavigationBarColor(0xFF0F5C50);

        web = new WebView(this);
        web.setBackgroundColor(0xFFF3F6F5);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setSupportZoom(false);
        s.setBuiltInZoomControls(false);
        final AssetManager am = getAssets();
        web.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest req) {
                Uri u = req.getUrl();
                if (!HOST.equals(u.getHost())) return null;
                String path = u.getPath();
                if (path != null && path.startsWith("/pending/")) {
                    try { return new WebResourceResponse("application/octet-stream", null, inbox.open(path.substring("/pending/".length()))); }
                    catch (Exception e) {
                        WebResourceResponse r = new WebResourceResponse("text/plain", "UTF-8", null);
                        r.setStatusCodeAndReasonPhrase(404, "Not Found");
                        return r;
                    }
                }
                if (path == null || !path.startsWith("/assets/")) return null;
                try {
                    InputStream in = am.open(path.substring("/assets/".length()));
                    WebResourceResponse r = new WebResourceResponse(mime(path), "UTF-8", in);
                    Map<String, String> h = new HashMap<>();
                    h.put("Cache-Control", "no-cache");
                    h.put("Access-Control-Allow-Origin", "*");
                    r.setResponseHeaders(h);
                    return r;
                } catch (Exception e) {
                    WebResourceResponse r = new WebResourceResponse("text/plain", "UTF-8", null);
                    r.setStatusCodeAndReasonPhrase(404, "Not Found");
                    return r;
                }
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, String url) {
                return url == null || !url.startsWith("https://" + HOST + "/");
            }

            /** Android 8+: the part that draws the page was stopped, mostly for lack of memory. Without this the whole app would close. */
            public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail how) {
                if (view != web) return true;
                Report.note(MainActivity.this, how != null && how.didCrash() ? "page crashed" : "page stopped by Android");
                fileCallback = null;
                web = null;
                if (view.getParent() != null) ((android.view.ViewGroup) view.getParent()).removeView(view);
                view.destroy();
                recreate();
                return true;
            }
        });
        web.addJavascriptInterface(new Bridge(), "Android");
        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> cb, FileChooserParams params) {
                if (fileCallback != null) fileCallback.onReceiveValue(null);
                fileCallback = cb;
                Intent i = new Intent(Intent.ACTION_GET_CONTENT);
                i.addCategory(Intent.CATEGORY_OPENABLE);
                i.setType("*/*");
                if (params != null && params.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE) i.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
                try { startActivityForResult(Intent.createChooser(i, "Choose a file"), PICK_FILE); }
                catch (Exception e) { fileCallback = null; return false; }
                return true;
            }
        });
        setContentView(web);
        if (state == null) share(getIntent());
        if (state == null || web.restoreState(state) == null) web.loadUrl(START_URL);
    }

    @Override
    protected void onActivityResult(int req, int res, Intent data) {
        super.onActivityResult(req, res, data);
        if (req == PICK_FILE) {
            Uri[] r = (res == RESULT_OK && data != null && data.getData() != null) ? new Uri[]{data.getData()} : null;
            android.content.ClipData c = res == RESULT_OK && data != null ? data.getClipData() : null;
            if (c != null && c.getItemCount() > 0) {                    // several photos: the pages of one song
                r = new Uri[c.getItemCount()];
                for (int i = 0; i < r.length; i++) r[i] = c.getItemAt(i).getUri();
            }
            String kind = inbox.pickedFor();
            // Music is always kept by the app first. So is any file whose page has gone: Android may have closed the app
            // while the files were on the screen, and then there is nobody left to hand the file to.
            boolean keep = r != null && !kind.isEmpty() && (fileCallback == null || "song".equals(kind));
            if (fileCallback != null) fileCallback.onReceiveValue(keep ? null : r);
            fileCallback = null;
            if (keep) keep(kind, r);
        }
    }

    @Override
    public void onBackPressed() {
        if (web != null && web.canGoBack()) web.goBack();
        else super.onBackPressed();
    }

    @Override
    protected void onSaveInstanceState(Bundle out) {
        super.onSaveInstanceState(out);
        if (web != null) web.saveState(out);
    }

    @Override
    protected void onDestroy() {
        if (reader != null) { reader.close(); reader = null; }
        if (open == this) open = null;
        if (web != null) { web.destroy(); web = null; }
        super.onDestroy();
    }
}
