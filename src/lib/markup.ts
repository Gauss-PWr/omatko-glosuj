import { Marked, type Tokens } from "marked";
import markedKatex from "marked-katex-extension";
import { excerpt } from "./excerpt";

// Titles and abstracts come from contributors, so markup is limited to
// Markdown and KaTeX: raw HTML is escaped, links must be http(s) or mailto,
// images become their alt text. KaTeX keeps `trust` off, so \href and the
// \html* commands are refused.

const ESCAPES: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
};

function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (c) => ESCAPES[c]!);
}

const SAFE_HREF = /^(https?:|mailto:)/i;

const marked = new Marked(
  markedKatex({
    throwOnError: false,
    // Polish text glues suffixes to formulas ("$n$-tej") and authors write
    // "$ x$", so do not require spaces around the dollars.
    nonStandard: true,
    strict: false,
  }),
  {
    gfm: true,
    breaks: true,
    renderer: {
      html(token: Tokens.HTML | Tokens.Tag) {
        return escapeHtml(token.text);
      },
      image(token: Tokens.Image) {
        return escapeHtml(token.text);
      },
      link(token: Tokens.Link) {
        const text = this.parser.parseInline(token.tokens);
        if (!SAFE_HREF.test(token.href)) return text;
        return `<a href="${escapeHtml(token.href)}" target="_blank" rel="noreferrer noopener">${text}</a>`;
      },
    },
  },
);

/** Markdown with LaTeX math as block HTML (paragraphs, lists, display math). */
export function renderMarkdown(text: string): string {
  return marked.parse(text, { async: false });
}

/** Markdown with LaTeX math as inline HTML, for titles and one-line text. */
export function renderInline(text: string): string {
  return marked.parseInline(text, { async: false });
}

/** One-line excerpt of a Markdown abstract as inline HTML. */
export function renderExcerpt(text: string, maxWords?: number): string {
  // Display math would break the line; show it inline in a teaser.
  let cut = excerpt(text, maxWords).replace(/\$\$([^$]+)\$\$/g, "$$$1$");
  // A cut can split a **bold** run; close it so the markers do not show.
  if ((cut.match(/\*\*/g)?.length ?? 0) % 2 === 1) cut += "**";
  return renderInline(cut);
}
