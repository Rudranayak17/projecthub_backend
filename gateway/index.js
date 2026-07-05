import express from 'express';
import cors from 'cors';
import httpProxy from 'http-proxy';
import { createServer } from 'http';

const PORT = Number(process.env.PORT || 8080);
const CORE_API_URL = process.env.CORE_API_URL || 'http://localhost:3001';
const CORS_ORIGIN = process.env.CORS_ORIGIN || 'http://localhost:5173';

const app = express();
const server = createServer(app);
const proxy = httpProxy.createProxyServer({ ws: true });

app.use(cors({ origin: CORS_ORIGIN, credentials: true }));

app.get('/health', (_req, res) => {
  res.json({ status: 'ok', service: 'api-gateway' });
});

app.use((req, res, next) => {
  if (!req.url.startsWith('/api')) return next();
  proxy.web(req, res, { target: CORE_API_URL, changeOrigin: true }, (err) => {
    res.status(502).json({ error: 'Core API unavailable', detail: err.message });
  });
});

server.on('upgrade', (req, socket, head) => {
  proxy.ws(req, socket, head, { target: CORE_API_URL });
});

server.listen(PORT, () => {
  console.log(`API Gateway running on http://localhost:${PORT}`);
});