# The HTTP API, serving the web pages built for a server: at /, with the Lab switched on.
FROM node:26-slim
WORKDIR /app
COPY package.json package-lock.json ./
COPY web/package.json web/
COPY api/package.json api/
COPY e2e/package.json e2e/
RUN npm ci --workspace web --workspace api
COPY web web
COPY api api
COPY engine/proto engine/proto
COPY fixtures fixtures
RUN VITE_BASE=/ VITE_API=1 npm run build -w web
ENV HOST=0.0.0.0 PORT=8787
EXPOSE 8787
CMD ["node", "api/src/main.ts"]
