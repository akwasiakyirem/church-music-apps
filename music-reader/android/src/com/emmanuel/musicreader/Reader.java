package com.emmanuel.musicreader;

import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.ServiceConnection;
import android.os.Bundle;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.Message;
import android.os.Messenger;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.Map;

/** The app's side of the music reader: sends lines of music to ReaderService and hands back what it read. Used on the main thread. */
final class Reader {
    /** What an answer starts with when the reader's own process was stopped or could not start. */
    static final String GONE = "reader gone";
    interface Answer { void read(String id, String out, String err); }

    private final Context app;
    private final Answer answer;
    private final Map<String, Message> waiting = new LinkedHashMap<>();
    private Messenger service;
    private ServiceConnection link;
    private final Messenger inbox = new Messenger(new Handler(Looper.getMainLooper()) {
        @Override
        public void handleMessage(Message m) {
            Bundle b = m.getData();
            if (m.what == ReaderService.ANSWER && waiting.remove(b.getString("id")) != null) answer.read(b.getString("id"), b.getString("out"), b.getString("err"));
        }
    });

    Reader(Context c, Answer a) { app = c.getApplicationContext(); answer = a; }

    void read(String id, byte[] picture, boolean light) {
        Message m = Message.obtain(null, ReaderService.READ);
        Bundle b = new Bundle();
        b.putString("id", id);
        b.putByteArray("picture", picture);
        b.putBoolean("light", light);
        m.setData(b);
        m.replyTo = inbox;
        waiting.put(id, m);
        if (service != null) { send(m); return; }
        if (link != null) return;                           // still starting: sent when it is ready
        final ServiceConnection me = new ServiceConnection() {
            @Override
            public void onServiceConnected(ComponentName n, IBinder s) {
                if (link != this) return;
                service = new Messenger(s);
                for (Message w : new ArrayList<>(waiting.values())) send(w);
            }
            @Override
            public void onServiceDisconnected(ComponentName n) { if (link == this) gone(); }
        };
        link = me;
        boolean ok = false;
        try { ok = app.bindService(new Intent(app, ReaderService.class), me, Context.BIND_AUTO_CREATE | Context.BIND_IMPORTANT); } catch (Exception e) { /* said below */ }
        if (!ok) { gone(); return; }
        new Handler(Looper.getMainLooper()).postDelayed(new Runnable() { public void run() { if (link == me && service == null) gone(); } }, 30000);
    }

    private void send(Message m) {
        // a message is recycled once it is sent, so a copy goes
        try { if (service != null) service.send(Message.obtain(m)); } catch (Exception e) { gone(); }
    }

    private void gone() {
        ArrayList<String> ids = new ArrayList<>(waiting.keySet());
        drop();
        for (String id : ids) answer.read(id, null, GONE);
    }

    private void drop() {
        waiting.clear();
        ServiceConnection l = link;
        link = null;
        service = null;
        if (l != null) try { app.unbindService(l); } catch (Exception e) { /* was not bound */ }
    }

    /** Stops reading and ends the reader's process. */
    void close() {
        try { if (service != null) service.send(Message.obtain(null, ReaderService.CANCEL)); } catch (Exception e) { /* gone already */ }
        drop();
    }
}
