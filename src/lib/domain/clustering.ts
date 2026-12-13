/**
 * Groups voters by how similarly they rated presentations.
 *
 * Each voter becomes a vector with one entry per presentation: their score for
 * it minus their own average, so a generous and a strict voter who rank things
 * the same way look alike. Unrated presentations count as 0 (neutral). Vectors
 * are scaled to unit length, which makes Euclidean k-means equivalent to
 * clustering by cosine similarity. The number of clusters is the one with the
 * best silhouette score.
 */

export type Rating = { userId: number; presentationId: number; score: number };

export type Cluster = {
  /** Voter ids in this cluster. */
  members: number[];
};

export type Clustering = {
  clusters: Cluster[];
  /** Mean silhouette in [-1, 1]; higher means better separated clusters. */
  silhouette: number;
  /** Voters left out for lack of signal (see `MIN_RATED`). */
  excluded: number;
};

/** A voter needs this many rated presentations to be placed in a cluster. */
export const MIN_RATED = 3;
export const MIN_VOTERS = 6;
export const MAX_CLUSTERS = 6;
/** Fewer voters than this per cluster is noise rather than a profile. */
export const MIN_CLUSTER_SIZE = 3;

type Vector = Float64Array;

/** Deterministic PRNG, so a page reload shows the same clusters. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function sqDist(a: Vector, b: Vector): number {
  let sum = 0;
  for (let i = 0; i < a.length; i++) {
    const d = a[i]! - b[i]!;
    sum += d * d;
  }
  return sum;
}

/** Centred, unit-length vectors; voters without signal are dropped. */
export function buildVectors(ratings: readonly Rating[]): {
  userIds: number[];
  vectors: Vector[];
  excluded: number;
} {
  const byUser = new Map<number, Map<number, number>>();
  for (const { userId, presentationId, score } of ratings) {
    const own = byUser.get(userId) ?? new Map<number, number>();
    own.set(presentationId, score);
    byUser.set(userId, own);
  }

  // A presentation rated by one voter cannot relate two voters.
  const raters = new Map<number, number>();
  for (const own of byUser.values())
    for (const id of own.keys()) raters.set(id, (raters.get(id) ?? 0) + 1);
  const dims = [...raters]
    .filter(([, n]) => n >= 2)
    .map(([id]) => id)
    .sort((a, b) => a - b);
  const dimIndex = new Map(dims.map((id, i) => [id, i]));

  const userIds: number[] = [];
  const vectors: Vector[] = [];
  let excluded = 0;
  for (const [userId, own] of [...byUser].sort((a, b) => a[0] - b[0])) {
    const shared = [...own].filter(([id]) => dimIndex.has(id));
    if (shared.length < MIN_RATED) {
      excluded++;
      continue;
    }
    const mean = shared.reduce((s, [, v]) => s + v, 0) / shared.length;
    const vector = new Float64Array(dims.length);
    for (const [id, v] of shared) vector[dimIndex.get(id)!] = v - mean;
    const norm = Math.hypot(...vector);
    if (norm === 0) {
      excluded++; // rated everything the same: no preference to profile
      continue;
    }
    for (let i = 0; i < vector.length; i++) vector[i]! /= norm;
    userIds.push(userId);
    vectors.push(vector);
  }
  return { userIds, vectors, excluded };
}

function kmeans(
  vectors: readonly Vector[],
  k: number,
  rand: () => number,
): { labels: number[]; inertia: number } {
  const n = vectors.length;
  const dim = vectors[0]!.length;

  // k-means++ seeding.
  const centroids: Vector[] = [vectors[Math.floor(rand() * n)]!.slice()];
  while (centroids.length < k) {
    const d = vectors.map((v) =>
      Math.min(...centroids.map((c) => sqDist(v, c))),
    );
    const total = d.reduce((s, x) => s + x, 0);
    let pick = n - 1;
    if (total > 0) {
      let r = rand() * total;
      for (let i = 0; i < n; i++) {
        r -= d[i]!;
        if (r <= 0) {
          pick = i;
          break;
        }
      }
    }
    centroids.push(vectors[pick]!.slice());
  }

  let labels = new Array<number>(n).fill(-1);
  for (let iter = 0; iter < 100; iter++) {
    const next = vectors.map((v) => {
      let best = 0;
      let bestD = Infinity;
      centroids.forEach((c, i) => {
        const d = sqDist(v, c);
        if (d < bestD) {
          bestD = d;
          best = i;
        }
      });
      return best;
    });
    const changed = next.some((l, i) => l !== labels[i]);
    labels = next;
    if (!changed) break;

    const sums = centroids.map(() => new Float64Array(dim));
    const sizes = new Array<number>(k).fill(0);
    vectors.forEach((v, i) => {
      const l = labels[i]!;
      sizes[l]!++;
      for (let j = 0; j < dim; j++) sums[l]![j]! += v[j]!;
    });
    centroids.forEach((c, i) => {
      if (sizes[i] === 0) return; // keep an emptied centroid where it was
      for (let j = 0; j < dim; j++) c[j] = sums[i]![j]! / sizes[i]!;
    });
  }

  const inertia = vectors.reduce(
    (s, v, i) => s + sqDist(v, centroids[labels[i]!]!),
    0,
  );
  return { labels, inertia };
}

/** Mean silhouette over all points, using Euclidean distance. */
export function silhouette(
  vectors: readonly Vector[],
  labels: readonly number[],
  k: number,
): number {
  const n = vectors.length;
  const dist = (i: number, j: number) =>
    Math.sqrt(sqDist(vectors[i]!, vectors[j]!));
  let total = 0;
  for (let i = 0; i < n; i++) {
    const sums = new Array<number>(k).fill(0);
    const sizes = new Array<number>(k).fill(0);
    for (let j = 0; j < n; j++) {
      if (j === i) continue;
      sums[labels[j]!]! += dist(i, j);
      sizes[labels[j]!]!++;
    }
    const own = labels[i]!;
    if (sizes[own] === 0) continue; // singleton: silhouette 0
    const a = sums[own]! / sizes[own]!;
    let b = Infinity;
    for (let c = 0; c < k; c++)
      if (c !== own && sizes[c]! > 0) b = Math.min(b, sums[c]! / sizes[c]!);
    if (b === Infinity) continue;
    total += (b - a) / Math.max(a, b);
  }
  return total / n;
}

export function clusterVoters(
  ratings: readonly Rating[],
  { seed = 1, restarts = 8 }: { seed?: number; restarts?: number } = {},
): Clustering {
  const { userIds, vectors, excluded } = buildVectors(ratings);
  const n = vectors.length;
  if (n < MIN_VOTERS)
    return { clusters: [], silhouette: 0, excluded: excluded + n };

  let best: { labels: number[]; k: number; score: number } | null = null;
  const maxK = Math.min(MAX_CLUSTERS, Math.floor(n / MIN_CLUSTER_SIZE));
  for (let k = 2; k <= maxK; k++) {
    let run: { labels: number[]; inertia: number } | null = null;
    for (let r = 0; r < restarts; r++) {
      const attempt = kmeans(vectors, k, mulberry32(seed + k * 1000 + r));
      const sizes = new Array<number>(k).fill(0);
      for (const l of attempt.labels) sizes[l]!++;
      if (sizes.some((size) => size < MIN_CLUSTER_SIZE)) continue;
      if (!run || attempt.inertia < run.inertia) run = attempt;
    }
    if (!run) continue;
    const score = silhouette(vectors, run!.labels, k);
    if (!best || score > best.score) best = { labels: run!.labels, k, score };
  }
  if (!best) return { clusters: [], silhouette: 0, excluded: excluded + n };

  const clusters: Cluster[] = Array.from({ length: best.k }, () => ({
    members: [],
  }));
  best.labels.forEach((l, i) => clusters[l]!.members.push(userIds[i]!));
  const kept = clusters
    .filter((c) => c.members.length > 0)
    .sort((a, b) => b.members.length - a.members.length);
  return { clusters: kept, silhouette: best.score, excluded };
}
