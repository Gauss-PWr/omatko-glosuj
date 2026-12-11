import { desc, eq, gte, sql } from "drizzle-orm";
import type { DrizzleDb } from "$db/types";
import { appEvents, users } from "$db/schema";
import type { Role, UserEvent } from "$lib/domain/user";

/** The client re-sends `foreground` this often while the app is visible. */
export const HEARTBEAT_MS = 2 * 60_000;
/** A foreground user is "in the app" until this long without a heartbeat. */
export const ACTIVE_WINDOW_MS = 5 * 60_000;
/** A backgrounded user counts as "in the background" for this long. */
export const BACKGROUND_WINDOW_MS = 60 * 60_000;
/** Width of one bar in the activity timeline. */
export const BUCKET_MINUTES = 15;

export type ActivityState = "active" | "background" | "inactive" | "never";

export type RoleCounts = Record<Role, number>;

export type ActivityOverview = {
  counts: Record<ActivityState, RoleCounts>;
  /** Users seen in the foreground per bucket, oldest first, gaps filled. */
  timeline: { start: Date; users: number }[];
  /** Latest switches between foreground and background in the timeline. */
  recent: { userId: number; role: Role; event: UserEvent; at: Date }[];
};

const emptyRoles = (): RoleCounts => ({
  attendee: 0,
  staff: 0,
  helper: 0,
  admin: 0,
});

export function activityState(
  last: { event: UserEvent; at: Date } | undefined,
  now: Date,
): ActivityState {
  if (!last) return "never";
  const age = now.getTime() - last.at.getTime();
  if (last.event === "foreground" && age <= ACTIVE_WINDOW_MS) return "active";
  if (last.event === "background" && age <= BACKGROUND_WINDOW_MS)
    return "background";
  return "inactive";
}

export class ActivityService {
  constructor(private readonly db: DrizzleDb) {}

  async record(userId: number, event: UserEvent, at = new Date()) {
    await this.db.insert(appEvents).values({ userId, event, timestamp: at });
  }

  async overview(
    now = new Date(),
    { hours = 12, recentLimit = 50 } = {},
  ): Promise<ActivityOverview> {
    const counts: ActivityOverview["counts"] = {
      active: emptyRoles(),
      background: emptyRoles(),
      inactive: emptyRoles(),
      never: emptyRoles(),
    };

    // Each user's latest event (index app_events_user_timestamp).
    const latest = await this.db
      .select({
        role: users.role,
        event: sql<UserEvent | null>`last.event`,
        at: sql<Date | string | null>`last.timestamp`,
      })
      .from(users)
      .leftJoin(
        sql`lateral (
          select ${appEvents.event} as event, ${appEvents.timestamp} as timestamp
          from ${appEvents}
          where ${appEvents.userId} = ${users.id}
          order by ${appEvents.timestamp} desc
          limit 1
        ) as last`,
        sql`true`,
      );
    for (const row of latest) {
      const last =
        row.event && row.at
          ? { event: row.event, at: new Date(row.at) }
          : undefined;
      counts[activityState(last, now)][row.role]++;
    }

    const bucketMs = BUCKET_MINUTES * 60_000;
    const end = Math.floor(now.getTime() / bucketMs) * bucketMs;
    const start = new Date(end - (hours * 60 * 60_000 - bucketMs));
    // The interval is a code constant, inlined so SELECT and GROUP BY are the
    // same expression (two bound parameters would not be).
    const bucket = sql<
      Date | string
    >`date_bin(${sql.raw(`'${BUCKET_MINUTES} minutes'`)}::interval, ${appEvents.timestamp}, 'epoch'::timestamptz)`;
    const rows = await this.db
      .select({
        bucket,
        users: sql<number>`count(distinct ${appEvents.userId})::int`,
      })
      .from(appEvents)
      .where(
        sql`${appEvents.event} = 'foreground' and ${appEvents.timestamp} >= ${start}`,
      )
      .groupBy(bucket);
    const byBucket = new Map(
      rows.map((r) => [new Date(r.bucket).getTime(), Number(r.users)]),
    );
    const timeline = [];
    for (let t = start.getTime(); t <= end; t += bucketMs) {
      timeline.push({ start: new Date(t), users: byBucket.get(t) ?? 0 });
    }

    // Only switches between foreground and background: heartbeats repeat
    // `foreground` and would bury them.
    const events = this.db
      .select({
        id: appEvents.id,
        userId: appEvents.userId,
        event: appEvents.event,
        at: appEvents.timestamp,
        prev: sql<UserEvent | null>`lag(${appEvents.event}) over (partition by ${appEvents.userId} order by ${appEvents.timestamp}, ${appEvents.id})`.as(
          "prev",
        ),
      })
      .from(appEvents)
      .where(gte(appEvents.timestamp, start))
      .as("events");
    const recent = await this.db
      .select({
        userId: users.id,
        role: users.role,
        event: events.event,
        at: events.at,
      })
      .from(events)
      .innerJoin(users, eq(users.id, events.userId))
      .where(sql`${events.prev} is distinct from ${events.event}`)
      .orderBy(desc(events.at), desc(events.id))
      .limit(recentLimit);

    return { counts, timeline, recent };
  }
}
