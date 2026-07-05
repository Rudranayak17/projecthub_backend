import { createClient, type RedisClientType } from 'redis';
import { config } from '../config.js';

let client: RedisClientType | null = null;

export async function getRedis(): Promise<RedisClientType> {
  if (!client) {
    client = createClient({ url: config.redisUrl });
    client.on('error', (err) => console.error('Redis error:', err));
    await client.connect();
  }
  return client;
}

export async function publishChatEvent(channel: string, payload: unknown) {
  const redis = await getRedis();
  await redis.publish(channel, JSON.stringify(payload));
}