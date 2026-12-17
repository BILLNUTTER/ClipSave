FROM node:22-slim

RUN apt-get update \
 && apt-get install -y --no-install-recommends ffmpeg ca-certificates \
 && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev

COPY server.js ./
COPY src ./src
COPY public ./public
COPY views ./views

ENV NODE_ENV=production \
    CLIPSAVE_HOME=/tmp/.clipsave

USER node
EXPOSE 3000
CMD ["node", "server.js"]
