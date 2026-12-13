/**
 * Finds voters who cast matching high scores on the same presentations before
 * those presentations started, which is how friends boost each other's talks.
 *
 * Two voters are linked when, on at least `MIN_SHARED` presentations, both
 * voted early, both gave a high score and their scores differ by at most
 * `MAX_GAP`. Linked voters form groups (connected components) of at least
 * `MIN_GROUP` people.
 */

export type EarlyVote = {
  userId: number;
  presentationId: number;
  /** Mean of the voter's category scores for the presentation (0-5). */
  score: number;
};

export type CoVotingOptions = {
  /** Lowest score that counts as a boost. */
  highScore: number;
  /** Largest allowed score difference between two linked voters. */
  maxGap: number;
  /** Early, matching presentations needed to link two voters. */
  minShared: number;
};

export const DEFAULT_OPTIONS: CoVotingOptions = {
  highScore: 4,
  maxGap: 1,
  minShared: 2,
};
export const MIN_GROUP = 3;

/** Reads `?h=`, `?d=` and `?m=`; invalid values fall back to the defaults. */
export function parseCoVotingOptions(params: URLSearchParams): CoVotingOptions {
  const read = (key: string, min: number, max: number, fallback: number) => {
    const value = Number(params.get(key));
    return params.get(key) !== null &&
      Number.isInteger(value) &&
      value >= min &&
      value <= max
      ? value
      : fallback;
  };
  return {
    highScore: read("h", 1, 5, DEFAULT_OPTIONS.highScore),
    maxGap: read("d", 0, 5, DEFAULT_OPTIONS.maxGap),
    minShared: read("m", 1, 10, DEFAULT_OPTIONS.minShared),
  };
}

export type CoVotingGroup = {
  members: number[];
  /** Linked pairs divided by all possible pairs: 1 means everyone is linked. */
  density: number;
  /** Presentations with the number of members who voted early and high. */
  presentations: { presentationId: number; members: number }[];
};

/** Presentations both voters rated early, high and alike. */
function sharedCount(
  a: ReadonlyMap<number, number>,
  b: ReadonlyMap<number, number>,
  maxGap: number,
): number {
  let shared = 0;
  const [small, large] = a.size <= b.size ? [a, b] : [b, a];
  for (const [presentationId, score] of small) {
    const other = large.get(presentationId);
    if (other !== undefined && Math.abs(score - other) <= maxGap) shared++;
  }
  return shared;
}

export function findCoVotingGroups(
  votes: readonly EarlyVote[],
  { highScore, maxGap, minShared }: CoVotingOptions = DEFAULT_OPTIONS,
): CoVotingGroup[] {
  const byUser = new Map<number, Map<number, number>>();
  for (const { userId, presentationId, score } of votes) {
    if (score < highScore) continue;
    const own = byUser.get(userId) ?? new Map<number, number>();
    own.set(presentationId, score);
    byUser.set(userId, own);
  }

  const users = [...byUser.keys()].sort((a, b) => a - b);
  const parent = new Map(users.map((u) => [u, u]));
  const find = (u: number): number => {
    let root = u;
    while (parent.get(root) !== root) root = parent.get(root)!;
    parent.set(u, root);
    return root;
  };
  const linked = new Set<string>();
  for (let i = 0; i < users.length; i++) {
    for (let j = i + 1; j < users.length; j++) {
      const a = users[i]!;
      const b = users[j]!;
      if (sharedCount(byUser.get(a)!, byUser.get(b)!, maxGap) < minShared)
        continue;
      linked.add(`${a}:${b}`);
      parent.set(find(a), find(b));
    }
  }

  const components = new Map<number, number[]>();
  for (const u of users) {
    const root = find(u);
    components.set(root, [...(components.get(root) ?? []), u]);
  }

  const groups: CoVotingGroup[] = [];
  for (const members of components.values()) {
    if (members.length < MIN_GROUP) continue;
    let pairs = 0;
    for (let i = 0; i < members.length; i++)
      for (let j = i + 1; j < members.length; j++)
        if (linked.has(`${members[i]}:${members[j]}`)) pairs++;
    const counts = new Map<number, number>();
    for (const u of members)
      for (const id of byUser.get(u)!.keys())
        counts.set(id, (counts.get(id) ?? 0) + 1);
    groups.push({
      members,
      density: pairs / ((members.length * (members.length - 1)) / 2),
      presentations: [...counts]
        .filter(([, n]) => n >= 2)
        .map(([presentationId, n]) => ({ presentationId, members: n }))
        .sort(
          (a, b) =>
            b.members - a.members || a.presentationId - b.presentationId,
        ),
    });
  }
  return groups.sort(
    (a, b) => b.members.length - a.members.length || b.density - a.density,
  );
}
