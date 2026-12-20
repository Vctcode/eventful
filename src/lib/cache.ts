import Redis from 'ioredis';
import { env } from '../config/env';

// Redis if REDIS_URL is set, otherwise an in-memory map (dev/tests).
export interface CacheStore {
  get(key: string): Promise<string | null>;
  set(key: string, value: string, ttlSeconds: number): Promise<void>;
  del(key: string): Promise<void>;
  delByPrefix(prefix: string): Promise<void>;
}

export class MemoryCache implements CacheStore {
  private store = new Map<string, { value: string; expiresAt: number }>();
  async get(key: string) {
    const hit = this.store.get(key);
    if (!hit) return null;
    if (Date.now() > hit.expiresAt) {
      this.store.delete(key);
      return null;
    }
    return hit.value;
  }
  async set(key: string, value: string, ttlSeconds: number) {
    this.store.set(key, { value, expiresAt: Date.now() + ttlSeconds * 1000 });
  }
  async del(key: string) {
    this.store.delete(key);
  }
  async delByPrefix(prefix: string) {
    for (const k of this.store.keys()) if (k.startsWith(prefix)) this.store.delete(k);
  }
}

export class RedisCache implements CacheStore {
  constructor(private client: Redis) {}
  async get(key: string) {
    return this.client.get(key);
  }
  async set(key: string, value: string, ttlSeconds: number) {
    await this.client.set(key, value, 'EX', ttlSeconds);
  }
  async del(key: string) {
    await this.client.del(key);
  }
  async delByPrefix(prefix: string) {
    let cursor = '0';
    do {
      const [next, keys] = await this.client.scan(cursor, 'MATCH', `${prefix}*`, 'COUNT', 200);
      cursor = next;
      if (keys.length) await this.client.del(...keys);
    } while (cursor !== '0');
  }
}

let store: CacheStore | null = null;
export let redisClient: Redis | null = null;

export function getCache(): CacheStore {
  if (store) return store;
  if (env.redisUrl) {
    redisClient = new Redis(env.redisUrl, { maxRetriesPerRequest: 2, lazyConnect: false });
    redisClient.on('error', (e) => console.error('[redis]', e.message));
    store = new RedisCache(redisClient);
  } else {
    store = new MemoryCache();
  }
  return store;
}

export function setCache(custom: CacheStore) {
  store = custom;
}

export async function cached<T>(key: string, fn: () => Promise<T>, ttl = env.cacheTtl): Promise<T> {
  const cache = getCache();
  try {
    const hit = await cache.get(key);
    if (hit !== null) return JSON.parse(hit) as T;
  } catch {
    // a cache error shouldn't break the request
  }
  const value = await fn();
  try {
    await cache.set(key, JSON.stringify(value), ttl);
  } catch {
    // ignore
  }
  return value;
}

export const cacheKeys = {
  event: (id: string) => `event:${id}`,
  eventsList: (query: string) => `events:list:${query}`,
  eventsListPrefix: 'events:list:',
  creatorAnalytics: (creatorId: string) => `analytics:creator:${creatorId}`,
  eventAnalytics: (eventId: string) => `analytics:event:${eventId}`,
  analyticsPrefix: 'analytics:',
};

export async function invalidateEvent(eventId: string, creatorId?: string) {
  const c = getCache();
  await Promise.all([
    c.del(cacheKeys.event(eventId)),
    c.delByPrefix(cacheKeys.eventsListPrefix),
    c.del(cacheKeys.eventAnalytics(eventId)),
    creatorId ? c.del(cacheKeys.creatorAnalytics(creatorId)) : Promise.resolve(),
  ]);
}
