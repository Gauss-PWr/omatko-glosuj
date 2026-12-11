import { describe, expect, test } from "vitest";
import { renderExcerpt, renderInline, renderMarkdown } from "./markup";

describe("renderMarkdown", () => {
  test("renders inline and display math with KaTeX", () => {
    const html = renderMarkdown("Ciało $\\mathbb{Q}$:\n\n$$\n\\sqrt{2}\n$$");
    expect(html).toContain('class="katex"');
    expect(html).toContain('class="katex-display"');
    expect(html).not.toContain("$");
  });

  test("renders math glued to Polish suffixes", () => {
    expect(renderMarkdown("dla $n$-tej liczby")).toContain('class="katex"');
  });

  test("renders bold and paragraphs", () => {
    const html = renderMarkdown("**ważne**\n\ndrugi akapit");
    expect(html).toContain("<strong>ważne</strong>");
    expect(html.match(/<p>/g)).toHaveLength(2);
  });

  test("escapes raw HTML", () => {
    const html = renderMarkdown('<img src=x onerror="alert(1)"> tekst');
    expect(html).not.toContain("<img");
    expect(html).toContain("&lt;img");
  });

  test("drops javascript: links but keeps their text", () => {
    const html = renderMarkdown("[klik](javascript:alert(1))");
    expect(html).not.toMatch(/<a[\s>]/);
    expect(html).toContain("klik");
  });

  test("keeps http links, opened in a new tab", () => {
    expect(renderMarkdown("[PWr](https://pwr.edu.pl)")).toContain(
      '<a href="https://pwr.edu.pl" target="_blank" rel="noreferrer noopener">PWr</a>',
    );
  });

  test("refuses KaTeX \\href", () => {
    const html = renderMarkdown("$\\href{javascript:alert(1)}{x}$");
    expect(html).not.toContain("href=");
    expect(html).not.toMatch(/<a[\s>]/);
  });

  test("does not throw on invalid LaTeX", () => {
    expect(() => renderMarkdown("$\\frac{1}{$")).not.toThrow();
  });
});

describe("renderInline", () => {
  test("renders a title without a paragraph", () => {
    const html = renderInline("Twierdzenie o $r$ kolorach");
    expect(html).toContain('class="katex"');
    expect(html).not.toContain("<p>");
  });
});

describe("renderExcerpt", () => {
  test("closes bold cut by the word limit", () => {
    expect(renderExcerpt("**bardzo ważne słowa** reszta", 2)).toContain(
      "<strong>bardzo ważne…</strong>",
    );
  });

  test("shows display math inline", () => {
    expect(renderExcerpt("wzór $$a+b$$ koniec")).not.toContain("katex-display");
  });
});
