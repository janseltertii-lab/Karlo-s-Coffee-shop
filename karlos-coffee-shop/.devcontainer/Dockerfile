FROM mcr.microsoft.com/devcontainers/javascript-node:1-22-bookworm
RUN apt-get update \
    && apt-get install -y --no-install-recommends gnucobol \
    && apt-get clean \
    && rm -rf /var/lib/apt/lists/*
