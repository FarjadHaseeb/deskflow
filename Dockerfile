# One image is used for the API and both consumers; only the command differs.
FROM node:22.12.0-bookworm-slim
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY src ./src
COPY scripts ./scripts
COPY public ./public
USER node
CMD ["node", "src/server.js"]
