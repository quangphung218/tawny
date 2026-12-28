#!/usr/bin/env bash
# Build llama-server từ llama.cpp cho phần dịch trực tiếp của bản desktop (#287, electron/translate.ts, docs/desktop.md).
#   bash scripts/fetch-llama.sh
# Kết quả (không commit, xem .gitignore): resources/llama/bin/llama-server (llama-server.exe trên Windows).
# Không tải model: người dùng tải trong app khi bật dịch lần đầu (electron/whisper-models.ts TRANSLATE_MODEL).
# scripts/whisper-bundle.mjs chép sang resources/llama-bundle, electron-builder.yml đưa vào <tài nguyên>/llama của app.
# Chạy được trên macOS, Linux và Windows (Git Bash của GitHub Actions, cmake + MSVC). Cách build như scripts/fetch-whisper.sh.
set -euo pipefail

LLAMA_TAG="${LLAMA_TAG:-v1.2.0}"
# Commit của tag trên: tag bị dời sang commit khác thì dừng. Đổi LLAMA_TAG thì đổi cả dòng này (LLAMA_COMMIT= để bỏ qua khi thử)
LLAMA_COMMIT="${LLAMA_COMMIT-7b923e60af99239b876f33c192b736623ab573cf}"

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
OUT="$ROOT/resources/llama"
SRC="$OUT/src/llama.cpp-$LLAMA_TAG"

for tool in git cmake; do
  command -v "$tool" >/dev/null || { echo "Thiếu $tool. macOS: brew install $tool; Ubuntu: sudo apt install $tool" >&2; exit 1; }
done
case "$(uname -s)" in
  Darwin) OS=mac ;;
  MINGW*|MSYS*|CYGWIN*) OS=win ;;
  *) OS=linux ;;
esac
mkdir -p "$OUT/bin" "$OUT/src"

# 1) Mã nguồn llama.cpp theo tag cố định
if [ ! -d "$SRC/.git" ]; then
  git clone --depth 1 --branch "$LLAMA_TAG" https://github.com/ggml-org/llama.cpp.git "$SRC"
fi
head="$(git -C "$SRC" rev-parse HEAD)"
if [ -n "$LLAMA_COMMIT" ] && [ "$head" != "$LLAMA_COMMIT" ]; then
  echo "llama.cpp $LLAMA_TAG là commit $head, cần $LLAMA_COMMIT" >&2; exit 1
fi

# 2) Build llama-server. Link tĩnh để file chạy được khi chép vào app; macOS bật Metal và nhúng shader vào binary.
# Bỏ phần app không dùng: trang chat (và bản dựng sẵn tải từ mạng lúc build), HTTPS, chạy tiến trình con.
CMAKE_ARGS=(-DCMAKE_BUILD_TYPE=Release -DBUILD_SHARED_LIBS=OFF -DLLAMA_BUILD_TESTS=OFF -DLLAMA_BUILD_EXAMPLES=OFF -DLLAMA_BUILD_APP=OFF
  -DLLAMA_BUILD_UI=OFF -DLLAMA_USE_PREBUILT_UI=OFF -DLLAMA_OPENSSL=OFF -DLLAMA_SUBPROCESS=OFF)
if [ "$OS" = mac ]; then
  CMAKE_ARGS+=(-DGGML_METAL=ON -DGGML_METAL_EMBED_LIBRARY=ON -DCMAKE_OSX_ARCHITECTURES="$(uname -m)")
  # Khớp MIN_MACOS trong scripts/macho.mjs; lý do ở scripts/fetch-whisper.sh
  CMAKE_ARGS+=(-DCMAKE_OSX_DEPLOYMENT_TARGET=13.0)
  # Mốc M1, không -mcpu=native: bản cài chạy trên mọi Mac Apple Silicon
  CMAKE_ARGS+=(-DGGML_NATIVE=OFF -DGGML_CPU_ARM_ARCH=armv8.2-a+dotprod+fp16)
else
  # Bản phát hành chạy trên máy khác máy build: không -march=native, không OpenMP
  CMAKE_ARGS+=(-DGGML_NATIVE=OFF -DGGML_OPENMP=OFF)
fi
if [ "$OS" = win ]; then
  # CRT tĩnh (/MT): máy chưa cài Visual C++ Redistributable vẫn chạy được
  CMAKE_ARGS+=(-DCMAKE_POLICY_DEFAULT_CMP0091=NEW -DCMAKE_MSVC_RUNTIME_LIBRARY=MultiThreaded)
fi
cmake -S "$SRC" -B "$SRC/build" "${CMAKE_ARGS[@]}"
cmake --build "$SRC/build" --config Release --target llama-server -j "${CMAKE_BUILD_JOBS:-$(getconf _NPROCESSORS_ONLN 2>/dev/null || echo 4)}"
if [ "$OS" = win ]; then
  # MSVC (multi-config) ghi vào build/bin/Release
  cp "$SRC/build/bin/Release/llama-server.exe" "$OUT/bin/llama-server.exe"
  echo "llama-server ($LLAMA_TAG) → $OUT/bin/llama-server.exe"
else
  cp "$SRC/build/bin/llama-server" "$OUT/bin/llama-server"
  chmod 755 "$OUT/bin/llama-server"
  echo "llama-server ($LLAMA_TAG) → $OUT/bin/llama-server"
fi
