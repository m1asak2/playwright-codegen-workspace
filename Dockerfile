
FROM mcr.microsoft.com/playwright:v1.66.1-noble

ARG NOVNC_VERSION=1.6.0

ENV DEBIAN_FRONTEND=noninteractive \
  DISPLAY=:99 \
  HOME=/tmp/playwright-home \
  PLAYWRIGHT_BROWSERS_PATH=/ms-playwright \
  LANG=C.UTF-8 \
  LC_ALL=C.UTF-8 \
  SCREEN_WIDTH=1920 \
  SCREEN_HEIGHT=1080

RUN apt-get update && \
  apt-get install -y --no-install-recommends \
  tigervnc-standalone-server \
  tigervnc-common \
  websockify \
  fluxbox \
  supervisor \
  x11-utils \
  fonts-noto-cjk \
  feh \
  wmctrl \
  xclip \
  curl \
  ca-certificates && \
  rm -rf /var/lib/apt/lists/*

# noVNC
RUN mkdir -p /opt/novnc && \
  curl -fsSL \
  "https://github.com/novnc/noVNC/archive/refs/tags/v${NOVNC_VERSION}.tar.gz" \
  | tar -xz --strip-components=1 -C /opt/novnc

# Playwright
RUN npm install -g playwright@1.66.1

# OpenShift arbitrary UID
RUN mkdir -p /tmp/playwright-home && \
  chgrp -R 0 /tmp/playwright-home && \
  chmod -R g=u /tmp/playwright-home

COPY supervisord.conf /etc/supervisord.conf
COPY start-codegen.sh /usr/local/bin/start-codegen.sh

RUN chmod 755 /usr/local/bin/start-codegen.sh

RUN mkdir -p /tmp/playwright-home && \
  chgrp -R 0 /tmp/playwright-home && \
  chmod -R g=u /tmp/playwright-home && \
  mkdir -p /tmp/.X11-unix && \
  chown root:root /tmp/.X11-unix && \
  chmod 1777 /tmp/.X11-unix

COPY status-server.py /usr/local/bin/status-server.py

COPY playwright-gate.cjs /usr/local/bin/playwright-gate.cjs

EXPOSE 6080 6081 3000

USER 1000:0

CMD ["supervisord", "-n", "-c", "/etc/supervisord.conf"]
