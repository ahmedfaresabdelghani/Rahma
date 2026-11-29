/**
 * fake-redis.mjs - tiny in-memory imitation of the few @upstash/redis methods that
 * store-upstash.mjs uses (get / set / del / mget / scan). TESTS ONLY: it lets the
 * whole test-suite run against the real Redis store code without a network.
 */
export class FakeRedis {
  constructor() {
    this.data = new Map();
  }
  async get(key) {
    return this.data.has(key) ? this.data.get(key) : null;
  }
  async set(key, value) {
    if (typeof value !== "string") throw new Error("FakeRedis: values must be strings");
    if (value.length > 1_000_000) throw new Error("FakeRedis: value too large (Upstash free tier limit is ~1MB)");
    this.data.set(key, value);
    return "OK";
  }
  async del(key) {
    return this.data.delete(key) ? 1 : 0;
  }
  async mget(...keys) {
    return keys.map((k) => (this.data.has(k) ? this.data.get(k) : null));
  }
  /** Supports the glob subset we use: literal text with backslash escapes and a trailing "*". */
  async scan(cursor, { match = "*", count = 10 } = {}) {
    const re = new RegExp(
      "^" + match.replace(/\\(.)|\*|[.+^${}()|[\]]/g, (m, esc) => (esc ? esc.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") : m === "*" ? ".*" : "\\" + m)) + "$"
    );
    const all = [...this.data.keys()].filter((k) => re.test(k)).sort();
    const start = Number(cursor);
    const slice = all.slice(start, start + count);
    const next = start + count >= all.length ? "0" : String(start + count);
    return [next, slice];
  }
}
