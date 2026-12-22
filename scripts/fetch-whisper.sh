#!/usr/bin/env bash
# Build whisper-server từ whisper.cpp và tải model cho bản desktop (docs/desktop.md).
#   bash scripts/fetch-whisper.sh
#   WHISPER_MODEL=ggml-small-q5_1.bin bash scripts/fetch-whisper.sh
# Kết quả (không commit, xem .gitignore): resources/whisper/bin/whisper-server (whisper-server.exe trên Windows),
# resources/whisper/models/<model>, resources/whisper/vad/<model VAD>.
# scripts/whisper-bundle.mjs chép sang resources/whisper-bundle, electron-builder.yml đưa vào <tài nguyên>/whisper của app.
# Chạy được trên macOS, Linux và Windows (Git Bash của GitHub Actions, cmake + MSVC).
set -euo pipefail

WHISPER_TAG="${WHISPER_TAG:-v1.7.6}"
WHISPER_MODEL="${WHISPER_MODEL:-ggml-large-v3-turbo-q5_0.bin}"
MODEL_URL="${MODEL_URL:-https://huggingface.co/ggerganov/whisper.cpp/resolve/main/${WHISPER_MODEL}}"

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
OUT="$ROOT/resources/whisper"
SRC="$OUT/src/whisper.cpp-$WHISPER_TAG"

for tool in git cmake curl; do
  command -v "$tool" >/dev/null || { echo "Thiếu $tool. macOS: brew install $tool; Ubuntu: sudo apt install $tool" >&2; exit 1; }
done
case "$(uname -s)" in
  Darwin) OS=mac ;;
  MINGW*|MSYS*|CYGWIN*) OS=win ;;
  *) OS=linux ;;
esac
mkdir -p "$OUT/bin" "$OUT/models" "$OUT/src"

# 1) Mã nguồn whisper.cpp theo tag cố định
if [ ! -d "$SRC/.git" ]; then
  git clone --depth 1 --branch "$WHISPER_TAG" https://github.com/ggml-org/whisper.cpp.git "$SRC"
fi

# 2) Build whisper-server. Link tĩnh để file chạy được khi chép vào app; macOS bật Metal và nhúng shader vào binary.
CMAKE_ARGS=(-DCMAKE_BUILD_TYPE=Release -DBUILD_SHARED_LIBS=OFF -DWHISPER_BUILD_EXAMPLES=ON -DWHISPER_BUILD_TESTS=OFF -DWHISPER_SDL2=OFF)
if [ "$OS" = mac ]; then
  CMAKE_ARGS+=(-DGGML_METAL=ON -DGGML_METAL_EMBED_LIBRARY=ON -DCMAKE_OSX_ARCHITECTURES="$(uname -m)")
  # Không đặt thì clang lấy phiên bản macOS của máy build (runner macos-15: minos 15.0) và macOS 13, 14 không chạy được binary.
  # Khớp MIN_MACOS trong scripts/macho.mjs
  CMAKE_ARGS+=(-DCMAKE_OSX_DEPLOYMENT_TARGET=13.0)
  # Không -mcpu=native: bản cài chạy trên mọi Mac Apple Silicon, không chỉ máy build. Mốc M1 (dotprod, fp16, không i8mm).
  # GGML_NATIVE trên runner macos-15 còn làm clang lỗi "vmmlaq_s32 requires target feature 'i8mm'" (release.yml 04/12/2026).
  CMAKE_ARGS+=(-DGGML_NATIVE=OFF -DGGML_CPU_ARM_ARCH=armv8.2-a+dotprod+fp16)
else
  # Bản phát hành chạy trên máy khác máy build: không -march=native (GGML_NATIVE, mặc định cần AVX2), không OpenMP
  # (libgomp không có sẵn trên mọi máy Linux; ggml dùng threadpool riêng)
  CMAKE_ARGS+=(-DGGML_NATIVE=OFF -DGGML_OPENMP=OFF)
fi
if [ "$OS" = win ]; then
  # CRT tĩnh (/MT): máy chưa cài Visual C++ Redistributable vẫn chạy được. whisper.cpp khai cmake_minimum_required cũ nên bật CMP0091.
  CMAKE_ARGS+=(-DCMAKE_POLICY_DEFAULT_CMP0091=NEW -DCMAKE_MSVC_RUNTIME_LIBRARY=MultiThreaded)
fi
cmake -S "$SRC" -B "$SRC/build" "${CMAKE_ARGS[@]}"
cmake --build "$SRC/build" --config Release --target whisper-server -j "$(getconf _NPROCESSORS_ONLN 2>/dev/null || echo 4)"
if [ "$OS" = win ]; then
  # MSVC (multi-config) ghi vào build/bin/Release
  cp "$SRC/build/bin/Release/whisper-server.exe" "$OUT/bin/whisper-server.exe"
  echo "whisper-server ($WHISPER_TAG) → $OUT/bin/whisper-server.exe"
else
  cp "$SRC/build/bin/whisper-server" "$OUT/bin/whisper-server"
  chmod 755 "$OUT/bin/whisper-server"
  echo "whisper-server ($WHISPER_TAG) → $OUT/bin/whisper-server"
fi

# 3) Model (bỏ qua nếu đã tải đủ). WHISPER_MODEL=none: không tải (đóng gói, #56: bản cài không có model whisper)
MODEL_FILE="$OUT/models/$WHISPER_MODEL"
if [ "$WHISPER_MODEL" = none ]; then
  echo "Bỏ qua model whisper (WHISPER_MODEL=none)"
elif [ -s "$MODEL_FILE" ]; then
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
