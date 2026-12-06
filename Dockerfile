# SOCIAL MANAGER — imagem de produção (Next.js standalone não é usado: o app precisa de FFmpeg, espeak-ng e disco persistente).
FROM node:22-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg espeak-ng fonts-dejavu-core ca-certificates \
 && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
RUN npm run build
ENV NODE_ENV=production PORT=3000 HOSTNAME=0.0.0.0 \
    DB_FILE=/data/studio.db MEDIA_DIR=/data/media
# Monte um VOLUME persistente em /data (banco SQLite + vídeos). Sem volume, tudo some a cada deploy.
VOLUME ["/data"]
EXPOSE 3000
CMD ["npm", "start"]
