// Music Reader for Windows: a window for the "app" folder. Copyright (C) 2026 Emmanuel Akyirem.
// This program is free software under the GNU Affero General Public License, version 3. There is NO WARRANTY. See app\licences.txt.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Net;
using System.Net.Sockets;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

static class Program {
    public const string NAME = "Music Reader";
    [DllImport("user32.dll")] static extern bool SetProcessDpiAwarenessContext(IntPtr v);

    [STAThread]
    static void Main() {
        try { SetProcessDpiAwarenessContext(new IntPtr(-4)); } catch (Exception) { }
        Application.EnableVisualStyles(); Application.SetCompatibleTextRenderingDefault(false);
        string dir = AppDomain.CurrentDomain.BaseDirectory;
        foreach (string f in new[] { @"app\index.html", @"app\omr\dec.onnx", "WebView2Loader.dll", "Microsoft.Web.WebView2.Core.dll", "Microsoft.Web.WebView2.WinForms.dll" })
            if (!File.Exists(Path.Combine(dir, f))) { Say("Some files are missing (" + f + ").\n\nUnzip the whole download into a folder, then start the program from that folder."); return; }
        bool first; Mutex one = new Mutex(true, "MusicReader.Window", out first);
        if (!first) { Say("Music Reader is already open."); return; }
        if (!Server.Start(Path.Combine(dir, "app"), 0)) { Say("The window could not open. Restart the PC and try again."); return; }
        Application.Run(new MainForm());
        GC.KeepAlive(one);
    }
    static void Say(string m) { MessageBox.Show(m, NAME, MessageBoxButtons.OK, MessageBoxIcon.Information); }
}

/** Gives the files of one folder to the window, on this PC only. Nothing is kept there, so the address may change each time. */
static class Server {
    public static string Origin;
    static readonly Dictionary<string, string> TYPES = new Dictionary<string, string> { { ".html", "text/html; charset=utf-8" }, { ".js", "text/javascript; charset=utf-8" }, { ".css", "text/css; charset=utf-8" }, { ".txt", "text/plain; charset=utf-8" }, { ".png", "image/png" }, { ".wasm", "application/wasm" }, { ".zip", "application/zip" } };

    public static bool Start(string folder, int port) {
        string root = Path.GetFullPath(folder) + Path.DirectorySeparatorChar; TcpListener l = new TcpListener(IPAddress.Loopback, port);
        try { l.Start(); } catch (SocketException) { return false; }
        Origin = "http://127.0.0.1:" + ((IPEndPoint)l.LocalEndpoint).Port;
        Thread t = new Thread(() => { while (true) { TcpClient c = l.AcceptTcpClient(); ThreadPool.QueueUserWorkItem(o => { try { using (c) Answer(c.GetStream(), root); } catch (Exception) { } }); } }); t.IsBackground = true; t.Start();
        return true;
    }

    static void Answer(NetworkStream s, string root) {
        s.ReadTimeout = 10000; StreamReader r = new StreamReader(s, Encoding.ASCII, false, 1024, true); string line = r.ReadLine(); if (line == null) return;
        while (!string.IsNullOrEmpty(r.ReadLine())) { }
        string[] q = line.Split(' '); if (q.Length < 2) return;
        string rel = Uri.UnescapeDataString(q[1].Split('?')[0]).TrimStart('/'), path = Path.GetFullPath(Path.Combine(root, (rel == "" ? "index.html" : rel).Replace('/', Path.DirectorySeparatorChar))), type;
        bool ok = q[0] == "GET" && path.StartsWith(root, StringComparison.OrdinalIgnoreCase) && File.Exists(path); byte[] body = ok ? File.ReadAllBytes(path) : new byte[0];
        if (!TYPES.TryGetValue(Path.GetExtension(path).ToLowerInvariant(), out type)) type = "application/octet-stream";
        // the two policies let the reader use several processor cores
        byte[] head = Encoding.ASCII.GetBytes("HTTP/1.1 " + (ok ? "200 OK" : "404 Not Found") + "\r\nContent-Type: " + type + "\r\nContent-Length: " + body.Length + "\r\nCache-Control: no-cache\r\nCross-Origin-Opener-Policy: same-origin\r\nCross-Origin-Embedder-Policy: require-corp\r\nConnection: close\r\n\r\n");
        s.Write(head, 0, head.Length); s.Write(body, 0, body.Length); s.Flush();
    }
}

sealed class MainForm : Form {
    readonly WebView2 wv = new WebView2 { Dock = DockStyle.Fill };

    public MainForm() {
        Text = Program.NAME; AutoScaleMode = AutoScaleMode.None; MinimumSize = new Size(420, 420); StartPosition = FormStartPosition.CenterScreen; BackColor = Color.FromArgb(243, 246, 245);
        try { Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath); } catch (Exception) { }
        Rectangle w = Screen.PrimaryScreen.WorkingArea; float k = DeviceDpi / 96f; Size = new Size(Math.Min(w.Width, (int)(860 * k)), Math.Min(w.Height, (int)(800 * k)));
        Controls.Add(wv);
        Load += async (s, e) => {
            try { await Open(); } catch (WebView2RuntimeNotFoundException) {
                if (MessageBox.Show(this, "This app needs Microsoft's free WebView2 component. Windows 11 has it already; this PC does not.\n\nOpen Microsoft's download page now? Choose \"Evergreen Bootstrapper\", install it, then open the app again.", Program.NAME, MessageBoxButtons.YesNo, MessageBoxIcon.Information) == DialogResult.Yes)
                    Process.Start(new ProcessStartInfo("https://developer.microsoft.com/microsoft-edge/webview2/") { UseShellExecute = true });
                Close();
            } catch (Exception x) { MessageBox.Show(this, "The window could not open: " + x.Message, Program.NAME); Close(); }
        };
    }

    async Task Open() {
        string data = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "MusicReader");
        await wv.EnsureCoreWebView2Async(await CoreWebView2Environment.CreateAsync(null, data));
        CoreWebView2 cw = wv.CoreWebView2;
        cw.Settings.IsStatusBarEnabled = false; cw.Settings.AreBrowserAcceleratorKeysEnabled = false;
        cw.ContextMenuRequested += (o, a) => { if (!a.ContextMenuTarget.IsEditable && !a.ContextMenuTarget.HasSelection) a.Handled = true; };
        cw.NewWindowRequested += (o, a) => a.Handled = true;
        cw.DownloadStarting += (o, a) => {                     // the person chooses where a song goes
            a.Handled = true; CoreWebView2Deferral wait = a.GetDeferral();
            BeginInvoke((Action)(() => {
                try {
                    string name = Path.GetFileName(a.ResultFilePath), end = Path.GetExtension(name);
                    using (SaveFileDialog d = new SaveFileDialog { FileName = name, DefaultExt = end.TrimStart('.'), Filter = (end == ".mxl" ? "Song file (*.mxl)|*.mxl" : "File (*" + end + ")|*" + end), OverwritePrompt = true })
                        if (d.ShowDialog(this) == DialogResult.OK) a.ResultFilePath = d.FileName; else a.Cancel = true;
                } finally { wait.Complete(); }
            }));
        };
        cw.Navigate(Server.Origin + "/index.html");
    }
}
