import { WebSocketServer, WebSocket } from 'ws';
import type { Server } from 'http';
import jwt from 'jsonwebtoken';
import { createClient, type RedisClientType } from 'redis';
import { config } from './config.js';

interface WSClient extends WebSocket {
  userId?: string;
  rooms?: Set<string>;
  isAlive?: boolean;
}

export async function attachWebSocket(server: Server) {
  const wss = new WebSocketServer({ server, path: '/ws' });
  const redis = createClient({ url: config.redisUrl });
  const subscriber = createClient({ url: config.redisUrl });

  redis.on('error', (err) => console.error('Redis WS error:', err));
  subscriber.on('error', (err) => console.error('Redis sub error:', err));
  await redis.connect();
  await subscriber.connect();

  const rooms = new Map<string, Set<WSClient>>();

  function addToRoom(room: string, client: WSClient) {
    if (!rooms.has(room)) rooms.set(room, new Set());
    rooms.get(room)!.add(client);
    if (!client.rooms) client.rooms = new Set();
    client.rooms.add(room);
  }

  function broadcast(room: string, payload: string, exclude?: WSClient) {
    const clients = rooms.get(room);
    if (!clients) return;
    for (const client of clients) {
      if (exclude && client === exclude) continue;
      if (client.readyState === WebSocket.OPEN) {
        client.send(payload);
      }
    }
  }

  await subscriber.pSubscribe('chat:*', (message, channel) => {
    broadcast(channel, message);
  });

  wss.on('connection', (ws: WSClient, req) => {
    const url = new URL(req.url || '', `http://${req.headers.host}`);
    const token = url.searchParams.get('token') || req.headers.authorization?.replace('Bearer ', '');

    if (!token) {
      ws.close(4001, 'Unauthorized');
      return;
    }

    try {
      const payload = jwt.verify(token, config.jwtSecret) as { sub: string };
      ws.userId = payload.sub;
      ws.isAlive = true;
      ws.send(JSON.stringify({ type: 'connected', user_id: ws.userId }));
    } catch {
      ws.close(4001, 'Invalid token');
      return;
    }

    ws.on('pong', () => {
      ws.isAlive = true;
    });

    ws.on('message', (data) => {
      try {
        const msg = JSON.parse(data.toString());
        if (msg.type === 'join' && msg.conversation_id) {
          addToRoom(`chat:${msg.conversation_id}`, ws);
        }
        if (msg.type === 'typing' && msg.conversation_id && ws.userId) {
          const payload = JSON.stringify({
            type: 'typing',
            conversation_id: msg.conversation_id,
            user_id: ws.userId,
          });
          broadcast(`chat:${msg.conversation_id}`, payload, ws);
        }
      } catch {
        // ignore malformed
      }
    });

    ws.on('close', () => {
      if (ws.rooms) {
        for (const room of ws.rooms) {
          rooms.get(room)?.delete(ws);
        }
      }
    });
  });

  const interval = setInterval(() => {
    for (const ws of wss.clients) {
      const client = ws as WSClient;
      if (!client.isAlive) {
        client.terminate();
        continue;
      }
      client.isAlive = false;
      client.ping();
    }
  }, 30000);

  wss.on('close', () => clearInterval(interval));

  console.log('WebSocket server attached at /ws');
}