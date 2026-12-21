FROM node:24-alpine

RUN apk add --no-cache libwebp-tools

ENV NODE_ENV=production \
    PORT=3000 \
    DATA_DIR=/data \
    UPDATES_DIR=/updates \
    ILLUSTRATED_MEDIA_DIR=/media/illustrated

WORKDIR /app/server
COPY server/package.json ./
COPY server/src ./src
COPY data/projecao.sqlite /app/data/projecao.sqlite

RUN mkdir -p /data /updates /media/illustrated && chown node:node /data /updates /media/illustrated

USER node
VOLUME ["/data", "/updates", "/media/illustrated"]
EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/healthz').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "--disable-warning=ExperimentalWarning", "--max-old-space-size=64", "src/index.js"]
