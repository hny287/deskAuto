# cua-desktop: one Ubuntu desktop per agent session.
# Package list adapted from e2b-dev/desktop template/template.py (Apache-2.0).
FROM ubuntu:22.04
ARG DEBIAN_FRONTEND=noninteractive

RUN apt-get update && apt-get install -y --no-install-recommends \
      ca-certificates curl gnupg dbus-x11 xvfb xfce4 xfce4-terminal xterm \
      xdotool scrot x11vnc novnc websockify socat firefox-esr fonts-dejavu \
 || apt-get install -y --no-install-recommends \
      ca-certificates curl gnupg dbus-x11 xvfb xfce4 xfce4-terminal xterm \
      xdotool scrot x11vnc novnc websockify socat fonts-dejavu \
 && curl -fsSL https://dl.google.com/linux/linux_signing_key.pub | gpg --dearmor -o /usr/share/keyrings/google.gpg \
 && echo "deb [arch=amd64 signed-by=/usr/share/keyrings/google.gpg] http://dl.google.com/linux/chrome/deb/ stable main" > /etc/apt/sources.list.d/google-chrome.list \
 && apt-get update && apt-get install -y --no-install-recommends google-chrome-stable \
 && rm -rf /var/lib/apt/lists/*

COPY chrome-policies.json /etc/opt/chrome/policies/managed/cua.json
COPY start.sh /usr/local/bin/start.sh

# ponytail: no sudo; the container itself is the sandbox
RUN useradd -m -u 1000 -s /bin/bash user \
 && mkdir -p /tmp/.X11-unix && chmod 1777 /tmp/.X11-unix \
 && mkdir -p /home/user/.agent/out /home/user/.agent/proc \
 && chown -R user:user /home/user && chmod +x /usr/local/bin/start.sh

ENV DISPLAY=:1 WIDTH=1280 HEIGHT=800
USER user
WORKDIR /home/user
EXPOSE 6080 9222
CMD ["/usr/local/bin/start.sh"]
