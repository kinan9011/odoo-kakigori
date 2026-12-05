# Odoo 19.0 + headless Chrome and websocket-client, so HOOT tests (kakigori_theme/tests/test_js.py) really run.
FROM odoo:19.0
USER root
RUN apt-get update \
 && apt-get install -y --no-install-recommends ca-certificates curl python3-websocket \
 && curl -fsSL -o /tmp/chrome.deb https://dl.google.com/linux/direct/google-chrome-stable_current_amd64.deb \
 && apt-get install -y --no-install-recommends /tmp/chrome.deb \
 && rm -f /tmp/chrome.deb \
 && rm -rf /var/lib/apt/lists/*
USER odoo
