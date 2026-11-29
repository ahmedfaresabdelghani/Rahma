/**
 * mock-store.mjs - in-memory stand-in for @netlify/blobs.
 * Used ONLY by the local dev server and the test-suite (never in production).
 * Implements just the methods api.mjs calls.
 */
export function createMockStore() {
  const data = new Map(); // key -> { value, metadata }

  const clone = (v) => (v instanceof ArrayBuffer ? v.slice(0) : v);

  return {
    async get(key, opts = {}) {
      const e = data.get(key);
      if (!e) return null;
      if (opts.type === "json") return JSON.parse(e.value);
      return e.value;
    },
    async getWithMetadata(key, opts = {}) {
      const e = data.get(key);
      if (!e) return null;
      return { data: opts.type === "json" ? JSON.parse(e.value) : clone(e.value), metadata: e.metadata || {} };
    },
    async set(key, value, opts = {}) {
      data.set(key, { value: clone(value), metadata: opts.metadata });
    },
    async setJSON(key, value) {
      data.set(key, { value: JSON.stringify(value) });
    },
    async delete(key) {
      data.delete(key);
    },
    list({ prefix = "", paginate = false } = {}) {
      const blobs = [...data.keys()].filter((k) => k.startsWith(prefix)).sort().map((key) => ({ key, etag: "x" }));
      if (!paginate) return Promise.resolve({ blobs, directories: [] });
      return (async function* () {
        yield { blobs, directories: [] };
      })();
    },
  };
}
