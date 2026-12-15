/**
 * Serializes a value to JSON with object keys sorted alphabetically at every
 * nesting level. This produces deterministic output regardless of the
 * insertion order of object keys, which is important for prompt caching —
 * the cache key includes serialized tool call arguments verbatim, so
 * different key orderings for semantically identical objects would cause
 * cache misses.
 *
 * Arrays preserve element order. Primitives and null pass through unchanged.
 */
export function deterministicStringify(value: unknown): string {
  return JSON.stringify(sortKeys(value));
}

function sortKeys(value: unknown): unknown {
  if (value === null || value === undefined) {
    return value;
  }

  if (Array.isArray(value)) {
    return value.map(sortKeys);
  }

  if (typeof value === 'object') {
    // A null-prototype object keeps an own `__proto__` key as plain data
    // instead of invoking the `Object.prototype.__proto__` setter.
    const sorted: Record<string, unknown> = Object.create(null);
    const entries = Object.entries(value);
    // localeCompare returns 0 for canonically equivalent but distinct keys
    // (e.g. NFC vs NFD), so break ties by code unit to keep output stable.
    entries.sort(
      ([a], [b]) => a.localeCompare(b) || (a < b ? -1 : a > b ? 1 : 0),
    );
    for (const [key, val] of entries) {
      sorted[key] = sortKeys(val);
    }
    return sorted;
  }

  return value;
}
