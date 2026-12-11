import { beforeEach, describe, expect, test } from "vitest";
import type { DrizzleDb } from "$db/types";
import { createTestDb } from "$db/testing";
import { users } from "$db/schema";
import {
  ACTIVE_WINDOW_MS,
  ActivityService,
  BACKGROUND_WINDOW_MS,
  activityState,
} from "./activity";

const NOW = new Date("2026-12-12T12:07:00Z");
const ago = (ms: number) => new Date(NOW.getTime() - ms);
const MIN = 60_000;

let db: DrizzleDb;
let activity: ActivityService;

beforeEach(async () => {
  db = await createTestDb();
  await db.insert(users).values([
    { accessCodeHash: Buffer.from([1]), role: "attendee" },
    { accessCodeHash: Buffer.from([2]), role: "attendee" },
    { accessCodeHash: Buffer.from([3]), role: "staff" },
    { accessCodeHash: Buffer.from([4]), role: "admin" },
    { accessCodeHash: Buffer.from([5]), role: "helper" },
  ]);
  activity = new ActivityService(db);
});

describe("activityState", () => {
  test("foreground within the window is active, stale is inactive", () => {
    expect(
      activityState({ event: "foreground", at: ago(ACTIVE_WINDOW_MS) }, NOW),
    ).toBe("active");
    expect(
      activityState(
        { event: "foreground", at: ago(ACTIVE_WINDOW_MS + 1) },
        NOW,
      ),
    ).toBe("inactive");
  });

  test("background within its window, then inactive", () => {
    expect(activityState({ event: "background", at: ago(MIN) }, NOW)).toBe(
      "background",
    );
    expect(
      activityState(
        { event: "background", at: ago(BACKGROUND_WINDOW_MS + 1) },
        NOW,
      ),
    ).toBe("inactive");
  });

  test("no events is never", () => {
    expect(activityState(undefined, NOW)).toBe("never");
  });
});

describe("overview", () => {
  test("counts each user's latest state by role", async () => {
    await activity.record(1, "foreground", ago(30 * MIN));
    await activity.record(1, "foreground", ago(MIN));
    await activity.record(2, "foreground", ago(10 * MIN));
    await activity.record(2, "background", ago(9 * MIN));
    await activity.record(3, "foreground", ago(2 * 60 * MIN));
    await activity.record(5, "foreground", ago(MIN));

    const { counts } = await activity.overview(NOW);
    expect(counts.active).toEqual({
      attendee: 1,
      staff: 0,
      helper: 1,
      admin: 0,
    });
    expect(counts.background).toEqual({
      attendee: 1,
      staff: 0,
      helper: 0,
      admin: 0,
    });
    expect(counts.inactive).toEqual({
      attendee: 0,
      staff: 1,
      helper: 0,
      admin: 0,
    });
    expect(counts.never).toEqual({
      attendee: 0,
      staff: 0,
      helper: 0,
      admin: 1,
    });
  });

  test("timeline counts distinct foreground users per 15-minute bucket", async () => {
    // 12:07 now → last bucket starts 12:00.
    await activity.record(1, "foreground", new Date("2026-12-12T12:01:00Z"));
    await activity.record(1, "foreground", new Date("2026-12-12T12:03:00Z"));
    await activity.record(2, "foreground", new Date("2026-12-12T12:05:00Z"));
    await activity.record(2, "background", new Date("2026-12-12T11:50:00Z"));
    await activity.record(3, "foreground", new Date("2026-12-12T11:46:00Z"));

    const { timeline } = await activity.overview(NOW, { hours: 1 });
    expect(timeline.map((b) => [b.start.toISOString(), b.users])).toEqual([
      ["2026-12-12T11:15:00.000Z", 0],
      ["2026-12-12T11:30:00.000Z", 0],
      ["2026-12-12T11:45:00.000Z", 1],
      ["2026-12-12T12:00:00.000Z", 2],
    ]);
  });

  test("recent skips heartbeats that repeat the previous event", async () => {
    await activity.record(1, "foreground", ago(9 * MIN));
    await activity.record(1, "foreground", ago(7 * MIN));
    await activity.record(1, "background", ago(5 * MIN));
    await activity.record(1, "foreground", ago(3 * MIN));
    await activity.record(1, "foreground", ago(MIN));

    const { recent } = await activity.overview(NOW);
    expect(recent.map((r) => [r.event, r.at])).toEqual([
      ["foreground", ago(3 * MIN)],
      ["background", ago(5 * MIN)],
      ["foreground", ago(9 * MIN)],
    ]);
  });

  test("recent lists newest events first with the user's role", async () => {
    await activity.record(1, "foreground", ago(3 * MIN));
    await activity.record(3, "background", ago(MIN));

    const { recent } = await activity.overview(NOW, { recentLimit: 1 });
    expect(recent).toEqual([
      { userId: 3, role: "staff", event: "background", at: ago(MIN) },
    ]);
  });
});
