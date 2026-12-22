#!/usr/bin/env bash
# JDK 17, Android platforms 33 and 35 and Build Tools 33.0.2. Sign with a local PKCS12 key.
set -euo pipefail
cd "$(dirname "$0")"
: "${KEYSTORE:?Indica la ruta del almacén de claves PKCS12}"
: "${PASS_FILE:?Indica la ruta del archivo de contraseña}"
BT=${BT:-"$ANDROID_HOME/build-tools/33.0.2"}
ANDROID_JAR=${ANDROID_JAR:-"$ANDROID_HOME/platforms/android-35/android.jar"}
RESOURCE_JAR=${RESOURCE_JAR:-"$ANDROID_HOME/platforms/android-33/android.jar"}
out=$(mktemp -d)
trap 'rm -rf "$out"' EXIT
ZXING=${ZXING:-"$out/zxing.jar"}
if [[ ! -f "$ZXING" ]];then
 curl -fsSL --proto '=https' https://repo.maven.apache.org/maven2/com/google/zxing/core/3.5.3/core-3.5.3.jar -o "$ZXING"
fi
echo "8d8064c1636fdaef7189dd9055c7d59950a8940a12f2293956446ec3c109fd82  $ZXING" | sha256sum -c -
mkdir "$out/classes" "$out/dex"
cp -R res src "$out/"
manifest=AndroidManifest.xml
case "${1:-completa}" in
  completa) apk=Cuatro-Peso-Enlace-v1.2.0-Android.apk ;;
  solo-vista)
    apk=Cuatro-Peso-Enlace-v1.2.0-Solo-Vista.apk
    manifest=solo-vista/AndroidManifest.xml
    cp solo-vista/Touch.java "$out/src/cl/cuatropeso/enlace/Touch.java"
    rm "$out/res/xml/gestures.xml" "$out/res/values/strings.xml"
    ;;
  *) echo "Uso: bash build.sh [completa|solo-vista]" >&2; exit 2 ;;
esac
"$BT/aapt2" compile --dir "$out/res" -o "$out/res.zip"
"$BT/aapt2" link -A assets -I "$RESOURCE_JAR" --manifest "$manifest" -o "$out/app.zip" "$out/res.zip"
javac -encoding UTF-8 -source 8 -target 8 -bootclasspath "$ANDROID_JAR:$BT/core-lambda-stubs.jar" -cp "$ZXING" -d "$out/classes" "$out"/src/cl/cuatropeso/enlace/*.java
jar cf "$out/classes.jar" -C "$out/classes" .
"$BT/d8" --min-api 26 --release --lib "$ANDROID_JAR" --output "$out/dex" "$out/classes.jar" "$ZXING"
# Assemble the archive with Android SDK tools. Keep DEX compressed as in 1.0.
cp "$out/dex/classes.dex" "$out/classes.dex"
(cd "$out" && "$BT/aapt" add app.zip classes.dex)
"$BT/zipalign" -f 4 "$out/app.zip" "$out/unsigned.apk"
"$BT/apksigner" sign --ks "$KEYSTORE" --ks-pass "file:$PASS_FILE" --ks-key-alias enlace --v4-signing-enabled false --out "$apk" "$out/unsigned.apk"
"$BT/zipalign" -c 4 "$apk"
"$BT/apksigner" verify --verbose --print-certs "$apk"
"$BT/apksigner" verify --min-sdk-version 33 --max-sdk-version 33 "$apk"
"$BT/aapt" dump badging "$apk" | sed -n "1,11p"
