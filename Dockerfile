FROM node:24.24.0-bookworm-slim@sha256:115c0283a4266dd3efe6c0cd3841738842d8fd66fb8b4fd2eebbaee2ff7d27b8
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts --no-audit --no-fund
COPY tsconfig.json biome.json nightops.json fleet-contracts.json ./
COPY examples ./examples
COPY lab ./lab
COPY src ./src
COPY tests ./tests
COPY runs/external-01/repair.json runs/external-01/sonar.json runs/external-01/events.json ./runs/external-01/
USER node
ENV HOME=/tmp
ARG REVISION
ENV NIGHTOPS_IMAGE_SHA=$REVISION
