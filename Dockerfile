FROM node:26-bookworm-slim AS build
WORKDIR /src
COPY package.json package-lock.json tsconfig.json ./
COPY packages packages
COPY apps apps
COPY examples examples
COPY scripts scripts
RUN --mount=type=secret,id=proxy_ca if [ -f /run/secrets/proxy_ca ]; then export NODE_EXTRA_CA_CERTS=/run/secrets/proxy_ca; fi; npm ci --no-audit --no-fund && npm run build

FROM node:26-bookworm-slim
WORKDIR /opt/collector
ENV NODE_ENV=production VIGLA_DATA=/data PORT=3000
RUN mkdir /data && chown node:node /data && chmod 700 /data
COPY --from=build /src/apps/collector/dist/index.js ./index.mjs
COPY --chmod=755 scripts/vigla /usr/local/bin/vigla
COPY --chmod=644 scripts/first-alert.mjs ./first-alert.mjs
COPY --from=build /src/packages/node/dist/index.js ./recorder.mjs
USER node
VOLUME ["/data"]
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=5s CMD ["node","-e","fetch('http://127.0.0.1:3000/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"]
CMD ["vigla","serve"]
