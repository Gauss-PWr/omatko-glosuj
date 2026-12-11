import * as AppError from "$lib/api/errors";
import {
  categoryPresentationType,
  voteEvents as EventKind,
  type Category,
  type Vote,
} from "$lib/domain/vote";
import { presentationType } from "$lib/domain/presentation";
import type { DrizzleDb, DrizzleTx } from "$db/types";
import { and, eq, sql } from "drizzle-orm";
import { Err, Ok, type Result } from "$lib/core/result";
import {
  appSettings,
  picks,
  votes,
  voteEvents,
  type NewVoteEventRow,
  type PickRow,
} from "$db/schema";

type VoteError = AppError.VotingDisabled | AppError.VoteInvalidError;
type VoteResult = Result<undefined, VoteError>;

type Talk = { id: number; slotId: number };

export type VotingStatus = {
  open: boolean;
  /** Deadline (past when closed), or null for open with no end. */
  endsAt: Date | null;
};

function invalid(message: string): VoteResult {
  return Err({ code: AppError.Code.VOTE_INVALID, message });
}

/**
 * `picks` and `votes` hold the current state; `vote_events` is an append-only
 * log written in the same transaction and never read here.
 * Scoring a talk implies picking it; picking a different talk in a slot drops
 * the scores of the previous one.
 */
export class VoteService {
  constructor(private readonly db: DrizzleDb) {}

  async votingStatus(now = new Date()): Promise<VotingStatus> {
    const settings = await this.db.query.appSettings.findFirst({
      columns: { votingEndsAt: true },
    });
    if (!settings) throw new Error("app_settings row is missing.");
    const endsAt = settings.votingEndsAt;
    return { open: !endsAt || endsAt.getTime() > now.getTime(), endsAt };
  }

  /** Ends voting now: every later vote, pick or reset is refused. */
  async closeVoting(now = new Date()): Promise<VotingStatus> {
    await this.setVotingEndsAt(now);
    return this.votingStatus(now);
  }

  /** Opens voting again with no deadline. */
  async reopenVoting(): Promise<VotingStatus> {
    await this.setVotingEndsAt(null);
    return this.votingStatus();
  }

  private async setVotingEndsAt(votingEndsAt: Date | null): Promise<void> {
    const updated = await this.db
      .update(appSettings)
      .set({ votingEndsAt })
      .returning({ votingEndsAt: appSettings.votingEndsAt });
    if (updated.length === 0) throw new Error("app_settings row is missing.");
  }

  async vote(userId: number, vote: Vote): Promise<VoteResult> {
    return this.db.transaction(async (tx) => {
      await this.lockUser(tx, userId);
      const open = await this.requireVotingOpen(tx);
      if (!open.ok) return open;

      const presentation = await this.findPresentation(tx, vote.presentationId);
      if (!presentation) return invalid("presentation not found");
      if (presentation.type !== categoryPresentationType(vote.category))
        return invalid("category does not match presentation type");

      const now = new Date();

      if (presentation.type === presentationType.TALK) {
        if (presentation.slotId === null) return invalid("talk has no slot");
        await this.pick(
          tx,
          userId,
          { id: vote.presentationId, slotId: presentation.slotId },
          now,
        );
      }

      const [prev] = await tx
        .select({ score: votes.score })
        .from(votes)
        .where(
          and(
            eq(votes.userId, userId),
            eq(votes.presentationId, vote.presentationId),
            eq(votes.category, vote.category),
          ),
        );

      await tx
        .insert(votes)
        .values({ userId, ...vote, updatedAt: now })
        .onConflictDoUpdate({
          target: [votes.userId, votes.presentationId, votes.category],
          set: { score: vote.score, updatedAt: now },
        });

      await this.log(tx, {
        userId,
        kind: EventKind.SCORE_CAST,
        presentationId: vote.presentationId,
        slotId: presentation.slotId,
        category: vote.category,
        score: vote.score,
        prevScore: prev?.score ?? null,
        at: now,
      });

      return Ok();
    });
  }

  async pickTalk(userId: number, presentationId: number): Promise<VoteResult> {
    return this.db.transaction(async (tx) => {
      await this.lockUser(tx, userId);
      const open = await this.requireVotingOpen(tx);
      if (!open.ok) return open;

      const talk = await this.findPresentation(tx, presentationId);
      if (!talk) return invalid("presentation not found");
      if (talk.type !== presentationType.TALK)
        return invalid("only talks can be picked");
      if (talk.slotId === null) return invalid("talk has no slot");

      await this.pick(
        tx,
        userId,
        { id: presentationId, slotId: talk.slotId },
        new Date(),
      );
      return Ok();
    });
  }

  async withdraw(
    userId: number,
    presentationId: number,
    category: Category,
  ): Promise<VoteResult> {
    return this.db.transaction(async (tx) => {
      await this.lockUser(tx, userId);
      const open = await this.requireVotingOpen(tx);
      if (!open.ok) return open;

      const [removed] = await tx
        .delete(votes)
        .where(
          and(
            eq(votes.userId, userId),
            eq(votes.presentationId, presentationId),
            eq(votes.category, category),
          ),
        )
        .returning({ score: votes.score });

      if (removed) {
        await this.log(tx, {
          userId,
          kind: EventKind.VOTE_WITHDRAWN,
          presentationId,
          category,
          prevScore: removed.score,
          at: new Date(),
        });
      }

      return Ok();
    });
  }

  /** Removes the user's pick for this talk together with its scores. */
  async unpickTalk(
    userId: number,
    presentationId: number,
  ): Promise<VoteResult> {
    return this.db.transaction(async (tx) => {
      await this.lockUser(tx, userId);
      const open = await this.requireVotingOpen(tx);
      if (!open.ok) return open;

      const talk = await this.findPresentation(tx, presentationId);
      if (!talk) return invalid("presentation not found");
      if (talk.type !== presentationType.TALK)
        return invalid("only talks can be picked");
      if (talk.slotId === null) return invalid("talk has no slot");

      const [removed] = await tx
        .delete(picks)
        .where(
          and(
            eq(picks.userId, userId),
            eq(picks.slotId, talk.slotId),
            eq(picks.presentationId, presentationId),
          ),
        )
        .returning({ slotId: picks.slotId });
      if (!removed) return Ok();

      const now = new Date();
      await this.dropScores(tx, userId, presentationId, talk.slotId, now);
      await this.log(tx, {
        userId,
        kind: EventKind.TALK_UNPICKED,
        presentationId,
        slotId: talk.slotId,
        at: now,
      });
      return Ok();
    });
  }

  /** Withdraws every score the user gave this presentation. */
  async resetVotes(
    userId: number,
    presentationId: number,
  ): Promise<VoteResult> {
    return this.db.transaction(async (tx) => {
      await this.lockUser(tx, userId);
      const open = await this.requireVotingOpen(tx);
      if (!open.ok) return open;

      const presentation = await this.findPresentation(tx, presentationId);
      if (!presentation) return invalid("presentation not found");

      await this.dropScores(
        tx,
        userId,
        presentationId,
        presentation.slotId,
        new Date(),
      );
      return Ok();
    });
  }

  async getVotes(userId: number): Promise<Vote[]> {
    return this.db
      .select({
        presentationId: votes.presentationId,
        category: votes.category,
        score: votes.score,
      })
      .from(votes)
      .where(eq(votes.userId, userId));
  }

  async getPicks(userId: number): Promise<PickRow[]> {
    return this.db.select().from(picks).where(eq(picks.userId, userId));
  }

  private async requireVotingOpen(tx: DrizzleTx): Promise<VoteResult> {
    const settings = await tx.query.appSettings.findFirst({
      columns: { votingEndsAt: true },
    });
    if (!settings) throw new Error("app_settings row is missing.");

    // null deadline = voting open with no end scheduled
    if (settings.votingEndsAt && settings.votingEndsAt.getTime() < Date.now())
      return Err({ code: AppError.Code.VOTING_DISABLED });

    return Ok();
  }

  /** Serializes one user's ballot mutations until the transaction ends. */
  private async lockUser(tx: DrizzleTx, userId: number): Promise<void> {
    await tx.execute(sql`select pg_advisory_xact_lock(${userId}::bigint)`);
  }

  private findPresentation(tx: DrizzleTx, id: number) {
    return tx.query.presentations.findFirst({
      where: { id },
      columns: { type: true, slotId: true },
    });
  }

  private async pick(
    tx: DrizzleTx,
    userId: number,
    talk: Talk,
    now: Date,
  ): Promise<void> {
    const [current] = await tx
      .select({ presentationId: picks.presentationId })
      .from(picks)
      .where(and(eq(picks.userId, userId), eq(picks.slotId, talk.slotId)));

    if (current?.presentationId === talk.id) return;

    if (current) {
      await this.dropScores(
        tx,
        userId,
        current.presentationId,
        talk.slotId,
        now,
      );
    }

    await tx
      .insert(picks)
      .values({ userId, slotId: talk.slotId, presentationId: talk.id })
      .onConflictDoUpdate({
        target: [picks.userId, picks.slotId],
        set: { presentationId: talk.id },
      });

    await this.log(tx, {
      userId,
      kind: EventKind.TALK_PICKED,
      presentationId: talk.id,
      slotId: talk.slotId,
      at: now,
    });
  }

  private async dropScores(
    tx: DrizzleTx,
    userId: number,
    presentationId: number,
    slotId: number | null,
    now: Date,
  ): Promise<void> {
    const dropped = await tx
      .delete(votes)
      .where(
        and(eq(votes.userId, userId), eq(votes.presentationId, presentationId)),
      )
      .returning({ category: votes.category, score: votes.score });

    for (const v of dropped) {
      await this.log(tx, {
        userId,
        kind: EventKind.VOTE_WITHDRAWN,
        presentationId,
        slotId,
        category: v.category,
        prevScore: v.score,
        at: now,
      });
    }
  }

  private async log(tx: DrizzleTx, event: NewVoteEventRow): Promise<void> {
    await tx.insert(voteEvents).values(event);
  }
}
