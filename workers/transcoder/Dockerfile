# Always On transcoder. Runs anywhere with Docker: a VPS, Fly.io, Railway,
# or a Raspberry Pi 5 (arm64; software x264, so expect slower than real time).
FROM node:22-slim AS build
WORKDIR /app
COPY package.json tsconfig.json ./
RUN npm install --no-audit --no-fund
COPY src ./src
RUN npx tsc -p tsconfig.json

FROM node:22-slim
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg ca-certificates fonts-dejavu-core \
  && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY --from=build /app/dist ./dist
COPY package.json ./
USER node
ENV NODE_ENV=production WORK_DIR=/tmp/ao-transcode
CMD ["node", "dist/worker.js"]
