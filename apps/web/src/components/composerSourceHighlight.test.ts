import { describe, expect, it } from "vite-plus/test";

import { inlineSourceRanges, sourceLineHighlights } from "./composerSourceHighlight";

function styled(line: string, kind: string) {
  return inlineSourceRanges(line)
    .filter((range) => range.kind === kind)
    .map((range) => line.slice(range.from, range.to));
}

describe("inlineSourceRanges", () => {
  it("styles spans including their delimiters and marks the delimiters", () => {
    const line = "a `code` and **bold** ~~gone~~ *it*";
    expect(styled(line, "code")).toEqual(["`code`"]);
    expect(styled(line, "bold")).toEqual(["**bold**"]);
    expect(styled(line, "strike")).toEqual(["~~gone~~"]);
    expect(styled(line, "italic")).toEqual(["*it*"]);
    expect(styled(line, "marker")).toEqual(["`", "`", "**", "**", "~~", "~~", "*", "*"]);
  });

  it("leaves unclosed, escaped and intraword delimiters unstyled", () => {
    expect(inlineSourceRanges("an `open span")).toEqual([]);
    expect(inlineSourceRanges("\\*not italic\\*")).toEqual([]);
    expect(inlineSourceRanges("node_modules and snake_case_name_")).toEqual([]);
  });

  it("does not style markers inside code", () => {
    expect(styled("`**x**`", "bold")).toEqual([]);
    expect(styled("``a ` **b** `` **c**", "bold")).toEqual(["**c**"]);
    expect(styled("``a ` **b** `` **c**", "code")).toEqual([]);
  });

  it("leaves a delimiter run that would close itself unstyled", () => {
    expect(inlineSourceRanges("The key sk-****abcd stopped working")).toEqual([]);
    expect(inlineSourceRanges("x~~~~y")).toEqual([]);
  });
});

describe("sourceLineHighlights", () => {
  it("treats fenced lines as code without inline styling", () => {
    const lines = ["```ts", "const a = `*b*`;", "```", "after *x*"];
    expect(sourceLineHighlights(lines).map((line) => line.kind)).toEqual([
      "code",
      "code",
      "code",
      null,
    ]);
    expect(sourceLineHighlights(lines)[1]!.ranges).toEqual([]);
  });

  it("marks block prefixes and styles the rest of the line", () => {
    const [heading, quote, task, hash] = sourceLineHighlights([
      "## Title `x`",
      "> quoted",
      "- [ ] todo",
      "#1234",
    ]);
    expect(heading!.kind).toBe("heading");
    expect(heading!.ranges).toContainEqual({ from: 0, to: 3, kind: "marker" });
    expect(heading!.ranges).toContainEqual({ from: 9, to: 12, kind: "code" });
    expect(quote!.kind).toBe("quote");
    expect(task!.ranges).toEqual([{ from: 0, to: 6, kind: "marker" }]);
    expect(hash).toEqual({ kind: null, ranges: [] });
  });
});
