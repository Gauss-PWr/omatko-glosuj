import type { Category } from "$lib/domain/vote";
import type { StatsGroup } from "$lib/server/services/stats";

export const groupLabel: Record<StatsGroup, string> = {
  applied: "Matematyka stosowana",
  theory: "Matematyka teoretyczna",
  poster: "Plakaty",
};

/** URL segment of each category's full ranking page. */
export const GROUP_SLUGS: readonly StatsGroup[] = [
  "theory",
  "applied",
  "poster",
];

export function categoryLabel(category: Category): string {
  switch (category) {
    case "t_1":
    case "p_1":
      return "Merytoryka";
    case "t_2":
      return "Forma";
    case "p_2":
      return "Estetyka";
  }
}

export function number(value: number): string {
  return value.toLocaleString("pl-PL");
}
