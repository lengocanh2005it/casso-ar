// Deterministic PRNG so a run index selects the same scripted variant for the
// same seed (the whole point of a reproducible eval).
export function seedFromString(value: string): number {
  let hash = 0x811c9dc5;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

// Mulberry32: small, fast, good enough for picking variants.
export function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function seededShuffle<T>(items: readonly T[], rng: () => number): T[] {
  const copy = [...items];
  for (let index = copy.length - 1; index > 0; index -= 1) {
    const swapWith = Math.floor(rng() * (index + 1));
    [copy[index], copy[swapWith]] = [copy[swapWith], copy[index]];
  }
  return copy;
}

// Draws one item per call, with replacement, honouring optional weights.
// With replacement is the point: k runs can repeat a variant (so pass^k can
// differ from pass@1) instead of always covering each variant exactly once.
export function seededPick<T extends object>(
  items: readonly T[],
  rng: () => number,
): T {
  if (items.length === 0) throw new Error('seededPick needs at least one item');
  const weights = items.map((item) =>
    Math.max(
      'weight' in item && typeof item.weight === 'number' ? item.weight : 1,
      0,
    ),
  );
  const total = weights.reduce((sum, weight) => sum + weight, 0);
  if (total <= 0) return items[Math.floor(rng() * items.length)];
  let draw = rng() * total;
  for (let index = 0; index < items.length; index += 1) {
    draw -= weights[index];
    if (draw < 0) return items[index];
  }
  return items[items.length - 1];
}
