// A word is a run of non-space characters, where a `$…$` or `$$…$$` formula
// counts as part of the word even when it contains spaces, so a cut never
// splits LaTeX math.
const WORD = /(?:\$\$[^$]+\$\$|\$[^$\n]+\$|[^\s$]|\$)+/g;

/** First `maxWords` words of `text` on one line, with "…" when cut. */
export function excerpt(text: string, maxWords = 50): string {
  const words = (text.match(WORD) ?? []).map((w) => w.replace(/\s+/g, " "));
  if (words.length <= maxWords) return words.join(" ");
  return `${words
    .slice(0, maxWords)
    .join(" ")
    .replace(/[.,;:–—-]+$/, "")}…`;
}
