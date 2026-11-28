/**
 * Small in-memory TTL cache with bounded size, LRU eviction and
 * in-flight request coalescing to avoid upstream cache stampedes.
 */
class TtlCache {
  constructor(defaultTtlMs = 10 * 60 * 1000, maxItems = 500, now = () => Date.now()) {
    this.defaultTtlMs = defaultTtlMs;
    this.maxItems = maxItems;
    this.now = now;
    this.cache = new Map();
    this.inFlight = new Map();
  }

  get(key) {
    const entry = this.cache.get(key);
    if (!entry) return null;
    if (this.now() >= entry.expiry) {
      this.cache.delete(key);
      return null;
    }
    // Refresh insertion order so the least-recently-used entry is evicted first.
    this.cache.delete(key);
    this.cache.set(key, entry);
    return entry.value;
  }

  set(key, value, customTtlMs) {
    if (this.cache.has(key)) this.cache.delete(key);
    while (this.cache.size >= this.maxItems) {
      const oldestKey = this.cache.keys().next().value;
      if (oldestKey === undefined) break;
      this.cache.delete(oldestKey);
    }
    const ttl = Number.isFinite(customTtlMs) && customTtlMs > 0 ? customTtlMs : this.defaultTtlMs;
    this.cache.set(key, { value, expiry: this.now() + ttl });
    return value;
  }

  delete(key) {
    this.cache.delete(key);
  }

  clear() {
    this.cache.clear();
    this.inFlight.clear();
  }

  get size() {
    return this.cache.size;
  }

  /**
   * Returns { value, cached } and ensures only one concurrent loader runs per key.
   * Rejected loads are removed from the in-flight map so the next request may retry.
   */
  async getOrLoad(key, loader, customTtlMs) {
    const cached = this.get(key);
    if (cached !== null) return { value: cached, cached: true };

    if (this.inFlight.has(key)) {
      // The joiner awaited the same upstream load; it did not read the cache.
      return { value: await this.inFlight.get(key), cached: false, coalesced: true };
    }

    const pending = Promise.resolve()
      .then(loader)
      .then((value) => {
        if (value !== null && value !== undefined) this.set(key, value, customTtlMs);
        return value;
      })
      .finally(() => this.inFlight.delete(key));

    this.inFlight.set(key, pending);
    return { value: await pending, cached: false };
  }
}

module.exports = TtlCache;
