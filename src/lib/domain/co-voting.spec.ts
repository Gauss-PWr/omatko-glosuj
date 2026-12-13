import { describe, expect, test } from "vitest";
import { findCoVotingGroups, type EarlyVote } from "./co-voting";

const vote = (
  userId: number,
  presentationId: number,
  score: number,
): EarlyVote => ({
  userId,
  presentationId,
  score,
});

describe("findCoVotingGroups", () => {
  test("links voters who rated the same presentations early and high", () => {
    const friends = [1, 2, 3].flatMap((u) =>
      [10, 11, 12].map((p) => vote(u, p, 5)),
    );
    const stranger = [vote(4, 10, 5), vote(4, 20, 5), vote(4, 21, 5)];
    const [group, ...rest] = findCoVotingGroups([...friends, ...stranger]);
    expect(rest).toEqual([]);
    expect(group!.members).toEqual([1, 2, 3]);
    expect(group!.density).toBe(1);
    expect(group!.presentations.map((p) => p.presentationId)).toEqual([
      10, 11, 12,
    ]);
  });

  test("ignores low scores and large score gaps", () => {
    const low = [1, 2, 3].flatMap((u) =>
      [10, 11, 12].map((p) => vote(u, p, 2)),
    );
    expect(findCoVotingGroups(low)).toEqual([]);
    const gap = [
      ...[10, 11, 12].map((p) => vote(1, p, 5)),
      ...[10, 11, 12].map((p) => vote(2, p, 5)),
      ...[10, 11, 12].map((p) => vote(3, p, 4)),
    ];
    expect(findCoVotingGroups(gap)[0]!.members).toEqual([1, 2, 3]);
  });

  test("needs 3 voters and 3 shared presentations", () => {
    const pair = [1, 2].flatMap((u) => [10, 11, 12].map((p) => vote(u, p, 5)));
    expect(findCoVotingGroups(pair)).toEqual([]);
    const few = [1, 2, 3].flatMap((u) => [10, 11].map((p) => vote(u, p, 5)));
    expect(findCoVotingGroups(few)).toEqual([]);
  });
});
