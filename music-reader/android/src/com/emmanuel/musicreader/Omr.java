package com.emmanuel.musicreader;

import ai.onnxruntime.OnnxTensor;
import ai.onnxruntime.OrtEnvironment;
import ai.onnxruntime.OrtSession;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.FloatBuffer;
import java.nio.LongBuffer;
import java.util.HashMap;
import java.util.Map;

/**
 * Reads one line of printed music on the device: a 1280 x 256 grey picture in, the symbols out.
 * Uses the homr transformer (AGPL-3.0) with ONNX Runtime. No Android classes here, so it can be tested on a computer.
 */
final class Omr {
    static final int W = 1280, H = 256, MAX = 608, LAYERS = 32;
    private final OrtEnvironment env;
    private final OrtSession enc, dec;
    volatile boolean cancelled;

    Omr(String encoder, String decoder, int threads) throws Exception {
        env = OrtEnvironment.getEnvironment();
        OrtSession.SessionOptions o = new OrtSession.SessionOptions();
        o.setIntraOpNumThreads(threads);
        o.setInterOpNumThreads(1);
        o.setCPUArenaAllocator(false);                     // gives memory back after each step: about 200 MB less, no slower
        enc = env.createSession(encoder, o);
        dec = env.createSession(decoder, o);
    }

    void close() {
        try { enc.close(); dec.close(); } catch (Exception e) { /* closing anyway */ }
    }

    /** Symbols as JSON: {"r":[..],"p":[..],"l":[..],"pos":[..],"a":[..],"s":[..],"x":[..],"y":[..]}; null if it was cancelled. */
    String read(byte[] grey) throws Exception {
        if (grey.length != W * H) throw new IllegalArgumentException("wrong picture size " + grey.length);
        FloatBuffer px = ByteBuffer.allocateDirect(W * H * 4).order(ByteOrder.nativeOrder()).asFloatBuffer();
        for (int i = 0; i < grey.length; i++) px.put(i, ((grey[i] & 255) / 255f - 0.7931f) / 0.1738f);
        StringBuilder[] out = new StringBuilder[8];
        for (int i = 0; i < 8; i++) out[i] = new StringBuilder();
        OnnxTensor img = OnnxTensor.createTensor(env, px, new long[] {1, 1, H, W});
        OrtSession.Result seen = null, prev = null;
        OnnxTensor one = null;
        OnnxTensor[] empty = new OnnxTensor[LAYERS];
        try {
            Map<String, OnnxTensor> in = new HashMap<>();
            in.put(enc.getInputNames().iterator().next(), img);
            seen = enc.run(in);
            OnnxTensor ctx = (OnnxTensor) seen.get(0);
            FloatBuffer all = ctx.getFloatBuffer(), first = ByteBuffer.allocateDirect(512 * 4).order(ByteOrder.nativeOrder()).asFloatBuffer();
            for (int i = 0; i < 512; i++) first.put(i, all.get(i));
            one = OnnxTensor.createTensor(env, first, new long[] {1, 1, 512});
            for (int i = 0; i < LAYERS; i++) empty[i] = OnnxTensor.createTensor(env, ByteBuffer.allocateDirect(0).order(ByteOrder.nativeOrder()).asFloatBuffer(), new long[] {1, 8, 0, 64});
            long r = 1, p = 0, l = 0, a = 0, s = 0;
            int n = 0;
            for (int step = 0; step < MAX; step++) {
                if (cancelled) return null;
                Map<String, OnnxTensor> q = new HashMap<>();
                OnnxTensor[] ids = {id(r), id(p), id(l), id(a), id(s), OnnxTensor.createTensor(env, longs(step), new long[] {1})};
                q.put("rhythms", ids[0]); q.put("pitchs", ids[1]); q.put("lifts", ids[2]); q.put("articulations", ids[3]); q.put("slurs", ids[4]);
                q.put("cache_len", ids[5]); q.put("context", step == 0 ? ctx : one);
                for (int i = 0; i < LAYERS; i++) q.put("cache_in" + i, prev == null ? empty[i] : tensor(prev, "cache_out" + i));
                OrtSession.Result res = dec.run(q);
                for (OnnxTensor t : ids) t.close();
                if (prev != null) prev.close();
                prev = res;
                r = best(res, "out_rhythms");
                if (r == 2) break;                              // end of the line
                p = best(res, "out_pitchs"); l = best(res, "out_lifts"); a = best(res, "out_articulations"); s = best(res, "out_slurs");
                FloatBuffer at = tensor(res, "attention").getFloatBuffer();
                long[] v = {r, p, l, best(res, "out_positions"), a, s, Math.round(at.get(0)), Math.round(at.get(1))};
                for (int i = 0; i < 8; i++) { if (n > 0) out[i].append(','); out[i].append(v[i]); }
                n++;
            }
        } finally {
            img.close();
            if (one != null) one.close();
            for (OnnxTensor t : empty) if (t != null) t.close();
            if (prev != null) prev.close();
            if (seen != null) seen.close();
        }
        String[] k = {"r", "p", "l", "pos", "a", "s", "x", "y"};
        StringBuilder j = new StringBuilder("{");
        for (int i = 0; i < 8; i++) j.append(i > 0 ? "," : "").append('"').append(k[i]).append("\":[").append(out[i]).append(']');
        return j.append('}').toString();
    }

    private static OnnxTensor tensor(OrtSession.Result r, String name) {
        return (OnnxTensor) r.get(name).get();
    }
    private OnnxTensor id(long v) throws Exception {
        return OnnxTensor.createTensor(env, longs(v), new long[] {1, 1});
    }
    private static LongBuffer longs(long v) {
        LongBuffer b = ByteBuffer.allocateDirect(8).order(ByteOrder.nativeOrder()).asLongBuffer();
        b.put(0, v);
        return b;
    }
    private static long best(OrtSession.Result r, String name) {
        FloatBuffer f = tensor(r, name).getFloatBuffer();
        int b = 0;
        for (int i = 1, n = f.remaining(); i < n; i++) if (f.get(i) > f.get(b)) b = i;
        return b;
    }
}
