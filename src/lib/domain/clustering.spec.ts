import { describe, expect, test } from "vitest";
import { clusterVoters, type Rating } from "./clustering";

/** Voters 1..n rate presentations 1..4 with the given score rows. */
function ratings(rows: Record<number, number[]>): Rating[] {
  return Object.entries(rows).flatMap(([userId, scores]) =>
    scores.map((score, i) => ({
      userId: Number(userId),
      presentationId: i + 1,
      score,
    })),
  );
}

describe("clusterVoters", () => {
  test("separates voters with opposite taste, whatever their generosity", () => {
    const result = clusterVoters(
      ratings({
        1: [5, 5, 1, 1],
        2: [4, 4, 0, 1],
        3: [5, 4, 2, 2],
        4: [1, 1, 5, 5],
        5: [0, 1, 4, 4],
        6: [2, 1, 5, 4],
      }),
    );
    const groups = result.clusters.map((c) => [...c.members].sort());
    expect(groups).toHaveLength(2);
    expect(groups).toContainEqual([1, 2, 3]);
    expect(groups).toContainEqual([4, 5, 6]);
    expect(result.silhouette).toBeGreaterThan(0.5);
  });

  test("is deterministic", () => {
    const input = ratings({
      1: [5, 5, 1, 1],
      2: [4, 4, 0, 1],
      3: [5, 4, 2, 2],
      4: [1, 1, 5, 5],
      5: [0, 1, 4, 4],
      6: [2, 1, 5, 4],
    });
    expect(clusterVoters(input)).toEqual(clusterVoters(input));
  });

  test("returns no clusters when there are too few voters", () => {
    const result = clusterVoters(ratings({ 1: [5, 1, 3], 2: [1, 5, 3] }));
    expect(result.clusters).toEqual([]);
  });

  test("leaves out voters who rated everything the same or too little", () => {
    const result = clusterVoters([
      ...ratings({
        1: [5, 5, 1, 1],
        2: [4, 4, 0, 1],
        3: [5, 4, 2, 2],
        4: [1, 1, 5, 5],
        5: [0, 1, 4, 4],
        6: [2, 1, 5, 4],
        7: [3, 3, 3, 3],
      }),
      { userId: 8, presentationId: 1, score: 5 },
    ]);
    expect(result.excluded).toBe(2);
    expect(result.clusters.flatMap((c) => c.members)).not.toContain(7);
  });

  test("never forms a cluster of fewer than 3 voters", () => {
    const result = clusterVoters(
      ratings({
        1: [5, 5, 1, 1],
        2: [4, 4, 0, 1],
        3: [5, 4, 2, 2],
        4: [1, 1, 5, 5],
        5: [0, 1, 4, 4],
        6: [2, 1, 5, 4],
        7: [5, 1, 5, 1],
      }),
    );
    for (const cluster of result.clusters)
      expect(cluster.members.length).toBeGreaterThanOrEqual(3);
  });
});
