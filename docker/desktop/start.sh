#!/bin/bash
# Display :1 → XFCE → VNC (5900, password) → noVNC (6080) → Chrome with DevTools relayed to 9222.
set -e
: "${VNC_PASSWORD:?VNC_PASSWORD is required}"

Xvfb :1 -screen 0 "${WIDTH}x${HEIGHT}x24" -nolisten tcp &
XVFB=$!
for _ in $(seq 50); do [ -e /tmp/.X11-unix/X1 ] && break; sleep 0.1; done

dbus-launch --exit-with-session startxfce4 >/tmp/xfce.log 2>&1 &
x11vnc -display :1 -forever -shared -rfbport 5900 -passwd "$VNC_PASSWORD" -quiet >/tmp/x11vnc.log 2>&1 &
websockify --web /usr/share/novnc 6080 localhost:5900 >/tmp/novnc.log 2>&1 &

# Chrome only binds DevTools to localhost; socat exposes it on 9222 for the published port.
# ponytail: --no-sandbox because --cap-drop ALL removes what Chrome's own sandbox needs; the container is the sandbox
# A profile volume carries the last container's lock files; Chrome refuses to start on them.
rm -f /home/user/.chrome/Singleton*
google-chrome --no-sandbox --test-type --no-first-run --no-default-browser-check \
  --remote-debugging-port=9221 --user-data-dir=/home/user/.chrome \
  --window-position=0,0 --window-size="${WIDTH},${HEIGHT}" about:blank >/tmp/chrome.log 2>&1 &
socat TCP-LISTEN:9222,fork,reuseaddr TCP:127.0.0.1:9221 &

# The desktop lives as long as the display; closing Chrome or a terminal must not end it.
wait "$XVFB"
