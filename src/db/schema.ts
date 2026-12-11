import {
  bytea,
  index,
  integer,
  pgTable,
  primaryKey,
  text,
  timestamp,
} from "drizzle-orm/pg-core";
import { type Category, type VoteEvent } from "../lib/domain/vote";
import type { Role, UserEvent } from "../lib/domain/user";
import type { Type, Track } from "../lib/domain/presentation";
// Millisecond-precision instants, read and written as `Date`.
const ts = (name: string) =>
  timestamp(name, { mode: "date", withTimezone: true });
const role = text("role").$type<Role>().notNull();

export const users = pgTable("users", {
  id: integer().primaryKey().generatedAlwaysAsIdentity(),
  accessCodeHash: bytea("access_code_hash").notNull(),
  role,
});

export const slots = pgTable("slots", {
  id: integer().primaryKey().generatedAlwaysAsIdentity(),
  timestampStart: ts("timestamp_start").notNull(),
  timestampEnd: ts("timestamp_end").notNull(),
});

export const presentations = pgTable("presentations", {
  id: integer().primaryKey().generatedAlwaysAsIdentity(),
  type: text("type").$type<Type>().notNull(),
  slotId: integer("slot_id").references(() => slots.id),
  track: text("track").$type<Track>(),
  title: text("title").notNull(),
  author: text("author").notNull(),
  abstract: text("abstract"),
});

// Current state: which talk a user attends in a slot. One row per (user, slot).
export const picks = pgTable(
  "picks",
  {
    userId: integer("user_id")
      .notNull()
      .references(() => users.id),
    slotId: integer("slot_id")
      .notNull()
      .references(() => slots.id),
    presentationId: integer("presentation_id")
      .notNull()
      .references(() => presentations.id),
  },
  (t) => [primaryKey({ columns: [t.userId, t.slotId] })],
);

// Current state: one score per (user, presentation, category). Withdrawn = row deleted.
export const votes = pgTable(
  "votes",
  {
    userId: integer("user_id")
      .notNull()
      .references(() => users.id),
    presentationId: integer("presentation_id")
      .notNull()
      .references(() => presentations.id),
    category: text("category").$type<Category>().notNull(),
    score: integer("score").notNull(),
    updatedAt: ts("updated_at").notNull(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.presentationId, t.category] })],
);

// Append-only log for behaviour analysis. Never read on the voting path.
export const voteEvents = pgTable(
  "vote_events",
  {
    id: integer().primaryKey().generatedAlwaysAsIdentity(),
    userId: integer("user_id")
      .notNull()
      .references(() => users.id),
    kind: text("kind").$type<VoteEvent>().notNull(),
    presentationId: integer("presentation_id")
      .notNull()
      .references(() => presentations.id),
    slotId: integer("slot_id").references(() => slots.id),
    category: text("category").$type<Category>(),
    score: integer("score"),
    prevScore: integer("prev_score"),
    at: ts("at").notNull(),
  },
  (t) => [
    index("vote_events_at").on(t.at),
    index("vote_events_presentation_at").on(t.presentationId, t.at),
  ],
);

export const appSettings = pgTable("app_settings", {
  votingEndsAt: ts("voting_ends_at"),
});

// Append-only log of app visibility (foreground/background) per user.
export const appEvents = pgTable(
  "app_events",
  {
    id: integer().primaryKey().generatedAlwaysAsIdentity(),
    userId: integer("user_id").references(() => users.id),
    event: text("event").$type<UserEvent>().notNull(),
    timestamp: ts("timestamp").notNull(),
  },
  (t) => [
    index("app_events_user_timestamp").on(t.userId, t.timestamp),
    index("app_events_timestamp").on(t.timestamp),
  ],
);

export const sessions = pgTable("sessions", {
  tokenHash: bytea("token_hash").primaryKey(),
  userId: integer("user_id")
    .notNull()
    .references(() => users.id),
  role,
  expiresAt: ts("expires_at").notNull(),
});

export type UserRow = typeof users.$inferSelect;
export type NewUserRow = typeof users.$inferInsert;
export type SessionRow = typeof sessions.$inferSelect;
export type NewSessionRow = typeof sessions.$inferInsert;
export type PickRow = typeof picks.$inferSelect;
export type VoteRow = typeof votes.$inferSelect;
export type NewVoteEventRow = typeof voteEvents.$inferInsert;
