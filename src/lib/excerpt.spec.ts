import { describe, expect, test } from "vitest";
import { excerpt } from "./excerpt";

describe("excerpt", () => {
  test("keeps short text, collapsing whitespace", () => {
    expect(excerpt("  a \n\n b\tc ", 5)).toBe("a b c");
  });

  test("cuts at the word limit and adds an ellipsis", () => {
    expect(excerpt("one two three four", 3)).toBe("one two three…");
  });

  test("does not cut text of exactly the limit", () => {
    expect(excerpt("one two three", 3)).toBe("one two three");
  });

  test("drops trailing punctuation before the ellipsis", () => {
    expect(excerpt("one two, three four", 2)).toBe("one two…");
  });

  test("handles empty text", () => {
    expect(excerpt("   ")).toBe("");
  });
});

describe("excerpt with LaTeX", () => {
  test("counts a formula with spaces as one word", () => {
    expect(excerpt("niech $ u_t = \\Delta u $ oraz x", 2)).toBe(
      "niech $ u_t = \\Delta u $…",
    );
  });

  test("keeps suffixes glued to a formula", () => {
    expect(excerpt("dla $n$-tej liczby", 5)).toBe("dla $n$-tej liczby");
  });

  test("flattens display math onto one line", () => {
    expect(excerpt("wzór $$\na + b\n$$ koniec", 5)).toBe(
      "wzór $$ a + b $$ koniec",
    );
  });
});
