# DeskAuto's local Browser Use: headless Chromium per session, and the browser-use agent
# (https://github.com/browser-use/browser-use, MIT) run on demand against it. Built by DeskAuto on first use.
FROM python:3.12-slim-bookworm
RUN apt-get update && apt-get install -y --no-install-recommends chromium fonts-liberation fonts-noto-color-emoji \
    && rm -rf /var/lib/apt/lists/*
# Pinned exactly: browser-use's releases change its API.
RUN pip install --no-cache-dir 'browser-use==1.0.12'
# No usage reporting, no update checks, no sign-in prompts.
ENV ANONYMIZED_TELEMETRY=false BROWSER_USE_NO_UPDATE_CHECK=1 BROWSER_USE_AUTO_LOGIN=false BROWSER_USE_SETUP_LOGGING=false \
    PYTHONUNBUFFERED=1 PYDANTIC_AI_NO_BANNER=1
COPY server.py run.py /app/
RUN useradd -m bu
USER bu
WORKDIR /home/bu
EXPOSE 8000 9300-9319
CMD ["python", "/app/server.py"]
