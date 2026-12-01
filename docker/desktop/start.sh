#!/bin/bash
# Xvnc display :1 (VNC on 5900, password) → system bus → Ubuntu GNOME session → noVNC (6080) → Chrome with DevTools relayed to 9222.
set -e
: "${VNC_PASSWORD:?VNC_PASSWORD is required}"
mkdir -p "$XDG_RUNTIME_DIR" && chmod 700 "$XDG_RUNTIME_DIR"
mkdir -p ~/.vnc && echo "$VNC_PASSWORD" | vncpasswd -f > ~/.vnc/passwd && chmod 600 ~/.vnc/passwd

# A profile volume carries the last container's lock files.
rm -f /tmp/.X1-lock /tmp/.X11-unix/X1 /home/user/.chrome/Singleton*

Xvnc :1 -geometry "${WIDTH}x${HEIGHT}" -depth 24 -rfbport 5900 -localhost yes -rfbauth ~/.vnc/passwd \
  -SecurityTypes VncAuth -AlwaysShared -AcceptSetDesktopSize=0 -nolisten tcp >/tmp/xvnc.log 2>&1 &
XVNC=$!
for _ in $(seq 100); do [ -e /tmp/.X11-unix/X1 ] && break; sleep 0.1; done

# GNOME needs a system bus: a private one, as this user (no root or systemd in the container).
rm -f /tmp/dbus-system
dbus-daemon --config-file=/etc/dbus-1/cua-system-bus.conf --fork --nopidfile
# The Ubuntu GNOME session on X11; without systemd, gnome-session starts its parts itself.
dbus-run-session -- gnome-session --session=ubuntu >/tmp/gnome.log 2>&1 &
websockify --web /usr/share/novnc 6080 localhost:5900 >/tmp/novnc.log 2>&1 &

# Chrome once the shell is up, so it opens as a normal window. DevTools on 9221, relayed by socat to 9222.
# ponytail: --no-sandbox because --cap-drop ALL removes what Chrome's own sandbox needs; the container is the sandbox
for _ in $(seq 100); do pgrep -x gnome-shell >/dev/null && break; sleep 0.2; done
sleep 2
google-chrome --no-sandbox --test-type --no-first-run --no-default-browser-check \
  --remote-debugging-port=9221 --user-data-dir=/home/user/.chrome --start-maximized about:blank >/tmp/chrome.log 2>&1 &
socat TCP-LISTEN:9222,fork,reuseaddr TCP:127.0.0.1:9221 &

# The desktop lives as long as the display; closing Chrome or a window must not end it.
wait "$XVNC"
