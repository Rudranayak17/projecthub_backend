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

  const relayRedisMessage = (message: string, channel: string) => {
    broadcast(channel, message);
  };

  await subscriber.pSubscribe('chat:*', relayRedisMessage);
  await subscriber.pSubscribe('user:*', relayRedisMessage);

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
      addToRoom(`user:${ws.userId}`, ws);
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
        if (msg.type === 'join' && msg.conversation_id && ws.userId) {
          const room = `chat:${msg.conversation_id}`;
          addToRoom(room, ws);

          broadcast(
            room,
            JSON.stringify({
              type: 'presence',
              conversation_id: msg.conversation_id,
              user_id: ws.userId,
              online: true,
            }),
            ws,
          );

          const clients = rooms.get(room);
          if (clients) {
            for (const client of clients) {
              if (client === ws || !client.userId || client.readyState !== WebSocket.OPEN) continue;
              ws.send(
                JSON.stringify({
                  type: 'presence',
                  conversation_id: msg.conversation_id,
                  user_id: client.userId,
                  online: true,
                }),
              );
            }
          }
        }
        if (msg.type === 'typing' && msg.conversation_id && ws.userId) {
          const payload = JSON.stringify({
            type: 'typing',
            conversation_id: msg.conversation_id,
            user_id: ws.userId,
            is_typing: msg.is_typing !== false,
          });
          broadcast(`chat:${msg.conversation_id}`, payload, ws);
        }

        if (msg.type === 'message_delivered' && msg.message_id && msg.conversation_id && msg.sender_id && ws.userId) {
          if (msg.sender_id === ws.userId) return;
          const payload = JSON.stringify({
            type: 'message_status',
            message_id: msg.message_id,
            conversation_id: msg.conversation_id,
            status: 'delivered',
          });
          broadcast(`user:${msg.sender_id}`, payload);
          broadcast(`chat:${msg.conversation_id}`, payload);
        }

        const callTypes = [
          'call_invite',
          'call_accept',
          'call_reject',
          'call_end',
          'call_offer',
          'call_answer',
          'call_ice',
          'call_video_on',
          'call_screen_share',
          'call_peer_joined',
        ];
        if (callTypes.includes(msg.type) && msg.conversation_id && ws.userId) {
          const payload = JSON.stringify({
            ...msg,
            from_user_id: ws.userId,
          });

          const fanout = new Set<string>();
          if (msg.to_user_id && msg.to_user_id !== ws.userId) {
            fanout.add(msg.to_user_id);
          }

          const roster = msg.all_participant_ids || msg.participant_ids;
          if (Array.isArray(roster)) {
            for (const pid of roster) {
              if (pid && pid !== ws.userId) fanout.add(pid);
            }
          }

          if (fanout.size > 0) {
            for (const pid of fanout) {
              broadcast(`user:${pid}`, payload, ws);
            }
          } else {
            broadcast(`chat:${msg.conversation_id}`, payload, ws);
          }
        }
      } catch {
        // ignore malformed
      }
    });

    ws.on('close', () => {
      if (ws.rooms) {
        for (const room of ws.rooms) {
          if (room.startsWith('chat:') && ws.userId) {
            broadcast(
              room,
              JSON.stringify({
                type: 'presence',
                conversation_id: room.slice(5),
                user_id: ws.userId,
                online: false,
              }),
            );
          }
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