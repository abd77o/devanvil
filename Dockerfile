FROM node:20-alpine AS builder
WORKDIR /app
COPY package.json package-lock.json tsconfig.json ./
RUN npm ci
COPY scripts ./scripts
COPY src ./src
RUN npm run build

FROM node:20-alpine AS runtime
WORKDIR /app
ENV NODE_ENV=production
COPY package.json ./
COPY --from=builder /app/dist ./dist
COPY LICENSE README.md ./

USER node
EXPOSE 4321

# Security note: container binds 0.0.0.0 so Docker port-forwarding works.
# Publish ONLY to loopback on your host:  docker run -p 127.0.0.1:4321:4321 ...
# If exposing on a shared network/LAN, set: -e DEVANVIL_AUTH_TOKEN=<strong-random-token>
HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:4321/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

ENTRYPOINT ["node", "dist/cli.js"]
CMD ["serve", "--host", "0.0.0.0", "--port", "4321"]
