#!/bin/sh
# usage: shoot.sh <dir> <name> <width> <height>
D="$1"; N="$2"; W="${3:-1280}"; H="${4:-900}"
"/c/Program Files/Google/Chrome/Application/chrome.exe" --headless=new --disable-gpu --hide-scrollbars --window-size=$W,$H --screenshot="$(cygpath -w "$PWD/$D/$N-$W.png")" "file:///$(cygpath -m "$PWD/$D/$N.html")" >/dev/null 2>&1
