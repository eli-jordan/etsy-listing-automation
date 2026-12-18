export type Kind = "text" | "number" | "colour" | "image" | "font" | "visible";
export type Value = string | number | boolean | null | undefined;
export type Where = "free" | "instance" | "field" | "default" | "component";
export type ElementType = "text" | "image" | "art" | "shape";
export interface Element {
  [key: string]: Value;
  id: string;
  type: ElementType;
  groupId?: string;
  /** Held in place on the canvas; it changes nothing that is drawn. */
  locked?: boolean;
}
export interface Copy {
  id: string;
  type: "component";
  component: string;
  x: number;
  y: number;
  rotation?: number;
  scale?: number;
  visible?: boolean;
  groupId?: string;
  /** Held in place on the canvas; it changes nothing that is drawn. */
  locked?: boolean;
  values?: Record<string, Value>;
}
export type Layer = Element | Copy;
export interface Variable {
  name: string;
  label: string;
  kind: Kind;
  default: Value;
}
export interface Field {
  name: string;
  label: string;
  kind: Kind;
  value: Value;
}
export interface Component {
  id: string;
  name: string;
  size: [number, number];
  variables: Variable[];
  elements: Element[];
}
export interface Group {
  id: string;
  type: "group";
  x: number;
  y: number;
  rotation: number;
  scale: number;
  width: number;
  height: number;
  children: Element[];
}
export type Resolved = Element | Group;
export interface Question {
  id: string;
  fills: string;
  label: string;
  type: string;
}
export interface Sample {
  id: string;
  label: string;
  answers: Record<string, Value>;
  proofs: Record<string, string>;
  /** The one of `proofs` the listing uses, as the server chose it for this image. */
  proof?: string;
}
export interface Context {
  listing?: {
    name: string;
    title?: string;
    lead?: string;
    section?: string;
    design?: string | null;
    designs?: Record<string, string>;
    questions?: Question[];
    samples?: Sample[];
    raw?: unknown;
  };
  image?: {
    colour?: string;
    colourName?: string;
    colourHex?: string;
    tone?: "light" | "dark";
    sample?: { id: string; proof: string };
    /** The scene photo's pixel size, the coordinates layers are placed in. */
    width?: number;
    height?: number;
  };
  fields?: Field[];
}
export interface Issue {
  level: "warning" | "error";
  code: string;
  path: string;
  label: string;
  message: string;
  node?: string;
  child?: string;
  attr?: string;
}
export interface BoundVariable extends Variable {
  expr: Value;
  where: Where;
}
export interface Env {
  ctx: Context;
  where: Where;
  vars: BoundVariable[];
  stack: string[];
}
