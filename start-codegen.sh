#!/bin/bash

set -e

export DISPLAY="${DISPLAY:-:99}"

# Xvfbおよびウィンドウマネージャーの起動待ち
until xdpyinfo >/dev/null 2>&1 && \
      wmctrl -m >/dev/null 2>&1; do
    sleep 0.5
done

# 前回のクリップボードを初期化
printf '' | xclip -selection clipboard -i
printf '' | xclip -selection primary -i

# Codegen起動
playwright codegen about:blank &
CODEGEN_PID=$!

cleanup() {
    kill "$CODEGEN_PID" 2>/dev/null || true
    wait "$CODEGEN_PID" 2>/dev/null || true
}

trap 'cleanup; exit 0' TERM INT

# ウィンドウの生成待ち
for i in $(seq 1 60); do

    INSPECTOR_ID=$(wmctrl -l | awk \
        '/Playwright Inspector/ {print $1; exit}')

    BROWSER_ID=$(wmctrl -l | awk \
        '/Chromium|Google Chrome|about:blank/ && !/Playwright Inspector/ {print $1; exit}')

    if [ -n "$INSPECTOR_ID" ] && [ -n "$BROWSER_ID" ]; then
        break
    fi

    if ! kill -0 "$CODEGEN_PID" 2>/dev/null; then
        break
    fi

    sleep 0.5
done

# デスクトップの解像度を取得
read -r WIDTH HEIGHT < <(
    xdpyinfo | awk '/dimensions:/ {
        split($2, a, "x");
        print a[1], a[2];
        exit
    }'
)

# 左側60%をChromium、右側40%をInspectorに割り当て
BROWSER_WIDTH=$((WIDTH * 60 / 100))
INSPECTOR_WIDTH=$((WIDTH - BROWSER_WIDTH))
WINDOW_HEIGHT=$((HEIGHT - 60))

if [ -n "$BROWSER_ID" ]; then
    wmctrl -ir "$BROWSER_ID" \
        -b remove,maximized_vert,maximized_horz

    wmctrl -ir "$BROWSER_ID" \
        -e "0,0,0,$((BROWSER_WIDTH - 10)),$WINDOW_HEIGHT"
fi

if [ -n "$INSPECTOR_ID" ]; then
    wmctrl -ir "$INSPECTOR_ID" \
        -b remove,maximized_vert,maximized_horz

    wmctrl -ir "$INSPECTOR_ID" \
        -e "0,$BROWSER_WIDTH,0,$((INSPECTOR_WIDTH - 10)),$WINDOW_HEIGHT"
fi

# Codegenの終了待ち
wait "$CODEGEN_PID"
