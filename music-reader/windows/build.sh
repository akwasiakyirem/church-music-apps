#!/bin/bash
# Builds "Music Reader.exe" (WinForms + WebView2) into $OUT. Always against the .NET 4.8 reference assemblies:
# Mono's own library has newer calls that crash on Windows.
# NuGet packages, unzipped under $NG: microsoft.web.webview2 1.0.4402.50, microsoft.netframework.referenceassemblies.net48 1.0.3
set -e; cd "$(dirname "$0")"; NG=${NG:-$HOME/ng}; OUT=${1:?output folder}
R="$NG/microsoft.netframework.referenceassemblies.net48/build/.NETFramework/v4.8"; W="$NG/microsoft.web.webview2"
mcs -target:winexe -platform:x64 -optimize+ -warnaserror+ -nostdlib -noconfig -lib:"$R" -lib:"$R/Facades" -r:mscorlib.dll -r:System.dll -r:System.Core.dll -r:System.Numerics.dll -r:System.Drawing.dll -r:System.Windows.Forms.dll \
  -r:netstandard.dll -r:System.Runtime.dll -r:"$W/lib/net462/Microsoft.Web.WebView2.Core.dll" -r:"$W/lib/net462/Microsoft.Web.WebView2.WinForms.dll" \
  -win32icon:icon.ico -out:"$OUT/Music Reader.exe" Program.cs
cp "$W"/lib/net462/Microsoft.Web.WebView2.{Core,WinForms}.dll "$W/runtimes/win-x64/native/WebView2Loader.dll" "$OUT/"
cp "$W/LICENSE.txt" "$OUT/WebView2-LICENSE.txt"
