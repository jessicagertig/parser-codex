import { readFile } from "node:fs/promises";
import { renderMarkdown } from "../src/markdown.ts";

type Check = {
  name: string;
  run: () => void | Promise<void>;
};

const doubleTick = String.fromCharCode(96, 96);
const backslash = String.fromCharCode(92);

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) {
    throw new Error(message);
  }
}

function assertIncludes(value: string, expected: string, label: string): void {
  assert(value.includes(expected), `${label}: expected output to include ${JSON.stringify(expected)}`);
}

function assertNotIncludes(value: string, unexpected: string, label: string): void {
  assert(!value.includes(unexpected), `${label}: expected output not to include ${JSON.stringify(unexpected)}`);
}

function countMatches(value: string, pattern: RegExp): number {
  return [...value.matchAll(pattern)].length;
}

const checks: Check[] = [
  {
    name: "custom markdown syntax smoke",
    run: () => {
      const source = [
        "**bold**",
        "//italic//",
        "__underline__",
        "--strikethrough--",
        "",
        "  *bullet item",
        "  -numbered item",
        "    *deeper nested bullet",
        "",
        "[[https://www.example.com/|example]]",
        "{{https://i.imgur.com/hDEXSt7.jpg|hoverText|altText}}",
        "",
        "((clicked part of note|initially hidden part with **bold** and ((nested note|nested hidden text))))",
        "((note shorthand for only the + button thingy with no text))",
        "",
        ">>this is a quote<<",
        "===",
        `${doubleTick}inline code with **symbols**${doubleTick}`,
        "",
        "%%",
        "code block with **symbols**",
        "%%",
        "",
        "##spoiler##",
        `${backslash}**NOT bold${backslash}**`,
      ].join("\n");

      const html = renderMarkdown(source);

      [
        "<strong>bold</strong>",
        "<em>italic</em>",
        "<u>underline</u>",
        "<s>strikethrough</s>",
        '<ul class="md-list md-ul">',
        '<ol class="md-list md-ol">',
        'href="https://www.example.com/"',
        'class="md-image"',
        'title="hoverText"',
        'alt="altText"',
        'class="md-note"',
        'class="md-note-icon"',
        '<blockquote class="md-quote">this is a quote</blockquote>',
        '<hr class="md-hr" />',
        'class="md-inline-code"',
        '<pre class="md-code-block"><code>code block with **symbols**</code></pre>',
        'class="md-spoiler"',
        "**NOT bold**",
      ].forEach((expected) => assertIncludes(html, expected, "custom syntax smoke"));

      assert(countMatches(html, /data-note\b/g) >= 2, "custom syntax smoke: expected nested/shorthand notes");
      assertNotIncludes(html, "<strong>NOT bold</strong>", "custom syntax smoke");
    },
  },
  {
    name: "escape handling",
    run: () => {
      const html = renderMarkdown(`${backslash}**NOT bold${backslash}**`);
      assertIncludes(html, "**NOT bold**", "escape handling");
      assertNotIncludes(html, "<strong>NOT bold</strong>", "escape handling");
    },
  },
  {
    name: "default interactive markup",
    run: () => {
      const html = renderMarkdown(["##secret##", "", "((note|hidden))"].join("\n"));

      assertIncludes(html, "data-spoiler", "default interactive markup");
      assertIncludes(html, "data-spoiler-key", "default interactive markup");
      assertIncludes(html, 'aria-pressed="false"', "default interactive markup");
      assertNotIncludes(html, "is-revealed", "default interactive markup");

      assertIncludes(html, "data-note-key", "default interactive markup");
      assertIncludes(html, "data-note-body hidden", "default interactive markup");
      assertIncludes(html, 'aria-expanded="false"', "default interactive markup");
    },
  },
  {
    name: "code delimiter behavior",
    run: () => {
      const unclosedBlock = renderMarkdown(["before", "%%", "**not code**", "after"].join("\n"));
      assertNotIncludes(unclosedBlock, "md-code-block", "unclosed code block");
      assertIncludes(unclosedBlock, "<strong>not code</strong>", "unclosed code block");
      assertIncludes(unclosedBlock, "%%", "unclosed code block");

      const closedBlock = renderMarkdown(["%%", "**code**", "%%"].join("\n"));
      assertIncludes(closedBlock, "md-code-block", "closed code block");
      assertIncludes(closedBlock, "**code**", "closed code block");
      assertNotIncludes(closedBlock, "<strong>code</strong>", "closed code block");

      const inlineBackslash = renderMarkdown(`${doubleTick}path ends with ${backslash}${doubleTick}`);
      assertIncludes(inlineBackslash, "md-inline-code", "inline code backslash");
      assertIncludes(inlineBackslash, "path ends with \\", "inline code backslash");

      const inlineLiteral = renderMarkdown(`${doubleTick}**not bold**${doubleTick}`);
      assertIncludes(inlineLiteral, "**not bold**", "inline code literal markdown");
      assertNotIncludes(inlineLiteral, "<strong>not bold</strong>", "inline code literal markdown");

      const boldCode = renderMarkdown(`**${doubleTick}code${doubleTick}**`);
      assertIncludes(boldCode, "<strong><code", "bold inline code");
      assertIncludes(boldCode, "code</code></strong>", "bold inline code");
    },
  },
  {
    name: "static UI guards",
    run: async () => {
      const [css, indexHtml, mainTs] = await Promise.all([
        readFile("src/styles.css", "utf8"),
        readFile("index.html", "utf8"),
        readFile("src/main.ts", "utf8"),
      ]);

      assert(
        /\.md-spoiler:not\(\.is-revealed\) \.md-inline-code\s*\{[^}]*background:\s*transparent;[^}]*color:\s*transparent;/s.test(
          css,
        ),
        "static UI guards: unrevealed spoilers should mask inline code backgrounds",
      );
      assertNotIncludes(indexHtml, "aria-live", "static UI guards");
      assertIncludes(mainTs, "window.requestAnimationFrame", "static UI guards");
      assertIncludes(mainTs, "note.dataset.noteKey", "static UI guards");
      assertNotIncludes(mainTs, "revealedSpoilersByKey", "static UI guards");
    },
  },
];

for (const check of checks) {
  try {
    await check.run();
    console.log(`PASS ${check.name}`);
  } catch (error) {
    console.error(`FAIL ${check.name}`);
    throw error;
  }
}

console.log(`\n${checks.length} verification groups passed.`);
