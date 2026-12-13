import {
  parseVoterGroups,
  voterGroupsParam,
  type VoterGroup,
} from "./voter-group";

/** Which votes the statistics count. */
export type StatsFilter = {
  /** Whose votes count (by role). */
  groups: VoterGroup[];
  /** Drop votes last cast before the presentation's slot started. */
  afterStart: boolean;
};

/** Parses `?g=` (voter groups) and `?s=1` (only votes after the start). */
export function parseStatsFilter(params: URLSearchParams): StatsFilter {
  return {
    groups: parseVoterGroups(params.get("g")),
    afterStart: params.get("s") === "1",
  };
}

/** The query string (with leading `?`) for `filter`; empty for the default. */
export function statsQuery(filter: StatsFilter): string {
  const query = new URLSearchParams();
  const groups = voterGroupsParam(filter.groups);
  if (groups !== null) query.set("g", groups);
  if (filter.afterStart) query.set("s", "1");
  const text = query.toString();
  return text === "" ? "" : `?${text.replace(/%2C/g, ",")}`;
}

/** `href` carrying the whole filter in its query. */
export function withStatsFilter(href: string, filter: StatsFilter): string {
  return `${href}${statsQuery(filter)}`;
}
