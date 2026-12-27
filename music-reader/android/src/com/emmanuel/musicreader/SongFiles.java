package com.emmanuel.musicreader;

import android.content.ContentProvider;
import android.content.ContentValues;
import android.content.Context;
import android.database.Cursor;
import android.database.MatrixCursor;
import android.net.Uri;
import android.os.ParcelFileDescriptor;
import java.io.File;
import java.io.FileNotFoundException;

/** Hands a finished song file to the app the person chose, and to no other: it is not open to all apps, only to one that was given the link. */
public class SongFiles extends ContentProvider {
    static final String MXL = "application/vnd.recordare.musicxml";

    /** One folder for each file, so that two songs with one name do not meet. */
    static File folder(Context c) { return new File(c.getCacheDir(), "songs"); }
    static Uri link(File f) { return new Uri.Builder().scheme("content").authority("com.emmanuel.musicreader.songs").appendPath(f.getParentFile().getName()).appendPath(f.getName()).build(); }

    private File file(Uri u) throws FileNotFoundException {
        java.util.List<String> p = u.getPathSegments();
        if (p.size() != 2 || !p.get(0).matches("[0-9]+") || p.get(1).contains("/") || p.get(1).equals("..")) throw new FileNotFoundException();
        File f = new File(new File(folder(getContext()), p.get(0)), p.get(1));
        if (!f.isFile()) throw new FileNotFoundException();
        return f;
    }

    @Override
    public ParcelFileDescriptor openFile(Uri u, String mode) throws FileNotFoundException { return ParcelFileDescriptor.open(file(u), ParcelFileDescriptor.MODE_READ_ONLY); }

    @Override
    public Cursor query(Uri u, String[] want, String sel, String[] args, String order) {
        try {
            File f = file(u);
            MatrixCursor c = new MatrixCursor(new String[]{"_display_name", "_size"});
            c.addRow(new Object[]{f.getName(), f.length()});
            return c;
        } catch (FileNotFoundException e) { return null; }
    }

    @Override public boolean onCreate() { return true; }
    @Override public String getType(Uri u) { return u.getPath() != null && u.getPath().endsWith(".pdf") ? "application/pdf" : MXL; }
    @Override public Uri insert(Uri u, ContentValues v) { return null; }
    @Override public int delete(Uri u, String s, String[] a) { return 0; }
    @Override public int update(Uri u, ContentValues v, String s, String[] a) { return 0; }
}
