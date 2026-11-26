#!/usr/bin/env bash
# ==============================================================================
# Church Radio - Official Daily Prayers YouTube-to-MP3 Download Helper
# Converts the 11 official prayer recordings into clean 128 kbps MP3 files
# for zero-cost hosting on Archive.org or Cloudflare R2 (Google Play compliant).
# ==============================================================================

set -euo pipefail

OUTPUT_DIR="downloads/prayers"

if ! command -v yt-dlp >/dev/null 2>&1; then
  echo "ERROR: yt-dlp is not installed."
  echo "Install it first:"
  echo "  Linux/macOS: pip install -U yt-dlp  (or sudo apt install yt-dlp / brew install yt-dlp)"
  exit 1
fi

if ! command -v ffmpeg >/dev/null 2>&1; then
  echo "ERROR: ffmpeg is not installed (required by yt-dlp to extract MP3 audio)."
  echo "Install it first:"
  echo "  Ubuntu/Debian: sudo apt install ffmpeg"
  echo "  macOS:         brew install ffmpeg"
  exit 1
fi

mkdir -p "$OUTPUT_DIR"

ITEMS=(
  "01-midnight-service-1|https://youtu.be/SWSEuMy05DU"
  "02-midnight-service-2|https://youtu.be/sdVbNZCyeX4"
  "03-midnight-service-3|https://youtu.be/cKvxcQMOMZg"
  "04-midnight-tasbeha|https://youtu.be/EdKmwwvcRWk"
  "05-baker-prayer|https://youtu.be/cohgIYsRsR0"
  "06-divine-liturgy|https://youtu.be/DLriBVVc_M4"
  "07-third-hour|https://youtu.be/FSXrVFerj1Q"
  "08-sixth-hour|https://youtu.be/kc0eOFU7Qgw"
  "09-ninth-hour|https://youtu.be/jTRrxG4RLjA"
  "10-sunset-prayer|https://youtu.be/dI9ga7NW5Ds"
  "11-compline-prayer|https://youtu.be/lFANa80dl0w"
)

echo "Starting conversion of ${#ITEMS[@]} official daily prayers into ${OUTPUT_DIR}/ ..."
echo "Format: MP3 | Quality: 128K"
echo "------------------------------------------------------------------------------"

TOTAL=${#ITEMS[@]}
INDEX=0

for ENTRY in "${ITEMS[@]}"; do
  INDEX=$((INDEX + 1))
  BASENAME="${ENTRY%%|*}"
  URL="${ENTRY#*|}"
  TARGET_FILE="${OUTPUT_DIR}/${BASENAME}.mp3"

  echo "[${INDEX}/${TOTAL}] Downloading ${BASENAME}.mp3 from ${URL} ..."

  if [ -f "$TARGET_FILE" ]; then
    echo "  -> Already exists, skipping: ${TARGET_FILE}"
    continue
  fi

  yt-dlp \
    --no-playlist \
    -x \
    --audio-format mp3 \
    --audio-quality 128K \
    --output "${OUTPUT_DIR}/${BASENAME}.%(ext)s" \
    "$URL"

  if [ -f "$TARGET_FILE" ] && command -v ffprobe >/dev/null 2>&1; then
    DURATION=$(ffprobe -v error -show_entries format=duration -of default=noprint_wrappers=1:nokey=1 "$TARGET_FILE" | awk '{printf "%d", $1 + 0.5}')
    echo "  -> Saved: ${TARGET_FILE} (duration_seconds: ${DURATION})"
  else
    echo "  -> Saved: ${TARGET_FILE}"
  fi
done

echo "------------------------------------------------------------------------------"
echo "Completed! All converted MP3 files are inside: ${OUTPUT_DIR}/"
echo "Next steps:"
echo "  1. Upload the 11 MP3 files to Cloudflare R2 or Archive.org."
echo "  2. Paste each direct HTTPS .mp3 link into the standalone Admin App (Schedule section)."
echo "     The Admin App will automatically detect each file's exact duration in seconds."
