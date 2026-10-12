#!/usr/bin/env bash
# Build whisper-server từ whisper.cpp và tải model cho bản desktop (docs/desktop.md).
#   bash scripts/fetch-whisper.sh
#   WHISPER_MODEL=ggml-small-q5_1.bin bash scripts/fetch-whisper.sh
# Kết quả (không commit, xem .gitignore): resources/whisper/bin/whisper-server, resources/whisper/models/<model>,
# resources/whisper/vad/<model VAD>.
# electron-builder.yml đưa resources/whisper vào Contents/Resources/whisper của app.
set -euo pipefail

WHISPER_TAG="${WHISPER_TAG:-v1.7.6}"
WHISPER_MODEL="${WHISPER_MODEL:-ggml-large-v3-turbo-q5_0.bin}"
MODEL_URL="${MODEL_URL:-https://huggingface.co/ggerganov/whisper.cpp/resolve/main/${WHISPER_MODEL}}"

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
OUT="$ROOT/resources/whisper"
SRC="$OUT/src/whisper.cpp-$WHISPER_TAG"

for tool in git cmake curl; do
  command -v "$tool" >/dev/null || { echo "Thiếu $tool. macOS: brew install $tool" >&2; exit 1; }
done
mkdir -p "$OUT/bin" "$OUT/models" "$OUT/src"

# 1) Mã nguồn whisper.cpp theo tag cố định
if [ ! -d "$SRC/.git" ]; then
  git clone --depth 1 --branch "$WHISPER_TAG" https://github.com/ggml-org/whisper.cpp.git "$SRC"
fi

# 2) Build whisper-server. Link tĩnh để file chạy được khi chép vào app; macOS bật Metal và nhúng shader vào binary.
CMAKE_ARGS=(-DCMAKE_BUILD_TYPE=Release -DBUILD_SHARED_LIBS=OFF -DWHISPER_BUILD_EXAMPLES=ON -DWHISPER_BUILD_TESTS=OFF -DWHISPER_SDL2=OFF)
if [ "$(uname -s)" = "Darwin" ]; then
  CMAKE_ARGS+=(-DGGML_METAL=ON -DGGML_METAL_EMBED_LIBRARY=ON -DCMAKE_OSX_ARCHITECTURES="$(uname -m)")
fi
cmake -S "$SRC" -B "$SRC/build" "${CMAKE_ARGS[@]}"
cmake --build "$SRC/build" --config Release --target whisper-server -j "$(getconf _NPROCESSORS_ONLN 2>/dev/null || echo 4)"
install -m 755 "$SRC/build/bin/whisper-server" "$OUT/bin/whisper-server"
echo "whisper-server ($WHISPER_TAG) → $OUT/bin/whisper-server"

# 3) Model (bỏ qua nếu đã tải đủ)
MODEL_FILE="$OUT/models/$WHISPER_MODEL"
if [ -s "$MODEL_FILE" ]; then
  echo "Đã có model $WHISPER_MODEL"
else
  curl -fL --retry 3 -o "$MODEL_FILE.part" "$MODEL_URL"
  mv "$MODEL_FILE.part" "$MODEL_FILE"
  echo "Model → $MODEL_FILE"
fi

# 4) Model VAD (Silero) cho whisper-server --vad, ở vad/ chứ không ở models/ (VAD_MODEL trong scripts/whisper-dev-env.mjs)
VAD_MODEL="ggml-silero-v5.1.2.bin"
VAD_FILE="$OUT/vad/$VAD_MODEL"
mkdir -p "$OUT/vad"
if [ -s "$VAD_FILE" ]; then
  echo "Đã có model VAD $VAD_MODEL"
else
  curl -fL --retry 3 -o "$VAD_FILE.part" "https://huggingface.co/ggml-org/whisper-vad/resolve/main/$VAD_MODEL"
  mv "$VAD_FILE.part" "$VAD_FILE"
  echo "Model VAD → $VAD_FILE"
fi
