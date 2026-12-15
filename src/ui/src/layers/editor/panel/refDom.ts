import { escapeLit, parse, refOf } from "../../core/refs";
import type { Env, Value } from "../../core/types";
import { KIND_ICONS, refLook } from "./kindIcons";
import { refLabel } from "../layerList";

const SPACER = "\u200b";
export const plainText = (text: string) => text.replaceAll(SPACER, "");

export function chip(path: string, env: Env): HTMLSpanElement {
  const node = document.createElement("span");
  node.className = "editor-ref-token";
  node.contentEditable = "false";
  node.dataset.ref = path;
  const label = document.createElement("span");
  label.textContent = refLabel(path, env.ctx, env.vars);
  node.append(refIcon(path, env), label);
  return node;
}

/** `RefIcon` as plain nodes: the text box's content is outside React. */
function refIcon(path: string, env: Env): Element {
  const { kind, colour } = refLook(path, env, "text");
  if (colour !== undefined) {
    const dot = document.createElement("span");
    dot.className = "editor-ref-dot";
    dot.style.background = colour;
    return dot;
  }
  const icon = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  icon.setAttribute("viewBox", "0 0 24 24");
  icon.setAttribute("aria-hidden", "true");
  icon.classList.add("editor-kind-icon");
  icon.dataset.kind = kind;
  const line = document.createElementNS("http://www.w3.org/2000/svg", "path");
  line.setAttribute("d", KIND_ICONS[kind]);
  icon.append(line);
  return icon;
}

export function renderValue(root: HTMLElement, value: Value, env: Env) {
  root.replaceChildren(
    ...parse(value).map((part) =>
      part.ref ? chip(part.ref, env) : document.createTextNode(part.lit ?? ""),
    ),
  );
  if (root.lastChild instanceof HTMLElement && root.lastChild.dataset.ref)
    root.append(document.createTextNode(SPACER));
}

export function readValue(root: Node): string {
  return [...root.childNodes].map(readNode).join("");
}

function readNode(node: Node): string {
  if (node instanceof Text) return escapeLit(plainText(node.data));
  if (!(node instanceof HTMLElement)) return "";
  if (node.dataset.ref) return refOf(node.dataset.ref);
  if (node.tagName === "BR") return "\n";
  if (!["DIV", "P"].includes(node.tagName)) return readValue(node);
  // Chrome holds an empty line open with a <br>, which isn't a line of its own.
  const held = node.lastChild?.nodeName === "BR";
  return `\n${readValue(node).slice(0, held ? -1 : undefined)}`;
}

export function caret(node: Node, offset: number) {
  const range = document.createRange();
  range.setStart(node, offset);
  range.collapse(true);
  window.getSelection()?.removeAllRanges();
  window.getSelection()?.addRange(range);
}

export function textAtCaret(root: HTMLElement) {
  const selection = window.getSelection();
  const node = selection?.anchorNode;
  if (!selection?.isCollapsed || !(node instanceof Text) || !root.contains(node)) return null;
  return { node, end: selection.anchorOffset, before: node.data.slice(0, selection.anchorOffset) };
}

export function insertChip(root: HTMLElement, path: string, env: Env, range?: Range) {
  const token = chip(path, env);
  const spacer = document.createTextNode(SPACER);
  if (range) {
    range.deleteContents();
    range.insertNode(spacer);
    range.insertNode(token);
  } else root.append(token, spacer);
  root.focus();
  caret(spacer, spacer.length);
}

export function removeChipBeforeCaret(root: HTMLElement): boolean {
  const selection = window.getSelection();
  const node = selection?.anchorNode;
  if (!selection?.isCollapsed || !node || !root.contains(node)) return false;
  const before = node instanceof Text ? node.data.slice(0, selection.anchorOffset) : "";
  if (plainText(before)) return false;
  const previous =
    node instanceof Text ? node.previousSibling : node.childNodes[selection.anchorOffset - 1];
  const token =
    previous instanceof Text && !plainText(previous.data) ? previous.previousSibling : previous;
  if (!(token instanceof HTMLElement) || !token.dataset.ref) return false;
  const spacer = document.createTextNode(SPACER);
  token.replaceWith(spacer);
  caret(spacer, 1);
  return true;
}
