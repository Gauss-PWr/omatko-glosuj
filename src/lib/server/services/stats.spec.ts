import { beforeEach, describe, expect, test } from "vitest";
import { and, eq } from "drizzle-orm";
import type { DrizzleDb } from "$db/types";
import { createTestDb } from "$db/testing";
import { presentations, slots, users, voteEvents, votes } from "$db/schema";
import { StatsService } from "./stats";

let db: DrizzleDb;
let stats: StatsService;

beforeEach(async () => {
  db = await createTestDb();
  await db.insert(users).values([
    { accessCodeHash: Buffer.from([1]), role: "attendee" },
    { accessCodeHash: Buffer.from([2]), role: "attendee" },
    { accessCodeHash: Buffer.from([3]), role: "attendee" },
  ]);
  await db.insert(presentations).values([
    {
      type: "talk",
      slotId: null,
      track: "applied",
      title: "Talk A",
      author: "Ada",
      abstract: null,
    },
    {
      type: "talk",
      slotId: null,
      track: "theory",
      title: "Talk B",
      author: "Benoit",
      abstract: "A short abstract",
    },
    {
      type: "poster",
      slotId: null,
      track: null,
      title: "Poster A",
      author: "Claude",
      abstract: null,
    },
    {
      type: "talk",
      slotId: null,
      track: null,
      title: "Unrated talk",
      author: "Dorothy",
      abstract: null,
    },
  ]);
  await db.insert(votes).values([
    {
      userId: 1,
      presentationId: 1,
      category: "t_1",
      score: 5,
      updatedAt: new Date(),
    },
    {
      userId: 2,
      presentationId: 1,
      category: "t_1",
      score: 3,
      updatedAt: new Date(),
    },
    {
      userId: 1,
      presentationId: 1,
      category: "t_2",
      score: 3,
      updatedAt: new Date(),
    },
    {
      userId: 2,
      presentationId: 1,
      category: "t_2",
      score: 5,
      updatedAt: new Date(),
    },
    {
      userId: 2,
      presentationId: 2,
      category: "t_1",
      score: 4,
      updatedAt: new Date(),
    },
    {
      userId: 3,
      presentationId: 2,
      category: "t_2",
      score: 2,
      updatedAt: new Date(),
    },
    {
      userId: 1,
      presentationId: 3,
      category: "p_1",
      score: 2,
      updatedAt: new Date(),
    },
    {
      userId: 3,
      presentationId: 3,
      category: "p_1",
      score: 4,
      updatedAt: new Date(),
    },
    {
      userId: 1,
      presentationId: 3,
      category: "p_2",
      score: 5,
      updatedAt: new Date(),
    },
  ]);
  stats = new StatsService(db);
});

describe("stats service", () => {
  test("returns the latest durable vote event cursor", async () => {
    expect(await stats.getLatestVoteEventId()).toBe(0);

    await db.insert(voteEvents).values([
      {
        userId: 1,
        kind: "score_cast",
        presentationId: 1,
        category: "t_1",
        score: 4,
        at: new Date(),
      },
      {
        userId: 1,
        kind: "score_cast",
        presentationId: 1,
        category: "t_2",
        score: 3,
        at: new Date(),
      },
    ]);

    expect(await stats.getLatestVoteEventId()).toBe(2);
  });

  test("builds totals and separate type/category leaderboards", async () => {
    const overview = await stats.getOverview();

    expect(overview).toMatchObject({
      presentationCount: 4,
      ratedPresentationCount: 3,
      participantCount: 3,
      totalVotes: 9,
    });
    expect(overview.leaderboards).toHaveLength(3);
    expect(
      overview.leaderboards.find((board) => board.group === "applied"),
    ).toMatchObject({
      entries: [
        {
          presentationId: 1,
          score: 40,
          voteCount: 4,
          categoryScores: [
            { category: "t_1", averageScore: 4, voteCount: 2 },
            { category: "t_2", averageScore: 4, voteCount: 2 },
          ],
        },
      ],
    });
    expect(
      overview.leaderboards.find((board) => board.group === "theory"),
    ).toMatchObject({
      entries: [{ presentationId: 2, score: 32, voteCount: 2 }],
    });
    expect(
      overview.leaderboards.find((board) => board.group === "poster"),
    ).toMatchObject({
      entries: [{ presentationId: 3, score: 38, voteCount: 3 }],
    });
  });

  test("keeps incomplete presentations out of the weighted leaderboard", async () => {
    await db
      .delete(votes)
      .where(and(eq(votes.presentationId, 2), eq(votes.category, "t_2")));

    const theoryLeaderboard = (await stats.getOverview()).leaderboards.find(
      (leaderboard) => leaderboard.group === "theory",
    );
    expect(theoryLeaderboard?.entries).toEqual([]);
  });

  test("includes per-category averages and score distributions", async () => {
    const result = await stats.getPresentationStats(1);

    expect(result).not.toBeNull();
    expect(result).toMatchObject({
      presentation: { id: 1, title: "Talk A", type: "talk" },
      score: 40,
      totalVotes: 4,
      categories: [
        {
          category: "t_1",
          averageScore: 4,
          voteCount: 2,
          distribution: [
            { score: 0, voteCount: 0 },
            { score: 1, voteCount: 0 },
            { score: 2, voteCount: 0 },
            { score: 3, voteCount: 1 },
            { score: 4, voteCount: 0 },
            { score: 5, voteCount: 1 },
          ],
        },
        { category: "t_2", averageScore: 4, voteCount: 2 },
      ],
    });
  });

  test("returns empty category results for unrated presentations", async () => {
    const result = await stats.getPresentationStats(4);

    expect(result?.score).toBeNull();
    expect(result?.totalVotes).toBe(0);
    expect(result?.categories).toEqual([
      {
        category: "t_1",
        averageScore: null,
        voteCount: 0,
        distribution: Array.from({ length: 6 }, (_, score) => ({
          score,
          voteCount: 0,
        })),
      },
      {
        category: "t_2",
        averageScore: null,
        voteCount: 0,
        distribution: Array.from({ length: 6 }, (_, score) => ({
          score,
          voteCount: 0,
        })),
      },
    ]);
  });

  test("returns null for an unknown presentation", async () => {
    await expect(stats.getPresentationStats(999)).resolves.toBeNull();
  });
});

describe("filtering by voter group", () => {
  beforeEach(async () => {
    // User 1 stays an attendee; 2 becomes staff, 3 a helper.
    await db.update(users).set({ role: "staff" }).where(eq(users.id, 2));
    await db.update(users).set({ role: "helper" }).where(eq(users.id, 3));
  });

  const talkScore = (
    overview: Awaited<ReturnType<StatsService["getOverview"]>>,
    title: string,
  ) =>
    overview.leaderboards
      .flatMap((board) => board.entries)
      .find((entry) => entry.title === title)?.score;

  test("counts only the selected groups' votes", async () => {
    const attendees = await stats.getOverview(["attendee"]);
    expect(attendees).toMatchObject({ participantCount: 1, totalVotes: 4 });
    // Only user 1 rated Talk A: t_1 5, t_2 3 -> 6*5 + 4*3.
    expect(talkScore(attendees, "Talk A")).toBe(42);

    const staff = await stats.getOverview(["staff"]);
    expect(staff).toMatchObject({ participantCount: 1, totalVotes: 3 });
    // User 2: t_1 3, t_2 5 -> 6*3 + 4*5.
    expect(talkScore(staff, "Talk A")).toBe(38);

    const helpers = await stats.getOverview(["helper"]);
    expect(helpers).toMatchObject({ participantCount: 1, totalVotes: 2 });
  });

  test("admins vote with staff", async () => {
    await db.update(users).set({ role: "admin" }).where(eq(users.id, 2));
    expect((await stats.getOverview(["staff"])).participantCount).toBe(1);
    expect(
      (await stats.getOverview(["attendee", "helper"])).participantCount,
    ).toBe(2);
  });

  test("a group with no votes gives empty rankings", async () => {
    await db.update(users).set({ role: "helper" }).where(eq(users.id, 1));
    const staff = await stats.getOverview(["staff"]);
    // Only user 2 (staff) is left: Talk A has both categories, others do not.
    expect(talkScore(staff, "Talk A")).toBe(38);
    expect(talkScore(staff, "Poster A")).toBeUndefined();
  });

  test("presentation stats follow the filter", async () => {
    const all = await stats.getPresentationStats(1);
    expect(all?.totalVotes).toBe(4);
    const attendees = await stats.getPresentationStats(1, ["attendee"]);
    expect(attendees?.totalVotes).toBe(2);
    expect(attendees?.score).toBe(42);
  });

  test("totals of presentations ignore the filter", async () => {
    expect((await stats.getOverview(["helper"])).presentationCount).toBe(4);
  });
});

describe("votes cast before the presentation started", () => {
  test("afterStart drops votes last cast before the slot began", async () => {
    const start = new Date("2026-12-12T10:00:00Z");
    await db.insert(slots).values({
      timestampStart: start,
      timestampEnd: new Date("2026-12-12T10:30:00Z"),
    });
    const [slot] = await db.select().from(slots);
    await db
      .update(presentations)
      .set({ slotId: slot!.id })
      .where(eq(presentations.id, 1));
    // Presentation 1: user 1 voted early, user 2 after the start.
    await db
      .update(votes)
      .set({ updatedAt: new Date("2026-12-12T09:00:00Z") })
      .where(eq(votes.userId, 1));
    await db
      .update(votes)
      .set({ updatedAt: new Date("2026-12-12T10:10:00Z") })
      .where(eq(votes.userId, 2));

    const all = await stats.getPresentationStats(1);
    const late = await stats.getPresentationStats(1, undefined, {
      afterStart: true,
    });
    expect(all?.totalVotes).toBe(4);
    expect(late?.totalVotes).toBe(2);

    const overview = await stats.getOverview(undefined, { afterStart: true });
    // Presentations without a slot are never filtered out.
    expect(overview.totalVotes).toBe(
      (await stats.getOverview()).totalVotes - 2,
    );
  });

  test("timeline counts votes per bucket and marks the slot start", async () => {
    const t = (iso: string) => new Date(iso);
    await db.update(votes).set({ updatedAt: t("2026-12-12T10:01:00Z") });
    const timeline = await stats.getVoteTimeline();
    expect(timeline.bucketMinutes).toBe(60);
    expect(timeline.buckets.reduce((n, b) => n + b.votes, 0)).toBe(9);
    expect(timeline.slotStart).toBeNull();
  });
});

describe("voter profiles", () => {
  test("ignore posters", async () => {
    const result = await stats.getVoterProfiles();
    expect(result.profiles).toEqual([]);
    expect(result.votersClustered).toBe(0);
  });
});

describe("co-voting groups", () => {
  test("finds friends who all voted high before the start", async () => {
    const start = new Date("2026-12-12T10:00:00Z");
    await db.insert(slots).values({
      timestampStart: start,
      timestampEnd: new Date("2026-12-12T10:30:00Z"),
    });
    const [slot] = await db.select().from(slots);
    await db.update(presentations).set({ slotId: slot!.id });
    await db.delete(votes);
    const early = new Date("2026-12-12T09:00:00Z");
    await db.insert(votes).values(
      [1, 2, 3].flatMap((userId) =>
        [1, 2, 3].flatMap((presentationId) =>
          (["t_1", "t_2"] as const).map((category) => ({
            userId,
            presentationId,
            category,
            score: 5,
            updatedAt: early,
          })),
        ),
      ),
    );
    const [group, ...rest] = await stats.getCoVotingGroups();
    expect(rest).toEqual([]);
    expect(group?.members).toEqual([1, 2, 3]);
    expect(group?.presentations[0]).toMatchObject({ members: 3, groupMean: 5 });
  });
});
