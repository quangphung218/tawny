#!/usr/bin/env bash
# Chẩn đoán bản Tawny đóng gói không mở được (crash ngay lúc khởi động).
#   bash scripts/diagnose-packaged-launch.sh [đường/dẫn/Tawny.app]
# Không truyền app thì dùng release/mac-arm64/Tawny.app, chưa có thì build nhanh bằng electron-builder --dir.
# Mỗi giả thuyết chạy trên một bản sao của app trong thư mục tạm (không sửa app gốc), khởi động bằng
# scripts/check-packaged-launch.mjs (sống >= 10 giây và mở cửa sổ là ĐẠT), rồi in bảng kết quả.
set -u

ROOT="$(cd "$(dirname "$0")/.." && pwd -P)"
APP="${1:-$ROOT/release/mac-arm64/Tawny.app}"
ENT="$ROOT/build/entitlements.mac.plist"
SECONDS_ALIVE="${SECONDS_ALIVE:-10}"
FUSES=(node "$ROOT/node_modules/@electron/fuses/dist/bin.js")
# Thư mục tạm theo đường dẫn thật (không qua symlink /tmp, /var) để không trộn thêm biến số
WORK="$(cd "$(mktemp -d)" && pwd -P)"
RESULTS=()

say() { printf '\n== %s\n' "$*"; }
record() { RESULTS+=("$(printf '%-6s %s' "$1" "$2")"); }

if [ ! -d "$APP" ]; then
  say "Chưa có $APP: build bằng electron-builder --mac --arm64 --dir"
  (cd "$ROOT" && npm run electron:build && npx electron-builder --mac --arm64 --dir) || { echo "build lỗi"; exit 1; }
fi
APP="$(cd "$APP" && pwd -P)"
EXE_NAME="$(plutil -extract CFBundleExecutable raw -o - "$APP/Contents/Info.plist")"
echo "App: $APP"
echo "Thư mục thử: $WORK"

# Khởi động một bản app, ghi ĐẠT/LỖI vào bảng
launch() {
  local label="$1" app="$2"
  echo "-- $label"
  if node "$ROOT/scripts/check-packaged-launch.mjs" "$app" --seconds "$SECONDS_ALIVE"; then record "ĐẠT" "$label"; else record "LỖI" "$label"; fi
}
# Bản sao mới của app gốc
fresh() { local dst="$WORK/$1/$(basename "$APP")"; mkdir -p "$WORK/$1"; ditto "$APP" "$dst"; echo "$dst"; }
# Ký lại ad-hoc như electron-builder: hardened runtime + entitlements cho mọi code lồng bên trong
resign() {
  # ent rỗng ("") là ký không entitlements
  local app="$1" ent="${2-$ENT}" runtime="${3:-runtime}"
  local opts=(--force --deep --sign -)
  [ "$runtime" = runtime ] && opts+=(--options runtime)
  [ -n "$ent" ] && opts+=(--entitlements "$ent")
  codesign "${opts[@]}" "$app" 2>&1 | grep -v 'replacing existing signature' || true
}

say "Thông tin"
sw_vers
echo "Electron Framework: $(plutil -extract CFBundleVersion raw -o - "$APP/Contents/Frameworks/Electron Framework.framework/Resources/Info.plist" 2>/dev/null)"
codesign --verify --deep --strict "$APP" && echo "codesign --verify --deep --strict: hợp lệ"
codesign -dv "$APP" 2>&1 | grep -E 'Identifier|flags|TeamIdentifier|Signature'
echo "Entitlements của app:"; codesign -d --entitlements - --xml "$APP" 2>/dev/null | plutil -p - 2>/dev/null
HELPER="$(ls -d "$APP/Contents/Frameworks/"*"Helper (Renderer).app" 2>/dev/null | head -1)"
[ -n "$HELPER" ] && { echo "Entitlements của $(basename "$HELPER"):"; codesign -d --entitlements - --xml "$HELPER" 2>/dev/null | plutil -p - 2>/dev/null; }

say "Giả thuyết 4: tên có dấu (NFC/NFD)"
node -e '
const fs = require("fs"), path = require("path");
const app = process.argv[1], exe = process.argv[2];
const show = s => [...s].map(c => c.charCodeAt(0) > 127 ? "U+" + c.charCodeAt(0).toString(16).toUpperCase().padStart(4, "0") : c).join("");
const form = s => s === s.normalize("NFC") ? (s === s.normalize("NFD") ? "ASCII" : "NFC") : "NFD";
console.log("CFBundleExecutable:", form(exe), show(exe));
for (const f of fs.readdirSync(path.join(app, "Contents", "MacOS"))) console.log("Contents/MacOS/" + f + ":", form(f), show(f));
for (const f of fs.readdirSync(path.join(app, "Contents", "Frameworks")).filter(f => f.includes("Helper"))) console.log("Frameworks/" + f + ":", form(f));
console.log("Thư mục .app:", form(path.basename(app)));
' "$APP" "$EXE_NAME"

say "Giả thuyết 1: fuse và ASAR integrity"
"${FUSES[@]}" read --app "$APP"
node -e '
const asar = require(process.argv[3] + "/node_modules/@electron/asar");
const crypto = require("crypto"), { execFileSync } = require("child_process");
const app = process.argv[1], file = app + "/Contents/Resources/app.asar";
const header = asar.getRawHeader(file).headerString;
const got = crypto.createHash("sha256").update(header).digest("hex");
const plist = JSON.parse(execFileSync("plutil", ["-convert", "json", "-o", "-", app + "/Contents/Info.plist"], { encoding: "utf8" }));
const want = (plist.ElectronAsarIntegrity || {})["Resources/app.asar"]?.hash || "";
console.log("hash header app.asar:     ", got);
console.log("hash trong Info.plist:    ", want || "(không có)");
console.log(got === want ? "=> KHỚP" : "=> LỆCH: nếu fuse EnableEmbeddedAsarIntegrityValidation đang bật thì đây là nguyên nhân");
' "$APP" "$EXE_NAME" "$ROOT"

say "Giả thuyết 3: whisper-server và thư viện đi kèm"
if [ -d "$APP/Contents/Resources/whisper/bin" ]; then
  for f in "$APP/Contents/Resources/whisper/bin/"*; do
    printf '%s: ' "$(basename "$f")"
    codesign --verify --strict "$f" 2>&1 && echo "chữ ký hợp lệ"
    codesign -dv "$f" 2>&1 | grep -E '^flags' || true
  done
else
  echo "không có Contents/Resources/whisper/bin"
fi

say "Khởi động từng biến thể (mỗi bản sống >= ${SECONDS_ALIVE} giây và mở cửa sổ là ĐẠT)"
launch "0. app gốc, chạy tại chỗ" "$APP"
launch "0b. bản sao không đổi gì (thư mục ASCII)" "$(fresh copy)"

A="$(fresh resign)"; resign "$A"
launch "Đối chứng: ký lại y như electron-builder (runtime + entitlements)" "$A"

A="$(fresh fuses)"
"${FUSES[@]}" write --app "$A" EnableEmbeddedAsarIntegrityValidation=off OnlyLoadAppFromAsar=off >/dev/null; resign "$A"
launch "GT1. tắt fuse EnableEmbeddedAsarIntegrityValidation + OnlyLoadAppFromAsar" "$A"

A="$(fresh noruntime)"; resign "$A" "" none
launch "GT2a. ký lại không hardened runtime, không entitlements" "$A"

A="$(fresh unsignedmem)"
ENT2="$WORK/entitlements-extra.plist"; cp "$ENT" "$ENT2"
/usr/libexec/PlistBuddy -c 'Add :com.apple.security.cs.allow-unsigned-executable-memory bool true' "$ENT2" 2>/dev/null
resign "$A" "$ENT2"
launch "GT2b. runtime + entitlements + allow-unsigned-executable-memory" "$A"

A="$(fresh nowhisper)"; rm -rf "$A/Contents/Resources/whisper"; resign "$A"
launch "GT3. bỏ Contents/Resources/whisper rồi ký lại" "$A"

A="$(fresh asciiexe)"
mv "$A/Contents/MacOS/$EXE_NAME" "$A/Contents/MacOS/TawnyAscii"
plutil -replace CFBundleExecutable -string TawnyAscii "$A/Contents/Info.plist"; resign "$A"
launch "GT4a. đổi file thực thi chính sang tên không dấu TawnyAscii" "$A"

if [ -f "$ROOT/dist-electron/main.js" ] && [ "${SKIP_REBUILD:-0}" != 1 ]; then
  say "GT4b. build lại với productName không dấu (TawnyAscii), ra $WORK/build-ascii"
  if (cd "$ROOT" && npx electron-builder --mac --arm64 --dir -c.productName=TawnyAscii -c.directories.output="$WORK/build-ascii" >"$WORK/build-ascii.log" 2>&1); then
    launch "GT4b. build lại toàn bộ với productName TawnyAscii (app, helper đều không dấu)" "$WORK/build-ascii/mac-arm64/TawnyAscii.app"
  else
    record "LỖI" "GT4b. build lại thất bại, xem $WORK/build-ascii.log"
  fi
fi

say "Kết quả"
printf '%s\n' "${RESULTS[@]}"
cat <<'EOF'

Đọc kết quả:
- App gốc LỖI, Đối chứng ĐẠT: chữ ký electron-builder tạo ra có vấn đề (thứ tự ký, entitlements của helper).
- Đối chứng LỖI, GT1 ĐẠT: fuse ASAR integrity (xem hash KHỚP/LỆCH ở trên).
- Đối chứng LỖI, GT2a hoặc GT2b ĐẠT: hardened runtime thiếu entitlement.
- Đối chứng LỖI, GT3 ĐẠT: whisper-server hoặc thư viện của nó.
- Đối chứng LỖI, GT4a hoặc GT4b ĐẠT: tên có dấu; sửa bằng tên file thực thi không dấu, giữ tên hiển thị.
EOF
echo "Bản thử nằm ở $WORK (xoá bằng: rm -rf \"$WORK\")"
