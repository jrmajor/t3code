import { Extension } from "@tiptap/core";
import type { Node as ProseMirrorNode } from "@tiptap/pm/model";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";

import {
  isClosingFence,
  parseOpeningFence,
} from "@t3tools/client-runtime/composer-editor/rich-text-doc";

export type SourceInlineKind = "marker" | "bold" | "italic" | "strike" | "code";
export type SourceLineKind = "heading" | "quote" | "code";

export interface SourceInlineRange {
  from: number;
  to: number;
  kind: SourceInlineKind;
}

export interface SourceLineHighlight {
  kind: SourceLineKind | null;
  ranges: SourceInlineRange[];
}

/**
 * Mirrors `parseInlineMarkdown`'s delimiter rules, but reports where each span
 * and its delimiters sit instead of stripping them, so the delimiters stay
 * editable text and are only styled.
 */
export function inlineSourceRanges(text: string, offset = 0): SourceInlineRange[] {
  const ranges: SourceInlineRange[] = [];
  const stack: { delimiter: string; mark: SourceInlineKind; start: number }[] = [];
  const pushSpan = (start: number, end: number, length: number, kind: SourceInlineKind) => {
    ranges.push(
      { from: offset + start, to: offset + end + length, kind },
      { from: offset + start, to: offset + start + length, kind: "marker" },
      { from: offset + end, to: offset + end + length, kind: "marker" },
    );
  };
  let index = 0;
  while (index < text.length) {
    const char = text[index]!;
    if (char === "\\") {
      index += 2;
      continue;
    }
    if (char === "`") {
      let open = index;
      while (text[open] === "`") open += 1;
      const length = open - index;
      let close = -1;
      for (let at = open; at < text.length;) {
        let end = at;
        while (text[end] === "`") end += 1;
        if (end - at === length) {
          close = at;
          break;
        }
        at = Math.max(end, at + 1);
      }
      if (close === -1) {
        index = open;
      } else if (length === 1) {
        pushSpan(index, close, 1, "code");
        index = close + 1;
      } else {
        index = close + length;
      }
      continue;
    }
    if (char !== "*" && char !== "_" && char !== "~") {
      index += 1;
      continue;
    }
    let end = index;
    while (text[end] === char) end += 1;
    const before = text[index - 1] ?? "";
    const after = text[end] ?? "";
    const canClose = before !== "" && !/\s/.test(before) && (char !== "_" || !/\w/.test(after));
    const canOpen = after !== "" && !/\s/.test(after) && (char !== "_" || !/\w/.test(before));
    const runStart = index;
    while (index < end) {
      const top = stack.at(-1);
      const opensNestedBold =
        top?.mark === "italic" &&
        end - index === 2 &&
        canOpen &&
        (char === "*" || char === "_") &&
        !stack.some((frame) => frame.mark === "bold");
      if (
        !opensNestedBold &&
        canClose &&
        top &&
        top.start < runStart &&
        text.startsWith(top.delimiter, index) &&
        index + top.delimiter.length <= end
      ) {
        stack.pop();
        pushSpan(top.start, index, top.delimiter.length, top.mark);
        index += top.delimiter.length;
      } else if (canOpen && (char !== "~" || end - index >= 2)) {
        const length = char === "~" || end - index >= 2 ? 2 : 1;
        const mark = char === "~" ? "strike" : length === 2 ? "bold" : "italic";
        if (stack.some((frame) => frame.mark === mark)) {
          index = end;
          continue;
        }
        stack.push({ delimiter: char.repeat(length), mark, start: index });
        index += length;
      } else {
        index = end;
      }
    }
  }
  return ranges;
}

const RULE = /^([-*_])(?:[ \t]*\1){2,}[ \t]*\r?$/;
const LINE_PREFIXES = [
  [/^#{1,6}[ \t]+/, "heading"],
  [/^>[ \t]*/, "quote"],
  [/^[ \t]*(?:[-*+]|\d{1,9}[.)])[ \t]+(?:\[[ xX]\](?=[ \t]|$)[ \t]*)?/, null],
] as const;

/**
 * Line grammar matches the rich composer's block parsing (fences, rules,
 * headings, quotes, list and task markers), so both modes read a draft alike.
 */
export function sourceLineHighlights(lines: readonly string[]): SourceLineHighlight[] {
  let fence: string | null = null;
  return lines.map((line) => {
    const whole: SourceInlineRange[] = [{ from: 0, to: line.length, kind: "marker" }];
    if (fence) {
      if (!isClosingFence(line, fence)) return { kind: "code", ranges: [] };
      fence = null;
      return { kind: "code", ranges: whole };
    }
    const opening = parseOpeningFence(line);
    if (opening) {
      fence = opening.fence;
      return { kind: "code", ranges: whole };
    }
    if (RULE.test(line)) return { kind: null, ranges: whole };
    for (const [pattern, kind] of LINE_PREFIXES) {
      const length = pattern.exec(line)?.[0].length;
      if (length === undefined) continue;
      return {
        kind,
        ranges: [
          { from: 0, to: length, kind: "marker" },
          ...inlineSourceRanges(line.slice(length), length),
        ],
      };
    }
    return { kind: null, ranges: inlineSourceRanges(line) };
  });
}

function sourceDecorations(doc: ProseMirrorNode): DecorationSet {
  const blocks: { node: ProseMirrorNode; pos: number }[] = [];
  doc.forEach((node, pos) => {
    if (node.isTextblock) blocks.push({ node, pos });
  });
  // Chips are one-position leaves; a placeholder keeps text offsets equal to
  // document offsets inside each line.
  const lines = blocks.map(({ node }) => node.textBetween(0, node.content.size, "", "￼"));
  const decorations: Decoration[] = [];
  sourceLineHighlights(lines).forEach(({ kind, ranges }, index) => {
    const { node, pos } = blocks[index]!;
    if (kind) {
      decorations.push(
        Decoration.node(pos, pos + node.nodeSize, { class: `composer-source-${kind}` }),
      );
    }
    for (const range of ranges) {
      if (range.to <= range.from) continue;
      decorations.push(
        Decoration.inline(pos + 1 + range.from, pos + 1 + range.to, {
          class: `composer-source-${range.kind}`,
        }),
      );
    }
  });
  return DecorationSet.create(doc, decorations);
}

const composerSourceHighlightKey = new PluginKey<DecorationSet>("composerSourceHighlight");

/**
 * Plain mode keeps every Markdown character as editable text. This only adds
 * styling classes over it, so the caret, Backspace and the sent prompt all
 * see exactly what was typed.
 */
export const ComposerSourceHighlightExtension = Extension.create({
  name: "composerSourceHighlight",
  addProseMirrorPlugins() {
    return [
      new Plugin<DecorationSet>({
        key: composerSourceHighlightKey,
        state: {
          init: (_, state) => sourceDecorations(state.doc),
          apply: (tr, old) => (tr.docChanged ? sourceDecorations(tr.doc) : old),
        },
        props: {
          decorations: (state) => composerSourceHighlightKey.getState(state),
        },
      }),
    ];
  },
});
