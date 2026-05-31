type ListKind = "ul" | "ol";

interface ListLine {
  indent: number;
  kind: ListKind;
  content: string;
}

interface ListNode extends ListLine {
  children: ListNode[];
}

const ESCAPABLE_MARKERS = [
  "===",
  "**",
  "//",
  "__",
  "--",
  "[[",
  "]]",
  "{{",
  "}}",
  "((",
  "))",
  ">>",
  "<<",
  "``",
  "%%",
  "##",
  "|",
].sort((a, b) => b.length - a.length);

export function renderMarkdown(markdown: string): string {
  const normalized = markdown.replace(/\r\n?/g, "\n");
  return renderBlocks(normalized);
}

function renderBlocks(markdown: string): string {
  const lines = markdown.split("\n");
  const html: string[] = [];
  let index = 0;

  while (index < lines.length) {
    const line = lines[index];

    if (line.trim() === "") {
      index += 1;
      continue;
    }

    const codeBlock = consumeCodeBlock(lines, index);
    if (codeBlock) {
      html.push(`<pre class="md-code-block"><code>${escapeHtml(codeBlock.code)}</code></pre>`);
      index = codeBlock.nextIndex;
      continue;
    }

    if (line.trim() === "===") {
      html.push('<hr class="md-hr" />');
      index += 1;
      continue;
    }

    if (isListLine(line)) {
      const result = consumeList(lines, index);
      html.push(renderList(result.lines));
      index = result.nextIndex;
      continue;
    }

    const paragraphLines: string[] = [];
    while (index < lines.length) {
      const candidate = lines[index];
      if (
        candidate.trim() === "" ||
        consumeCodeBlock(lines, index) ||
        candidate.trim() === "===" ||
        isListLine(candidate)
      ) {
        break;
      }

      paragraphLines.push(candidate);
      index += 1;
    }

    html.push(`<div class="md-paragraph">${parseInline(paragraphLines.join("\n"))}</div>`);
  }

  return html.join("");
}

function consumeCodeBlock(lines: string[], startIndex: number): { code: string; nextIndex: number } | null {
  const firstLine = lines[startIndex];
  if (!isCodeBlockOpening(firstLine)) {
    return null;
  }

  const openingIndex = firstLine.indexOf("%%");
  const afterOpening = firstLine.slice(openingIndex + 2);
  const sameLineClose = afterOpening.indexOf("%%");

  if (sameLineClose >= 0) {
    return {
      code: afterOpening.slice(0, sameLineClose).trim(),
      nextIndex: startIndex + 1,
    };
  }

  const codeLines: string[] = [];
  if (afterOpening.trim() !== "") {
    codeLines.push(afterOpening.replace(/^ /, ""));
  }

  let index = startIndex + 1;
  while (index < lines.length) {
    const closeIndex = lines[index].indexOf("%%");
    if (closeIndex >= 0) {
      codeLines.push(lines[index].slice(0, closeIndex));
      return {
        code: trimOneBoundaryNewline(codeLines.join("\n")),
        nextIndex: index + 1,
      };
    }

    codeLines.push(lines[index]);
    index += 1;
  }

  return null;
}

function consumeList(lines: string[], startIndex: number): { lines: ListLine[]; nextIndex: number } {
  const listLines: ListLine[] = [];
  let index = startIndex;

  while (index < lines.length && isListLine(lines[index])) {
    const parsed = parseListLine(lines[index]);
    if (parsed) {
      listLines.push(parsed);
    }
    index += 1;
  }

  return { lines: listLines, nextIndex: index };
}

function renderList(lines: ListLine[]): string {
  if (lines.length === 0) {
    return "";
  }

  const minIndent = Math.min(...lines.map((line) => line.indent));
  const roots: ListNode[] = [];
  const stack: ListNode[] = [];

  for (const line of lines) {
    const node: ListNode = {
      ...line,
      indent: Math.max(0, line.indent - minIndent),
      children: [],
    };

    while (stack.length > 0 && stack[stack.length - 1].indent >= node.indent) {
      stack.pop();
    }

    const parent = stack[stack.length - 1];
    if (parent) {
      parent.children.push(node);
    } else {
      roots.push(node);
    }

    stack.push(node);
  }

  return renderListGroups(roots);
}

function renderListGroups(nodes: ListNode[]): string {
  let html = "";
  let index = 0;

  while (index < nodes.length) {
    const kind = nodes[index].kind;
    const tagName = kind;
    const group: ListNode[] = [];

    while (index < nodes.length && nodes[index].kind === kind) {
      group.push(nodes[index]);
      index += 1;
    }

    html += `<${tagName} class="md-list md-${kind}">`;
    for (const node of group) {
      html += `<li>${parseInline(node.content)}${renderListGroups(node.children)}</li>`;
    }
    html += `</${tagName}>`;
  }

  return html;
}

function parseInline(input: string): string {
  let html = "";
  let index = 0;

  while (index < input.length) {
    const escaped = consumeEscape(input, index);
    if (escaped) {
      html += escapeHtml(escaped.text).replace(/\n/g, "<br />");
      index = escaped.nextIndex;
      continue;
    }

    if (input.startsWith("``", index)) {
      const closeIndex = findLiteralClosingDelimiter(input, index + 2, "``");
      if (closeIndex >= 0) {
        html += `<code class="md-inline-code">${escapeHtml(input.slice(index + 2, closeIndex))}</code>`;
        index = closeIndex + 2;
        continue;
      }
    }

    if (input.startsWith("[[", index)) {
      const closeIndex = findClosingDelimiter(input, index + 2, "]]");
      if (closeIndex >= 0) {
        html += renderLink(input.slice(index + 2, closeIndex));
        index = closeIndex + 2;
        continue;
      }
    }

    if (input.startsWith("{{", index)) {
      const closeIndex = findClosingDelimiter(input, index + 2, "}}");
      if (closeIndex >= 0) {
        html += renderImage(input.slice(index + 2, closeIndex));
        index = closeIndex + 2;
        continue;
      }
    }

    if (input.startsWith("((", index)) {
      const closeIndex = findClosingDelimiter(input, index + 2, "))", "((", true);
      if (closeIndex >= 0) {
        html += renderNote(input.slice(index + 2, closeIndex));
        index = closeIndex + 2;
        continue;
      }
    }

    if (input.startsWith(">>", index)) {
      const closeIndex = findClosingDelimiter(input, index + 2, "<<");
      if (closeIndex >= 0) {
        html += `<blockquote class="md-quote">${parseInline(input.slice(index + 2, closeIndex))}</blockquote>`;
        index = closeIndex + 2;
        continue;
      }
    }

    const paired = renderPairedInline(input, index);
    if (paired) {
      html += paired.html;
      index = paired.nextIndex;
      continue;
    }

    html += escapeHtml(input[index]).replace(/\n/g, "<br />");
    index += 1;
  }

  return html;
}

function renderPairedInline(input: string, index: number): { html: string; nextIndex: number } | null {
  const pairs: Array<{ delimiter: string; open: string; close: string }> = [
    { delimiter: "**", open: "<strong>", close: "</strong>" },
    { delimiter: "//", open: "<em>", close: "</em>" },
    { delimiter: "__", open: "<u>", close: "</u>" },
    { delimiter: "--", open: "<s>", close: "</s>" },
  ];

  for (const pair of pairs) {
    if (!input.startsWith(pair.delimiter, index)) {
      continue;
    }

    const closeIndex = findClosingDelimiter(input, index + pair.delimiter.length, pair.delimiter);
    if (closeIndex < 0) {
      return null;
    }

    return {
      html: `${pair.open}${parseInline(input.slice(index + pair.delimiter.length, closeIndex))}${pair.close}`,
      nextIndex: closeIndex + pair.delimiter.length,
    };
  }

  if (input.startsWith("##", index)) {
    const closeIndex = findClosingDelimiter(input, index + 2, "##");
    if (closeIndex < 0) {
      return null;
    }

    const content = input.slice(index + 2, closeIndex);
    return {
      html: `<span class="md-spoiler" data-spoiler data-spoiler-key="${escapeAttribute(stableKey(content))}" role="button" tabindex="0" aria-pressed="false">${parseInline(content)}</span>`,
      nextIndex: closeIndex + 2,
    };
  }

  return null;
}

function renderLink(content: string): string {
  const [rawUrl, ...labelParts] = content.split("|");
  const url = sanitizeUrl(rawUrl);
  const labelSource = labelParts.length > 0 ? labelParts.join("|") : rawUrl;
  const label = parseInline(labelSource.trim() || rawUrl.trim());

  if (!url) {
    return `<span class="md-broken-link">${label}</span>`;
  }

  return `<a class="md-link" href="${escapeAttribute(url)}" target="_blank" rel="noopener noreferrer">${label}</a>`;
}

function renderImage(content: string): string {
  const [rawUrl = "", hoverText = "", altText = ""] = content.split("|");
  const url = sanitizeUrl(rawUrl);

  if (!url) {
    return `<span class="md-broken-image">${escapeHtml(altText || hoverText || rawUrl)}</span>`;
  }

  return [
    `<img class="md-image"`,
    ` src="${escapeAttribute(url)}"`,
    ` title="${escapeAttribute(hoverText.trim())}"`,
    ` alt="${escapeAttribute(altText.trim())}"`,
    ` loading="lazy"`,
    ` />`,
  ].join("");
}

function renderNote(content: string): string {
  const split = splitTopLevelNote(content);
  const triggerSource = split.trigger.trim();
  const bodySource = split.body.trim();
  const triggerHtml = triggerSource === "" ? "" : `<span class="md-note-label">${parseInline(triggerSource)}</span>`;
  const keySource = triggerSource || content;

  return [
    `<span class="md-note" data-note data-note-key="${escapeAttribute(stableKey(keySource))}">`,
    `<span class="md-note-toggle" data-note-toggle role="button" tabindex="0" aria-expanded="false">${triggerHtml}<span class="md-note-icon" data-note-icon aria-hidden="true">+</span></span>`,
    `<span class="md-note-body" data-note-body hidden>${renderBlocks(bodySource)}</span>`,
    "</span>",
  ].join("");
}

function splitTopLevelNote(content: string): { trigger: string; body: string } {
  let index = 0;

  while (index < content.length) {
    const escaped = consumeEscape(content, index);
    if (escaped) {
      index = escaped.nextIndex;
      continue;
    }

    if (content.startsWith("``", index)) {
      const closeIndex = findLiteralClosingDelimiter(content, index + 2, "``");
      index = closeIndex >= 0 ? closeIndex + 2 : index + 2;
      continue;
    }

    if (content.startsWith("[[", index)) {
      const closeIndex = findClosingDelimiter(content, index + 2, "]]");
      index = closeIndex >= 0 ? closeIndex + 2 : index + 2;
      continue;
    }

    if (content.startsWith("{{", index)) {
      const closeIndex = findClosingDelimiter(content, index + 2, "}}");
      index = closeIndex >= 0 ? closeIndex + 2 : index + 2;
      continue;
    }

    if (content.startsWith("((", index)) {
      const closeIndex = findClosingDelimiter(content, index + 2, "))", "((", true);
      index = closeIndex >= 0 ? closeIndex + 2 : index + 2;
      continue;
    }

    if (content[index] === "|") {
      return {
        trigger: content.slice(0, index),
        body: content.slice(index + 1),
      };
    }

    index += 1;
  }

  return {
    trigger: "",
    body: content,
  };
}

function findClosingDelimiter(
  input: string,
  startIndex: number,
  closeDelimiter: string,
  openDelimiter?: string,
  allowNesting = false,
): number {
  let index = startIndex;
  let depth = 0;

  while (index < input.length) {
    const escaped = consumeEscape(input, index);
    if (escaped) {
      index = escaped.nextIndex;
      continue;
    }

    if (closeDelimiter !== "``" && input.startsWith("``", index)) {
      const closeCodeIndex = findLiteralClosingDelimiter(input, index + 2, "``");
      if (closeCodeIndex >= 0) {
        index = closeCodeIndex + 2;
        continue;
      }
    }

    if (allowNesting && openDelimiter && input.startsWith(openDelimiter, index)) {
      depth += 1;
      index += openDelimiter.length;
      continue;
    }

    if (input.startsWith(closeDelimiter, index)) {
      if (depth === 0) {
        return index;
      }

      depth -= 1;
      index += closeDelimiter.length;
      continue;
    }

    index += 1;
  }

  return -1;
}

function findLiteralClosingDelimiter(input: string, startIndex: number, delimiter: string): number {
  return input.indexOf(delimiter, startIndex);
}

function consumeEscape(input: string, index: number): { text: string; nextIndex: number } | null {
  if (input[index] !== "\\") {
    return null;
  }

  const afterSlash = index + 1;
  for (const marker of ESCAPABLE_MARKERS) {
    if (input.startsWith(marker, afterSlash)) {
      return {
        text: marker,
        nextIndex: afterSlash + marker.length,
      };
    }
  }

  if (afterSlash < input.length) {
    return {
      text: input[afterSlash],
      nextIndex: afterSlash + 1,
    };
  }

  return {
    text: "\\",
    nextIndex: index + 1,
  };
}

function isCodeBlockOpening(line: string): boolean {
  return line.trimStart().startsWith("%%");
}

function isListLine(line: string): boolean {
  return parseListLine(line) !== null;
}

function parseListLine(line: string): ListLine | null {
  const match = /^(\s*)([*-])(?!\2)\s*(.+)$/.exec(line);
  if (!match) {
    return null;
  }

  return {
    indent: visualIndent(match[1]),
    kind: match[2] === "*" ? "ul" : "ol",
    content: match[3],
  };
}

function visualIndent(indent: string): number {
  return indent.replace(/\t/g, "    ").length;
}

function sanitizeUrl(value: string): string | null {
  const trimmed = value.trim();
  if (trimmed === "") {
    return null;
  }

  try {
    const baseUrl = typeof window === "undefined" ? "http://localhost/" : window.location.href;
    const url = new URL(trimmed, baseUrl);
    if (url.protocol === "http:" || url.protocol === "https:" || url.protocol === "mailto:") {
      return url.href;
    }
  } catch {
    return null;
  }

  return null;
}

function trimOneBoundaryNewline(value: string): string {
  return value.replace(/^\n/, "").replace(/\n$/, "");
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function escapeAttribute(value: string): string {
  return escapeHtml(value).replace(/`/g, "&#96;");
}

function stableKey(value: string): string {
  let hash = 2166136261;

  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }

  return (hash >>> 0).toString(36);
}
