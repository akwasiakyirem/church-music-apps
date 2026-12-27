#!/bin/bash
# Builds the APK without Gradle (dl.google.com is blocked here).
set -eo pipefail; cd "$(dirname "$0")"
AJ=/usr/lib/android-sdk/platforms/android-23/android.jar
# The manifest needs a newer platform (usesPermissionFlags). Any android.jar of API 31+ works, e.g. org.robolectric:android-all:14-robolectric-10818077 from Maven.
LINK=${ANDROID_LINK_JAR:-/usr/share/android-framework-res/framework-res.apk}
rm -rf build && mkdir -p build/res build/gen build/classes build/stubs
aapt2 compile --dir res -o build/res/res.zip
# -0 keeps media uncompressed (already compressed; faster to read)
aapt2 link -o build/unsigned.apk -I $LINK --manifest AndroidManifest.xml -A ../app build/res/res.zip --java build/gen --auto-add-overlay -0 webp -0 ogg
# the reader's Java part uses Optional and streams, which Android has from API 24 (this android.jar is 23)
javac --release 8 -d build/classes -Xlint:-options -nowarn $(find ort -name '*.java') src/com/emmanuel/musicreader/Omr.java
# classes newer than this android.jar, only to compile against
javac -source 8 -target 8 -bootclasspath $AJ -d build/stubs -Xlint:-options $(find stubs -name '*.java')
javac -source 8 -target 8 -bootclasspath $AJ -classpath $AJ:build/classes:build/stubs -d build/classes -Xlint:-options $(find src build/gen -name '*.java' ! -name Omr.java)
dalvik-exchange --dex --min-sdk-version=24 --output=build/classes.dex build/classes
# every compiled class must be in the dex (a class left out means the app cannot start)
strings -a build/classes.dex > build/dex.txt
for c in $(cd build/classes && find . -name '*.class' | sed 's#^\./##; s#\.class$##'); do grep -qxF -e "L$c;" build/dex.txt || grep -qF -e "L$c;" build/dex.txt || { echo "missing from the dex: $c"; exit 1; }; done
cp build/unsigned.apk build/app.apk && (cd build && zip -qj app.apk classes.dex)
# the music reader's library (onnxruntime-android 1.22.0, MIT): the jni folder of the AAR inside NuGet microsoft.ml.onnxruntime 1.22.0
JNI=${ORT_JNI:?folder with arm64-v8a and armeabi-v7a from onnxruntime-android 1.22.0}
for a in arm64-v8a armeabi-v7a; do mkdir -p build/lib/$a; cp $JNI/$a/*.so build/lib/$a/; done
(cd build && zip -qr app.apk lib)
zipalign -f -p 4 build/app.apk build/aligned.apk
apksigner sign --ks ${KEYSTORE:?your own signing key} --ks-pass pass:${KEYPASS:?its password} --out build/Music-Reader.apk build/aligned.apk
apksigner verify build/Music-Reader.apk && ls -la build/Music-Reader.apk
