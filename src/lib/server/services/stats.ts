import {
  and,
  count,
  eq,
  gte,
  inArray,
  isNull,
  max,
  or,
  sql,
} from "drizzle-orm";
import { presentations, slots, users, voteEvents, votes } from "$db/schema";
import {
  presentationType,
  type Track,
  type Type,
} from "$lib/domain/presentation";
import type { Category } from "$lib/domain/vote";
import { clusterVoters } from "$lib/domain/clustering";
import {
  DEFAULT_OPTIONS,
  findCoVotingGroups,
  type CoVotingOptions,
} from "$lib/domain/co-voting";
import type { DrizzleDb } from "$db/types";
import {
  VOTER_GROUPS,
  rolesOfGroups,
  type VoterGroup,
} from "$lib/domain/voter-group";

export type StatsOptions = {
  /**
   * Drop votes last cast before the presentation's slot started. Votes on
   * presentations without a slot are kept.
   */
  afterStart?: boolean;
};

const CATEGORIES_BY_TYPE: Record<Type, readonly [Category, Category]> = {
  [presentationType.TALK]: ["t_1", "t_2"],
  [presentationType.POSTER]: ["p_1", "p_2"],
};

export type StatsGroup = "applied" | "theory" | "poster";

export type CategoryScore = {
  category: Category;
  averageScore: number;
  voteCount: number;
};

export type LeaderboardEntry = {
  presentationId: number;
  title: string;
  author: string;
  track: Track | null;
  score: number;
  voteCount: number;
  categoryScores: [CategoryScore, CategoryScore];
};

export type Leaderboard = {
  group: StatsGroup;
  entries: LeaderboardEntry[];
};

export type StatsOverview = {
  presentationCount: number;
  ratedPresentationCount: number;
  participantCount: number;
  totalVotes: number;
  leaderboards: Leaderboard[];
};

export type TimelineBucket = { start: Date; votes: number };

export type VoteTimeline = {
  bucketMinutes: number;
  /** Votes per bucket by time of casting, oldest first, gaps filled. */
  buckets: TimelineBucket[];
  /** Start of the presentation's slot, when a single presentation is shown. */
  slotStart: Date | null;
};

export type ProfilePresentation = {
  presentationId: number;
  title: string;
  author: string;
  type: Type;
  track: Track | null;
  /** Mean score (0-5) this cluster gave. */
  clusterMean: number;
  /** Mean score (0-5) of all clustered voters. */
  overallMean: number;
  /** Cluster members who rated it. */
  voters: number;
};

export type VoterProfile = {
  size: number;
  /** Mean of the cluster's scores; shows generosity, not taste. */
  averageScore: number;
  /** Where the cluster rates above everyone else, strongest first. */
  favourites: ProfilePresentation[];
  /** Where it rates below everyone else, weakest first. */
  disliked: ProfilePresentation[];
};

export type CoVotingPresentation = {
  presentationId: number;
  title: string;
  author: string;
  /** Group members who voted early and high on it. */
  members: number;
  /** Mean score (0-5) of those members. */
  groupMean: number;
  /** Mean score (0-5) of everyone else who rated it, and how many. */
  othersMean: number | null;
  others: number;
};

export type CoVotingGroupStats = {
  /** User ids, so staff can look the people up. */
  members: number[];
  density: number;
  presentations: CoVotingPresentation[];
};

export type VoterProfiles = {
  votersClustered: number;
  votersExcluded: number;
  silhouette: number;
  profiles: VoterProfile[];
};

export type ScoreDistribution = {
  score: number;
  voteCount: number;
};

export type PresentationCategoryStats = {
  category: Category;
  averageScore: number | null;
  voteCount: number;
  distribution: ScoreDistribution[];
};

export type PresentationStats = {
  presentation: {
    id: number;
    title: string;
    author: string;
    abstract: string | null;
    type: Type;
    track: Track | null;
  };
  score: number | null;
  totalVotes: number;
  categories: PresentationCategoryStats[];
};

type GroupedPresentationVotes = {
  presentationId: number;
  type: Type;
  title: string;
  author: string;
  track: Track | null;
  categoryScores: Map<Category, { averageScore: number; voteCount: number }>;
};

const STATS_GROUPS: StatsGroup[] = ["applied", "theory", "poster"];

function groupFor(type: Type, track: Track | null): StatsGroup | null {
  if (type === presentationType.POSTER) return "poster";
  if (track === "applied" || track === "theory") return track;
  return null;
}

function roundedScore(score: number): number {
  return Math.round(score * 100) / 100;
}

function weightedScore(
  type: Type,
  categoryAverages: ReadonlyMap<Category, number | null>,
): number | null {
  const [first, second] = CATEGORIES_BY_TYPE[type];
  const firstAverage = categoryAverages.get(first);
  const secondAverage = categoryAverages.get(second);
  if (firstAverage == null || secondAverage == null) return null;
  return roundedScore(6 * firstAverage + 4 * secondAverage);
}

function leaderboardOrder(a: LeaderboardEntry, b: LeaderboardEntry): number {
  return (
    b.score - a.score ||
    b.voteCount - a.voteCount ||
    a.title.localeCompare(b.title, "pl")
  );
}

/** Condition for votes cast once their presentation's slot had started. */
function castAfterStart(options: StatsOptions) {
  return options.afterStart
    ? or(isNull(slots.id), gte(votes.updatedAt, slots.timestampStart))
    : undefined;
}

export class StatsService {
  constructor(private readonly db: DrizzleDb) {}

  async getLatestVoteEventId(): Promise<number> {
    const [result] = await this.db
      .select({ id: max(voteEvents.id) })
      .from(voteEvents);
    return result?.id ?? 0;
  }

  /**
   * `groups` limits which voters count (by role); the default is everyone.
   * Presentation totals are not affected.
   */
  async getOverview(
    groups: readonly VoterGroup[] = VOTER_GROUPS,
    options: StatsOptions = {},
  ): Promise<StatsOverview> {
    const voterRoles = and(
      inArray(users.role, rolesOfGroups(groups)),
      castAfterStart(options),
    );
    const [presentationTotals] = await this.db
      .select({ presentationCount: count() })
      .from(presentations);

    const [voteTotals] = await this.db
      .select({
        ratedPresentationCount:
          sql<number>`count(distinct ${votes.presentationId})`.mapWith(Number),
        participantCount: sql<number>`count(distinct ${votes.userId})`.mapWith(
          Number,
        ),
        totalVotes: count(),
      })
      .from(votes)
      .innerJoin(users, eq(users.id, votes.userId))
      .innerJoin(presentations, eq(presentations.id, votes.presentationId))
      .leftJoin(slots, eq(slots.id, presentations.slotId))
      .where(voterRoles);

    const groupedVotes = await this.db
      .select({
        presentationId: presentations.id,
        type: presentations.type,
        title: presentations.title,
        author: presentations.author,
        track: presentations.track,
        category: votes.category,
        averageScore: sql<number>`avg(${votes.score})`.mapWith(Number),
        voteCount: count(),
      })
      .from(presentations)
      .innerJoin(votes, eq(votes.presentationId, presentations.id))
      .innerJoin(users, eq(users.id, votes.userId))
      .leftJoin(slots, eq(slots.id, presentations.slotId))
      .where(voterRoles)
      .groupBy(presentations.id, votes.category);

    const presentationsById = new Map<number, GroupedPresentationVotes>();
    for (const row of groupedVotes) {
      const item = presentationsById.get(row.presentationId) ?? {
        presentationId: row.presentationId,
        type: row.type,
        title: row.title,
        author: row.author,
        track: row.track,
        categoryScores: new Map(),
      };
      item.categoryScores.set(row.category, {
        averageScore: row.averageScore,
        voteCount: row.voteCount,
      });
      presentationsById.set(row.presentationId, item);
    }

    const leaderboards = STATS_GROUPS.map((group) => {
      const entries: LeaderboardEntry[] = [];
      for (const item of presentationsById.values()) {
        if (groupFor(item.type, item.track) !== group) continue;

        const categoryScores = CATEGORIES_BY_TYPE[item.type].map((category) => {
          const result = item.categoryScores.get(category);
          if (!result) return null;
          return {
            category,
            averageScore: roundedScore(result.averageScore),
            voteCount: result.voteCount,
          };
        });
        const firstCategoryScore = categoryScores[0];
        const secondCategoryScore = categoryScores[1];
        if (!firstCategoryScore || !secondCategoryScore) continue;

        const score = weightedScore(
          item.type,
          new Map(
            [...item.categoryScores].map(([category, result]) => [
              category,
              result.averageScore,
            ]),
          ),
        );
        if (score === null) continue;

        entries.push({
          presentationId: item.presentationId,
          title: item.title,
          author: item.author,
          track: item.track,
          score,
          voteCount:
            firstCategoryScore.voteCount + secondCategoryScore.voteCount,
          categoryScores: [firstCategoryScore, secondCategoryScore],
        });
      }

      return { group, entries: entries.sort(leaderboardOrder) };
    });

    return {
      presentationCount: presentationTotals?.presentationCount ?? 0,
      ratedPresentationCount: voteTotals?.ratedPresentationCount ?? 0,
      participantCount: voteTotals?.participantCount ?? 0,
      totalVotes: voteTotals?.totalVotes ?? 0,
      leaderboards,
    };
  }

  async getPresentationStats(
    presentationId: number,
    groups: readonly VoterGroup[] = VOTER_GROUPS,
    options: StatsOptions = {},
  ): Promise<PresentationStats | null> {
    const [presentation] = await this.db
      .select({
        id: presentations.id,
        title: presentations.title,
        author: presentations.author,
        abstract: presentations.abstract,
        type: presentations.type,
        track: presentations.track,
      })
      .from(presentations)
      .where(eq(presentations.id, presentationId))
      .limit(1);

    if (!presentation) return null;

    const groupedScores = await this.db
      .select({
        category: votes.category,
        score: votes.score,
        voteCount: count(),
      })
      .from(votes)
      .innerJoin(users, eq(users.id, votes.userId))
      .innerJoin(presentations, eq(presentations.id, votes.presentationId))
      .leftJoin(slots, eq(slots.id, presentations.slotId))
      .where(
        and(
          eq(votes.presentationId, presentationId),
          inArray(users.role, rolesOfGroups(groups)),
          castAfterStart(options),
        ),
      )
      .groupBy(votes.category, votes.score);

    const rawAverages = new Map<Category, number | null>();
    const categories = CATEGORIES_BY_TYPE[presentation.type].map((category) => {
      const distribution = new Map<number, number>();
      for (const row of groupedScores) {
        if (row.category === category)
          distribution.set(row.score, row.voteCount);
      }

      const voteCount = [...distribution.values()].reduce(
        (total, votesForScore) => total + votesForScore,
        0,
      );
      const scoreTotal = [...distribution.entries()].reduce(
        (total, [score, votesForScore]) => total + score * votesForScore,
        0,
      );
      const average = voteCount === 0 ? null : scoreTotal / voteCount;
      rawAverages.set(category, average);

      return {
        category,
        averageScore: average === null ? null : roundedScore(average),
        voteCount,
        distribution: Array.from({ length: 6 }, (_, score) => ({
          score,
          voteCount: distribution.get(score) ?? 0,
        })),
      };
    });

    return {
      presentation: {
        ...presentation,
        track: presentation.track ?? null,
      },
      score: weightedScore(presentation.type, rawAverages),
      totalVotes: categories.reduce(
        (total, category) => total + category.voteCount,
        0,
      ),
      categories,
    };
  }

  /**
   * Votes over time, by the moment each current vote was last cast. Covers one
   * presentation, or all of them when `presentationId` is omitted.
   */
  async getVoteTimeline(
    groups: readonly VoterGroup[] = VOTER_GROUPS,
    options: StatsOptions = {},
    presentationId?: number,
  ): Promise<VoteTimeline> {
    const bucketMinutes = presentationId === undefined ? 60 : 5;
    const width = bucketMinutes * 60;
    const bucket =
      sql<number>`floor(extract(epoch from ${votes.updatedAt}) / ${sql.raw(String(width))})`.mapWith(
        Number,
      );

    const rows = await this.db
      .select({ bucket, votes: count() })
      .from(votes)
      .innerJoin(users, eq(users.id, votes.userId))
      .innerJoin(presentations, eq(presentations.id, votes.presentationId))
      .leftJoin(slots, eq(slots.id, presentations.slotId))
      .where(
        and(
          inArray(users.role, rolesOfGroups(groups)),
          castAfterStart(options),
          presentationId === undefined
            ? undefined
            : eq(votes.presentationId, presentationId),
        ),
      )
      .groupBy(bucket);

    let slotStart: Date | null = null;
    if (presentationId !== undefined) {
      const [slot] = await this.db
        .select({ start: slots.timestampStart })
        .from(presentations)
        .innerJoin(slots, eq(slots.id, presentations.slotId))
        .where(eq(presentations.id, presentationId))
        .limit(1);
      slotStart = slot?.start ?? null;
    }

    const byBucket = new Map(rows.map((r) => [r.bucket, r.votes]));
    const keys = [...byBucket.keys()];
    if (slotStart) keys.push(Math.floor(slotStart.getTime() / 1000 / width));
    const buckets: TimelineBucket[] = [];
    if (keys.length > 0) {
      const first = Math.min(...keys);
      const last = Math.max(...keys);
      for (let key = first; key <= last; key++) {
        buckets.push({
          start: new Date(key * width * 1000),
          votes: byBucket.get(key) ?? 0,
        });
      }
    }
    return { bucketMinutes, buckets, slotStart };
  }

  /**
   * Clusters voters by how alike they rated talks (posters are ignored) and links each
   * cluster to the presentations it rated highest and lowest relative to the
   * rest. Only aggregates are returned, never voter ids.
   */
  async getVoterProfiles(
    groups: readonly VoterGroup[] = VOTER_GROUPS,
    options: StatsOptions = {},
  ): Promise<VoterProfiles> {
    const rows = await this.db
      .select({
        userId: votes.userId,
        presentationId: votes.presentationId,
        score: votes.score,
        title: presentations.title,
        author: presentations.author,
        type: presentations.type,
        track: presentations.track,
      })
      .from(votes)
      .innerJoin(users, eq(users.id, votes.userId))
      .innerJoin(presentations, eq(presentations.id, votes.presentationId))
      .leftJoin(slots, eq(slots.id, presentations.slotId))
      .where(
        and(
          eq(presentations.type, presentationType.TALK),
          inArray(users.role, rolesOfGroups(groups)),
          castAfterStart(options),
        ),
      );

    // One score per voter and presentation: the mean of the categories.
    const sums = new Map<string, { sum: number; n: number }>();
    const meta = new Map<number, (typeof rows)[number]>();
    for (const row of rows) {
      const key = `${row.userId}:${row.presentationId}`;
      const acc = sums.get(key) ?? { sum: 0, n: 0 };
      acc.sum += row.score;
      acc.n++;
      sums.set(key, acc);
      meta.set(row.presentationId, row);
    }
    const ratings = [...sums].map(([key, { sum, n }]) => {
      const [userId, presentationId] = key.split(":").map(Number);
      return {
        userId: userId!,
        presentationId: presentationId!,
        score: sum / n,
      };
    });

    const { clusters, silhouette, excluded } = clusterVoters(ratings);
    const byUser = new Map<number, typeof ratings>();
    for (const r of ratings) {
      byUser.set(r.userId, [...(byUser.get(r.userId) ?? []), r]);
    }
    const clustered = new Set(clusters.flatMap((c) => c.members));

    const overall = new Map<number, { sum: number; n: number }>();
    for (const r of ratings) {
      if (!clustered.has(r.userId)) continue;
      const acc = overall.get(r.presentationId) ?? { sum: 0, n: 0 };
      acc.sum += r.score;
      acc.n++;
      overall.set(r.presentationId, acc);
    }

    const profiles = clusters.map(({ members }) => {
      const per = new Map<number, { sum: number; n: number }>();
      let total = 0;
      let count = 0;
      for (const userId of members) {
        for (const r of byUser.get(userId) ?? []) {
          const acc = per.get(r.presentationId) ?? { sum: 0, n: 0 };
          acc.sum += r.score;
          acc.n++;
          per.set(r.presentationId, acc);
          total += r.score;
          count++;
        }
      }
      const entries = [...per]
        .filter(([, { n }]) => n >= 2)
        .map(([presentationId, { sum, n }]) => {
          const info = meta.get(presentationId)!;
          const all = overall.get(presentationId)!;
          return {
            presentationId,
            title: info.title,
            author: info.author,
            type: info.type,
            track: info.track,
            clusterMean: roundedScore(sum / n),
            overallMean: roundedScore(all.sum / all.n),
            voters: n,
          };
        });
      const lift = (e: ProfilePresentation) => e.clusterMean - e.overallMean;
      return {
        size: members.length,
        averageScore: roundedScore(count === 0 ? 0 : total / count),
        favourites: entries
          .filter((e) => lift(e) > 0)
          .sort((a, b) => lift(b) - lift(a) || b.voters - a.voters)
          .slice(0, 5),
        disliked: entries
          .filter((e) => lift(e) < 0)
          .sort((a, b) => lift(a) - lift(b) || b.voters - a.voters)
          .slice(0, 5),
      };
    });

    return {
      votersClustered: clustered.size,
      votersExcluded: excluded,
      silhouette: roundedScore(silhouette),
      profiles,
    };
  }

  /**
   * Groups of voters who gave matching high scores to the same presentations
   * before those started. Only presentations with a slot can be voted on early.
   */
  async getCoVotingGroups(
    groups: readonly VoterGroup[] = VOTER_GROUPS,
    options: CoVotingOptions = DEFAULT_OPTIONS,
  ): Promise<CoVotingGroupStats[]> {
    const rows = await this.db
      .select({
        userId: votes.userId,
        presentationId: votes.presentationId,
        score: votes.score,
        title: presentations.title,
        author: presentations.author,
        early: sql<boolean>`${votes.updatedAt} < ${slots.timestampStart}`,
      })
      .from(votes)
      .innerJoin(users, eq(users.id, votes.userId))
      .innerJoin(presentations, eq(presentations.id, votes.presentationId))
      .innerJoin(slots, eq(slots.id, presentations.slotId))
      .where(inArray(users.role, rolesOfGroups(groups)));

    // One score per voter and presentation: the mean of the categories.
    type Cell = { sum: number; n: number; early: boolean };
    const cells = new Map<string, Cell>();
    const meta = new Map<number, { title: string; author: string }>();
    for (const row of rows) {
      const key = `${row.userId}:${row.presentationId}`;
      const cell = cells.get(key) ?? { sum: 0, n: 0, early: true };
      cell.sum += row.score;
      cell.n++;
      cell.early &&= row.early;
      cells.set(key, cell);
      meta.set(row.presentationId, { title: row.title, author: row.author });
    }
    const all = [...cells].map(([key, cell]) => {
      const [userId, presentationId] = key.split(":").map(Number);
      return {
        userId: userId!,
        presentationId: presentationId!,
        score: cell.sum / cell.n,
        early: cell.early,
      };
    });

    const found = findCoVotingGroups(
      all.filter((v) => v.early),
      options,
    );
    return found.map((group) => {
      const members = new Set(group.members);
      return {
        members: group.members,
        density: roundedScore(group.density),
        presentations: group.presentations.map(({ presentationId }) => {
          const votesOn = all.filter(
            (v) => v.presentationId === presentationId,
          );
          const inGroup = votesOn.filter(
            (v) =>
              members.has(v.userId) && v.early && v.score >= options.highScore,
          );
          const others = votesOn.filter((v) => !members.has(v.userId));
          const mean = (list: typeof votesOn) =>
            list.reduce((sum, v) => sum + v.score, 0) / list.length;
          const info = meta.get(presentationId)!;
          return {
            presentationId,
            title: info.title,
            author: info.author,
            members: inGroup.length,
            groupMean: roundedScore(mean(inGroup)),
            othersMean: others.length === 0 ? null : roundedScore(mean(others)),
            others: others.length,
          };
        }),
      };
    });
  }
}
