FROM node:24-alpine
WORKDIR /app
COPY package.json server.js ./
COPY lib ./lib
RUN mkdir /data && chown node:node /data
USER node
ENV NODE_ENV=production HOST=0.0.0.0 PORT=8300 DB_PATH=/data/zoo-remote.db
VOLUME /data
EXPOSE 8300
HEALTHCHECK --interval=30s --timeout=3s CMD wget -q -O /dev/null http://127.0.0.1:8300/healthz || exit 1
CMD ["node", "server.js"]
