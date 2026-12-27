#!/bin/bash
# Builds the Windows zip and the APK into $1. Needs KEYSTORE, KEYPASS and ORT_JNI (see README.md).
set -e; cd "$(dirname "$0")"; OUT=$(realpath -m "${1:?output folder}"); V=1.3.0
rm -rf "$OUT/win" app/source.zip android/build; mkdir -p "$OUT/win/Music Reader $V"
zip -qr app/source.zip README.md README.txt make.sh app windows android tests tools -x 'app/omr/*' 'app/verovio-toolkit-wasm.js' 'app/source.zip' '*.jks'
W="$OUT/win/Music Reader $V"; bash windows/build.sh "$W"; cp -r app "$W/app"; sed 's/$/\r/' README.txt > "$W/READ ME FIRST.txt"
(cd "$OUT/win" && rm -f "$OUT/Music-Reader-$V-Windows.zip" && zip -qr "$OUT/Music-Reader-$V-Windows.zip" "Music Reader $V")
bash android/build.sh; [ -z "$KEEP" ] || cp -r android/build/classes "$KEEP"; mv android/build/Music-Reader.apk "$OUT/Music-Reader-$V.apk"; rm -rf android/build
