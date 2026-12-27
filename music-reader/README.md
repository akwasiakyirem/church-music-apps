# Music Reader 1.3.0

Reads printed music (staff notation) from a PDF or photos, on the device itself, and saves it as compressed MusicXML (.mxl).
GNU Affero General Public License 3, see app/licences.txt. The notes are read by the homr models (https://github.com/liebharc/homr).

- app/ : the whole program (HTML and JavaScript), the same for Windows and Android. omr.js finds the lines of music and turns symbols into notes, omr-run.js draws the pages and runs the reader, songfile.js writes the .mxl. score.js turns the music into MusicXML for the drawn score, solfa.js into tonic sol-fa, solfasheet.js lays the sol-fa out and makes the PDFs, look.js shows them and lets the words be corrected. words.js puts the printed words under their notes; ocr.js reads the words of a scan or photo.
- app/verovio-toolkit-wasm.js (Verovio 6.4.1, LGPL 3, unchanged) is left out of source.zip too: take it from the program itself, or from https://github.com/rism-digital/verovio.
- app/omr/ is left out of source.zip to save space: enc.onnx, dec.onnx, ort.js, ort-wasm.js, ort.wasm, pdf.js, pdf.worker.js, words-core.js, words.wasm and words.dat. Take them from the program itself: the folder app\omr on Windows, assets/omr in the APK (an APK is a zip file). They come unchanged from homr 1.0.0 (enc.onnx made 8-bit with ONNX Runtime's dynamic quantisation), onnxruntime-web 1.22, pdf.js 4.10 and tesseract.js-core 6.1.2 (the simd-lstm build). words.dat is Tesseract's English tessdata_best model trained further with tools/words on printed lines of hymn words.
- windows/ : a WebView2 window. `windows/build.sh OUT` (Mono's mcs; the NuGet packages are named in the script). Put app/ next to the exe.
- android/ : `KEYSTORE=your.jks KEYPASS=password ORT_JNI=folder android/build.sh`. ORT_JNI = the arm64-v8a and armeabi-v7a folders of onnxruntime-android 1.22.0. android/ort is ONNX Runtime's Java part (MIT), only the files needed.
- make.sh OUT builds everything, source.zip included.

A song file is ordinary compressed MusicXML. It also holds extra/song.json: { format, title, music, check, lyrics, words, pages: [{ w, h, y0, y1, file }] }, where music.parts.D is a descant or solo printed on a staff above the choir (music.top names it), check lists doubtful bars, lyrics gives each syllable with the number of its note, words is the plain text and file is a picture of a page.
