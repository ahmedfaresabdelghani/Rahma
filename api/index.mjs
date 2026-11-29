/**
 * Vercel entry point. One function serves every /api/* route
 * (the catch-all file name [...path] makes Vercel route all /api/... URLs here).
 * All logic lives in server/handler.mjs; this file only wires the store.
 */
import { createHandler } from "../server/handler.mjs";
import { createRedisStore, redisFromEnv } from "../server/store-upstash.mjs";

const handler = createHandler(() => createRedisStore(redisFromEnv()));

export default {
  fetch(request) {
    return handler(request, {});
  },
};
