import "./styles.css";
import { renderMarkdown } from "./markdown";

const sampleMarkdown = `**bold**
//italic//
__underline__
--strikethrough--

  *bullet item
  -numbered item
    *deeper nested bullet

[[https://www.example.com/|example]]
{{https://i.imgur.com/hDEXSt7.jpg|hoverText|altText}}

((clicked part of note|initially hidden part with **bold**, [[https://www.example.com/|a link]], and ((nested note|nested hidden text))))
((note shorthand for only the + button thingy with no text))

>>this is a quote<<
===
\`\`inline code with **symbols**\`\`

%%
code block with **symbols**
  /\\_/\\\\
 ( o.o )
  > ^ <
%%

##spoiler##
\\**NOT bold\\**`;

const input = document.querySelector<HTMLTextAreaElement>("#markdown-input");
const preview = document.querySelector<HTMLDivElement>("#markdown-preview");

if (!input || !preview) {
  throw new Error("Markdown editor elements are missing.");
}

const editorInput = input;
const previewPane = preview;
const storedMarkdown = window.localStorage.getItem("live-markdown-source");
editorInput.value = storedMarkdown ?? sampleMarkdown;

interface PreviewState {
  openNotesByKey: Map<string, boolean[]>;
}

let hasRenderedPreview = false;
let pendingRenderId = 0;
let pendingStorageSaveId = 0;
let shouldResetInteractiveState = false;

function render(): void {
  const nextHtml = renderMarkdown(editorInput.value);

  if (!hasRenderedPreview) {
    previewPane.innerHTML = nextHtml;
    hasRenderedPreview = true;
  } else {
    const previewState = shouldResetInteractiveState ? null : capturePreviewState(previewPane);
    morphHtml(previewPane, nextHtml);
    if (previewState) {
      restorePreviewState(previewPane, previewState);
    }
  }

  shouldResetInteractiveState = false;
}

function scheduleRender(): void {
  if (pendingRenderId !== 0) {
    window.cancelAnimationFrame(pendingRenderId);
  }

  pendingRenderId = window.requestAnimationFrame(() => {
    pendingRenderId = 0;
    render();
  });
}

function scheduleStorageSave(): void {
  if (pendingStorageSaveId !== 0) {
    window.clearTimeout(pendingStorageSaveId);
  }

  pendingStorageSaveId = window.setTimeout(() => {
    pendingStorageSaveId = 0;
    window.localStorage.setItem("live-markdown-source", editorInput.value);
  }, 250);
}

function morphHtml(container: HTMLElement, html: string): void {
  const template = document.createElement("template");
  template.innerHTML = html;
  morphChildren(container, template.content);
}

function morphChildren(currentParent: Node, nextParent: Node): void {
  let currentNode = currentParent.firstChild;
  let nextNode = nextParent.firstChild;

  while (nextNode) {
    const nodeToApply = nextNode;
    nextNode = nextNode.nextSibling;

    if (!currentNode) {
      currentParent.appendChild(nodeToApply.cloneNode(true));
      continue;
    }

    const currentNextSibling = currentNode.nextSibling;
    if (canMorphNode(currentNode, nodeToApply)) {
      morphNode(currentNode, nodeToApply);
      currentNode = currentNextSibling;
      continue;
    }

    currentParent.replaceChild(nodeToApply.cloneNode(true), currentNode);
    currentNode = currentNextSibling;
  }

  while (currentNode) {
    const nodeToRemove = currentNode;
    currentNode = currentNode.nextSibling;
    currentParent.removeChild(nodeToRemove);
  }
}

function canMorphNode(currentNode: Node, nextNode: Node): boolean {
  if (currentNode.nodeType !== nextNode.nodeType) {
    return false;
  }

  if (currentNode instanceof Element && nextNode instanceof Element) {
    return currentNode.tagName === nextNode.tagName;
  }

  return true;
}

function morphNode(currentNode: Node, nextNode: Node): void {
  if (currentNode instanceof Text && nextNode instanceof Text) {
    if (currentNode.data !== nextNode.data) {
      currentNode.data = nextNode.data;
    }
    return;
  }

  if (currentNode instanceof Element && nextNode instanceof Element) {
    syncAttributes(currentNode, nextNode);
    morphChildren(currentNode, nextNode);
  }
}

function syncAttributes(currentElement: Element, nextElement: Element): void {
  for (const attribute of Array.from(currentElement.attributes)) {
    if (!nextElement.hasAttribute(attribute.name)) {
      currentElement.removeAttribute(attribute.name);
    }
  }

  for (const attribute of Array.from(nextElement.attributes)) {
    if (currentElement.getAttribute(attribute.name) !== attribute.value) {
      currentElement.setAttribute(attribute.name, attribute.value);
    }
  }
}

function capturePreviewState(root: ParentNode): PreviewState {
  const openNotesByKey = new Map<string, boolean[]>();

  Array.from(root.querySelectorAll<HTMLElement>("[data-note]")).forEach((note) => {
    enqueueState(openNotesByKey, note.dataset.noteKey, isNoteOpen(note));
  });

  return {
    openNotesByKey,
  };
}

function restorePreviewState(root: ParentNode, state: PreviewState): void {
  Array.from(root.querySelectorAll<HTMLElement>("[data-note]")).forEach((note) => {
    const wasOpen = dequeueState(state.openNotesByKey, note.dataset.noteKey);
    if (wasOpen !== null) {
      setNoteOpen(note, wasOpen);
    }
  });
}

function enqueueState(states: Map<string, boolean[]>, key: string | undefined, value: boolean): void {
  if (!key) {
    return;
  }

  const values = states.get(key);
  if (values) {
    values.push(value);
  } else {
    states.set(key, [value]);
  }
}

function dequeueState(states: Map<string, boolean[]>, key: string | undefined): boolean | null {
  if (!key) {
    return null;
  }

  const values = states.get(key);
  if (!values || values.length === 0) {
    return null;
  }

  const value = values.shift();
  return value ?? null;
}

function isNoteOpen(note: HTMLElement): boolean {
  const body = findDirectNoteBody(note);
  return body ? !body.hidden : false;
}

function findDirectNoteBody(note: Element): HTMLElement | null {
  for (const child of Array.from(note.children)) {
    if (child instanceof HTMLElement && child.matches("[data-note-body]")) {
      return child;
    }
  }

  return null;
}

function findDirectNoteToggle(note: Element): HTMLElement | null {
  for (const child of Array.from(note.children)) {
    if (child instanceof HTMLElement && child.matches("[data-note-toggle]")) {
      return child;
    }
  }

  return null;
}

function setNoteOpen(note: HTMLElement, shouldOpen: boolean): void {
  const toggle = findDirectNoteToggle(note);
  const body = findDirectNoteBody(note);
  const icon = toggle?.querySelector<HTMLElement>("[data-note-icon]");
  if (!toggle || !body || !icon) {
    return;
  }

  body.hidden = !shouldOpen;
  note.classList.toggle("is-open", shouldOpen);
  toggle.setAttribute("aria-expanded", String(shouldOpen));
  icon.textContent = shouldOpen ? "-" : "+";
}

function toggleNote(toggle: HTMLElement): void {
  const note = toggle.closest("[data-note]");
  if (!(note instanceof HTMLElement)) {
    return;
  }

  setNoteOpen(note, !isNoteOpen(note));
}

function setSpoilerRevealed(spoiler: HTMLElement, shouldReveal: boolean): void {
  spoiler.classList.toggle("is-revealed", shouldReveal);
  spoiler.setAttribute("aria-pressed", String(shouldReveal));
}

function toggleSpoiler(spoiler: HTMLElement): void {
  setSpoilerRevealed(spoiler, !spoiler.classList.contains("is-revealed"));
}

function handlePreviewAction(target: EventTarget | null): void {
  if (!(target instanceof Element)) {
    return;
  }

  const noteToggle = target.closest<HTMLElement>("[data-note-toggle]");
  if (noteToggle && previewPane.contains(noteToggle)) {
    toggleNote(noteToggle);
    return;
  }

  const spoiler = target.closest<HTMLElement>("[data-spoiler]");
  if (spoiler && previewPane.contains(spoiler)) {
    toggleSpoiler(spoiler);
  }
}

function isWholeDocumentSelection(): boolean {
  return editorInput.selectionStart === 0 && editorInput.selectionEnd === editorInput.value.length;
}

editorInput.addEventListener("beforeinput", (event) => {
  if (event.inputType === "insertFromPaste" && isWholeDocumentSelection()) {
    shouldResetInteractiveState = true;
  }
});

editorInput.addEventListener("paste", () => {
  if (isWholeDocumentSelection()) {
    shouldResetInteractiveState = true;
  }
});

editorInput.addEventListener("input", () => {
  scheduleRender();
  scheduleStorageSave();
});
previewPane.addEventListener("click", (event) => {
  handlePreviewAction(event.target);
});

previewPane.addEventListener("keydown", (event) => {
  if (event.key !== "Enter" && event.key !== " ") {
    return;
  }

  const target = event.target;
  if (target instanceof Element && (target.matches("[data-note-toggle]") || target.matches("[data-spoiler]"))) {
    event.preventDefault();
    handlePreviewAction(target);
  }
});

render();
