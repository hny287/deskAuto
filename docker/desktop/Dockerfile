# cua-desktop: one full Ubuntu desktop per agent session.
# Ubuntu 24.04 LTS with the standard Ubuntu GNOME session (dock, Yaru theme, Files, Settings),
# everyday apps, and developer tools. Display :1 is TigerVNC's Xvnc at 1920x1080.
FROM ubuntu:24.04
ARG DEBIAN_FRONTEND=noninteractive

# The Ubuntu desktop without snapd (snaps need systemd, which a container does not run) and
# without the first-login wizard. Recommends stay off so nothing pulls snaps back in.
RUN apt-get update && apt-get install -y --no-install-recommends \
      ubuntu-session gnome-shell gnome-session gnome-settings-daemon mutter \
      gnome-shell-extension-ubuntu-dock gnome-shell-extension-appindicator gnome-shell-extension-desktop-icons-ng \
      yaru-theme-gtk yaru-theme-icon yaru-theme-gnome-shell yaru-theme-sound adwaita-icon-theme ubuntu-wallpapers \
      nautilus gnome-terminal gnome-control-center gnome-text-editor evince eog gnome-calculator file-roller \
      gnome-system-monitor gnome-screenshot gnome-disk-utility \
      libreoffice-writer libreoffice-calc libreoffice-impress libreoffice-gtk3 libreoffice-style-yaru \
      fonts-ubuntu fonts-liberation fonts-dejavu fonts-noto-core fonts-noto-color-emoji \
      dbus dbus-x11 at-spi2-core xdg-utils xdg-user-dirs locales \
      tigervnc-standalone-server tigervnc-tools novnc websockify socat \
      xdotool scrot imagemagick x11-xserver-utils \
      ca-certificates curl wget gnupg git unzip zip jq nano vim less htop \
      python3 python3-pip python3-venv \
 && curl -fsSL https://dl.google.com/linux/linux_signing_key.pub | gpg --dearmor -o /usr/share/keyrings/google.gpg \
 && echo "deb [arch=amd64 signed-by=/usr/share/keyrings/google.gpg] http://dl.google.com/linux/chrome/deb/ stable main" > /etc/apt/sources.list.d/google-chrome.list \
 && apt-get update && apt-get install -y --no-install-recommends google-chrome-stable \
 && locale-gen en_US.UTF-8 \
 && rm -rf /var/lib/apt/lists/*

# Desktop defaults: no lock screen or screensaver, no welcome tour, no animations (cleaner screenshots),
# Chrome first in the dock. Compiled into the system schemas, so every new home gets them.
COPY 90-cua.gschema.override /usr/share/glib-2.0/schemas/
RUN glib-compile-schemas /usr/share/glib-2.0/schemas/

COPY chrome-policies.json /etc/opt/chrome/policies/managed/cua.json
COPY cua-system-bus.conf /etc/dbus-1/cua-system-bus.conf
COPY start.sh /usr/local/bin/start.sh

# ponytail: no sudo; the container itself is the sandbox
RUN userdel -r ubuntu 2>/dev/null; useradd -m -u 1000 -s /bin/bash user \
 && mkdir -p /tmp/.X11-unix /tmp/.ICE-unix && chmod 1777 /tmp/.X11-unix /tmp/.ICE-unix \
 && mkdir -p /home/user/.agent/out /home/user/.agent/proc \
 && chown -R user:user /home/user && chmod +x /usr/local/bin/start.sh

ENV DISPLAY=:1 WIDTH=1920 HEIGHT=1080 LANG=en_US.UTF-8 \
    XDG_SESSION_TYPE=x11 XDG_CURRENT_DESKTOP=ubuntu:GNOME GNOME_SHELL_SESSION_MODE=ubuntu XDG_RUNTIME_DIR=/tmp/runtime-user \
    DBUS_SYSTEM_BUS_ADDRESS=unix:path=/tmp/dbus-system
USER user
WORKDIR /home/user
EXPOSE 6080 9222
CMD ["/usr/local/bin/start.sh"]
