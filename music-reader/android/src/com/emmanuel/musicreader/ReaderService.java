package com.emmanuel.musicreader;

import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.os.Bundle;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.Message;
import android.os.Messenger;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * The music reader in a process of its own (see the manifest). It needs a lot of memory, so if Android stops it, or its
 * library fails, only this process goes and the app stays open. The process ends when the reading is over, which gives
 * all of its memory back.
 */
public class ReaderService extends Service {
    static final int READ = 1, CANCEL = 2, ANSWER = 3;
    private static final String MODELS = "617a";           // change when the reader's models change
    private final ExecutorService work = Executors.newSingleThreadExecutor();
    private volatile Omr omr;
    private volatile boolean cancelled;

    private final Messenger inbox = new Messenger(new Handler(Looper.getMainLooper()) {
        @Override
        public void handleMessage(Message m) {
            if (m.what == CANCEL) {
                cancelled = true;
                Omr o = omr;
                if (o != null) o.cancelled = true;
            } else if (m.what == READ) {
                final Bundle b = m.getData();
                final Messenger to = m.replyTo;
                work.execute(new Runnable() { public void run() { answer(b, to); } });
            }
        }
    });

    private void answer(Bundle b, Messenger to) {
        String out = null, err = null;
        try {
            if (cancelled) throw new Exception("stopped");
            if (omr == null) {
                boolean light = b.getBoolean("light");
                int cores = Runtime.getRuntime().availableProcessors();
                omr = new Omr(modelFile(this, "enc.onnx"), modelFile(this, "dec.onnx"), light ? 1 : Math.max(1, Math.min(4, cores - 2)));
            }
            omr.cancelled = cancelled;
            out = omr.read(b.getByteArray("picture"));
            if (out == null) err = "stopped";
        } catch (Throwable e) {                             // also when the library cannot be loaded, or there is no memory or space left
            err = e.getMessage() == null ? e.getClass().getSimpleName() : e.getMessage();
        }
        Message r = Message.obtain(null, ANSWER);
        Bundle a = new Bundle();
        a.putString("id", b.getString("id"));
        a.putString("out", out);
        a.putString("err", err);
        r.setData(a);
        try { to.send(r); } catch (Exception e) { /* the app has gone */ }
    }

    /** The reader opens its models from ordinary files, so they are copied out of the app once. */
    static String modelFile(Context c, String name) throws Exception {
        File dir = new File(c.getFilesDir(), "omr"), f = new File(dir, MODELS + "-" + name);
        if (f.exists()) return f.getPath();
        dir.mkdirs();
        File[] old = dir.listFiles();
        if (old != null) for (File o : old) if (!o.getName().startsWith(MODELS + "-")) o.delete();
        File part = new File(dir, name + ".part");
        InputStream in = c.getAssets().open("omr/" + name);
        OutputStream out = new FileOutputStream(part);
        byte[] b = new byte[1 << 16];
        for (int n; (n = in.read(b)) > 0; ) out.write(b, 0, n);
        out.close();
        in.close();
        if (!part.renameTo(f)) throw new Exception("could not prepare the music reader");
        return f.getPath();
    }

    @Override
    public IBinder onBind(Intent i) { return inbox.getBinder(); }

    @Override
    public void onDestroy() {
        super.onDestroy();
        System.exit(0);
    }
}
