#!/usr/bin/env bash
set -euo pipefail

TARGET="${1:-all}"
ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

if [[ -z "${JAVA_HOME:-}" && -d "$HOME/Android/jdk-21" ]]; then
  export JAVA_HOME="$HOME/Android/jdk-21"
fi

if [[ -z "${ANDROID_HOME:-}" && -d "$HOME/Android/Sdk" ]]; then
  export ANDROID_HOME="$HOME/Android/Sdk"
  export ANDROID_SDK_ROOT="$HOME/Android/Sdk"
fi

if [[ -n "${JAVA_HOME:-}" ]]; then
  export PATH="$JAVA_HOME/bin:$PATH"
fi

if [[ -n "${ANDROID_HOME:-}" ]]; then
  export PATH="$ANDROID_HOME/cmdline-tools/latest/bin:$ANDROID_HOME/platform-tools:$PATH"
  LATEST_BUILD_TOOLS="$(ls -d "$ANDROID_HOME"/build-tools/* 2>/dev/null | sort -V | tail -n 1 || true)"
  if [[ -n "$LATEST_BUILD_TOOLS" ]]; then
    export PATH="$LATEST_BUILD_TOOLS:$PATH"
  fi
fi

mkdir -p "$ROOT_DIR/releases"

verify_apk() {
  local apk_path="$1"
  if command -v zipalign >/dev/null 2>&1; then
    zipalign -c 4 "$apk_path"
  fi
  if command -v apksigner >/dev/null 2>&1; then
    apksigner verify --verbose "$apk_path"
  fi
}

ensure_local_properties() {
  local project_dir="$1"
  if [[ -n "${ANDROID_HOME:-}" ]]; then
    printf "sdk.dir=%s\n" "$ANDROID_HOME" > "$project_dir/local.properties"
  fi
}

build_listener() {
  echo "Building signed Listener APK + Google Play AAB..."
  ensure_local_properties "$ROOT_DIR/android-listener"
  (
    cd "$ROOT_DIR/android-listener"
    chmod +x ./gradlew
    ./gradlew --no-daemon assembleRelease bundleRelease
  )
  cp "$ROOT_DIR/android-listener/app/build/outputs/apk/release/app-release.apk" \
     "$ROOT_DIR/releases/AlMangalia-Radio-v1.0.2.apk"
  cp "$ROOT_DIR/android-listener/app/build/outputs/bundle/release/app-release.aab" \
     "$ROOT_DIR/releases/AlMangalia-Radio-v1.0.2.aab"
  verify_apk "$ROOT_DIR/releases/AlMangalia-Radio-v1.0.2.apk"
}

build_admin() {
  echo "Building signed Admin APK..."
  ensure_local_properties "$ROOT_DIR/android-admin"
  (
    cd "$ROOT_DIR/android-admin"
    chmod +x ./gradlew
    ./gradlew --no-daemon clean assembleRelease
  )
  cp "$ROOT_DIR/android-admin/app/build/outputs/apk/release/app-release.apk" \
     "$ROOT_DIR/releases/AlMangalia-Admin-v1.0.1.apk"
  verify_apk "$ROOT_DIR/releases/AlMangalia-Admin-v1.0.1.apk"
}

case "$TARGET" in
  listener)
    build_listener
    ;;
  admin)
    build_admin
    ;;
  all)
    build_listener
    build_admin
    ;;
  *)
    echo "Usage: $0 [listener|admin|all]" >&2
    exit 1
    ;;
esac

echo "Android deliverables exported to $ROOT_DIR/releases"
