import type { Role } from "./user";

/**
 * Whose votes a ranking counts. Admins organise the event, so their votes
 * count with staff.
 */
export const voterGroup = {
  ATTENDEE: "attendee",
  STAFF: "staff",
  HELPER: "helper",
} as const;

export type VoterGroup = (typeof voterGroup)[keyof typeof voterGroup];

/** Canonical order, used for filters and URLs. */
export const VOTER_GROUPS: readonly VoterGroup[] = [
  voterGroup.ATTENDEE,
  voterGroup.STAFF,
  voterGroup.HELPER,
];

/** What the rankings show unless a filter is chosen. */
export const DEFAULT_VOTER_GROUPS: readonly VoterGroup[] = [
  voterGroup.ATTENDEE,
];

export const ROLES_OF_GROUP: Record<VoterGroup, readonly Role[]> = {
  attendee: ["attendee"],
  staff: ["staff", "admin"],
  helper: ["helper"],
};

export const VOTER_GROUP_LABEL: Record<VoterGroup, string> = {
  attendee: "Uczestnicy",
  staff: "Sztab",
  helper: "Pomoc",
};

export function rolesOfGroups(groups: readonly VoterGroup[]): Role[] {
  return groups.flatMap((group) => ROLES_OF_GROUP[group]);
}

/** Parses `?g=attendee,staff`; unknown or empty input gives the default. */
export function parseVoterGroups(param: string | null): VoterGroup[] {
  const wanted = new Set((param ?? "").split(","));
  const groups = VOTER_GROUPS.filter((group) => wanted.has(group));
  return groups.length > 0 ? groups : [...DEFAULT_VOTER_GROUPS];
}

/** The `g` value for `groups`, or null for the default (keeps URLs clean). */
export function voterGroupsParam(groups: readonly VoterGroup[]): string | null {
  const canonical = VOTER_GROUPS.filter((group) => groups.includes(group));
  const isDefault =
    canonical.length === DEFAULT_VOTER_GROUPS.length &&
    canonical.every((group, i) => group === DEFAULT_VOTER_GROUPS[i]);
  return isDefault ? null : canonical.join(",");
}

/** Selection after clicking `group`; at least one group always stays on. */
export function toggleVoterGroup(
  groups: readonly VoterGroup[],
  group: VoterGroup,
): VoterGroup[] {
  const next = groups.includes(group)
    ? groups.filter((g) => g !== group)
    : [...groups, group];
  return next.length > 0
    ? VOTER_GROUPS.filter((g) => next.includes(g))
    : [...groups];
}

/** `href` with the group selection kept in its query (omitted for the default). */
export function withVoterGroups(
  href: string,
  groups: readonly VoterGroup[],
): string {
  const param = voterGroupsParam(groups);
  return param === null ? href : `${href}?g=${param}`;
}
