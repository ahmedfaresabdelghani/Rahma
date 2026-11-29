/**
 * store-upstash.mjs - key/value store for Vercel, backed by Upstash Redis.
 * (Upstash is installed from the Vercel dashboard: Storage -> Marketplace -> Upstash Redis.
 *  It injects KV_REST_API_URL / KV_REST_API_TOKEN, or UPSTASH_REDIS_REST_URL / _TOKEN.)
 *
 * Implements exactly the store interface used by handler.mjs.
 *
 * Notes
 *  - Every key is namespaced with "rahma:" so the database can be shared with other apps.
 *  - Values are stored as plain strings (we do our own JSON handling:
 *    automaticDeserialization is disabled so a value never changes type on the way back).
 *  - Images (binary) are stored as  "bin:" + JSON {m: metadata, b: base64}.
 *  - Keys are listed with SCAN (never KEYS), in pages.
 */
import { Redis } from "@upstash/redis";

const PREFIX = "rahma:";

/** Build the Redis client from environment variables (credentials never appear in code). */
export function redisFromEnv(env = process.env) {
  const url = env.UPSTASH_REDIS_REST_URL || env.KV_REST_API_URL;
  const token = env.UPSTASH_REDIS_REST_TOKEN || env.KV_REST_API_TOKEN;
  if (!url || !token) throw new Error("Redis is not configured: set UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN (or KV_REST_API_URL / KV_REST_API_TOKEN)");
  return new Redis({ url, token, automaticDeserialization: false });
}

const escapeGlob = (s) => s.replace(/[\\*?[\]]/g, "\\$&");
const isBinary = (v) => v instanceof ArrayBuffer || ArrayBuffer.isView(v);
const toArrayBuffer = (buf) => buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);

export function createRedisStore(redis) {
  const k = (key) => PREFIX + key;

  return {
    async get(key, opts = {}) {
      const raw = await redis.get(k(key));
      if (raw == null) return null;
      return opts.type === "json" ? JSON.parse(raw) : raw;
    },

    async getWithMetadata(key, opts = {}) {
      const raw = await redis.get(k(key));
      if (raw == null) return null;
      if (typeof raw === "string" && raw.startsWith("bin:")) {
        const o = JSON.parse(raw.slice(4));
        return { data: toArrayBuffer(Buffer.from(o.b, "base64")), metadata: o.m || {} };
      }
      return { data: opts.type === "json" ? JSON.parse(raw) : raw, metadata: {} };
    },

    async set(key, value, opts = {}) {
      if (isBinary(value)) {
        const buf = value instanceof ArrayBuffer ? Buffer.from(value) : Buffer.from(value.buffer, value.byteOffset, value.byteLength);
        await redis.set(k(key), "bin:" + JSON.stringify({ m: opts.metadata || {}, b: buf.toString("base64") }));
      } else {
        await redis.set(k(key), String(value));
      }
    },

    async setJSON(key, value) {
      await redis.set(k(key), JSON.stringify(value));
    },

    async delete(key) {
      await redis.del(k(key));
    },

    /** Several JSON values at once (one round trip per 100 keys instead of one per key). */
    async getMany(keys) {
      const out = [];
      for (let i = 0; i < keys.length; i += 100) {
        const vals = await redis.mget(...keys.slice(i, i + 100).map(k));
        for (const v of vals) out.push(v == null ? null : JSON.parse(v));
      }
      return out;
    },

    list({ prefix = "" } = {}) {
      const match = escapeGlob(PREFIX + prefix) + "*";
      return (async function* () {
        let cursor = "0";
        do {
          const [next, keys] = await redis.scan(cursor, { match, count: 1000 });
          cursor = String(next);
          if (keys.length) yield { blobs: keys.map((key) => ({ key: key.slice(PREFIX.length) })), directories: [] };
        } while (cursor !== "0");
      })();
    },
  };
}
