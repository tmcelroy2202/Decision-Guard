FROM node:22-alpine AS plugin

WORKDIR /plugin
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts
COPY config.js context.js decision-client.js evidence.js index.js questions.js review.js tool-data.js tui.js ./

FROM python:3.12-slim AS mock

WORKDIR /app
COPY mock-requirements.txt ./
RUN pip install --no-cache-dir -r mock-requirements.txt
COPY mock_model.py mock_proxy.py ./

FROM ghcr.io/anomalyco/opencode:2.3.0

RUN apk add --no-cache ca-certificates curl git

COPY --from=plugin /plugin /opt/decision-guard

WORKDIR /workspace
ENTRYPOINT ["opencode"]
