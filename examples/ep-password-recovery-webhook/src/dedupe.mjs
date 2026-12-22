import crypto from "node:crypto";

export const DEDUPE_TTL_MS = 24 * 60 * 60 * 1000;
export const DEDUPE_MAX_ENTRIES = 1000;
export const PENDING_TTL_MS = 30 * 1000;

export function deliveryKey(otp) {
  return crypto.createHash("sha256").update(otp, "utf8").digest("hex");
}

export function createDedupe({
  ttlMs = DEDUPE_TTL_MS,
  pendingTtlMs = PENDING_TTL_MS,
  maxEntries = DEDUPE_MAX_ENTRIES,
  now = Date.now,
} = {}) {
  const done = new Map();
  const pending = new Map();
  let nextGeneration = 1;

  function prune(time) {
    for (const [key, expires] of done) {
      if (expires <= time) done.delete(key);
    }
    for (const [key, claim] of pending) {
      if (claim.expiresAt <= time) pending.delete(key);
    }
  }

  return {
    claim(key) {
      const time = now();
      prune(time);
      if (done.has(key)) return { status: "duplicate" };
      const current = pending.get(key);
      if (current && current.expiresAt > time) return { status: "pending" };
      const generation = nextGeneration;
      nextGeneration += 1;
      pending.set(key, { generation, expiresAt: time + pendingTtlMs });
      return { status: "fresh", generation };
    },
    commit(key, generation) {
      const current = pending.get(key);
      if (current && generation !== undefined && current.generation !== generation) {
        return;
      }
      pending.delete(key);
      done.set(key, now() + ttlMs);
      while (done.size > maxEntries) {
        const oldest = done.keys().next().value;
        done.delete(oldest);
      }
    },
    release(key, generation) {
      const current = pending.get(key);
      if (!current) return;
      if (generation !== undefined && current.generation !== generation) return;
      pending.delete(key);
    },
  };
}
