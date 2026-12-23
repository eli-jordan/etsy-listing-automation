import type { IconWeight } from "@phosphor-icons/react/dist/lib/types";
import { parseAst, type Plugin } from "vite";

/** The icon weights the app draws. Phosphor ships six of every icon; the build leaves the others
 * out, about 120 KB of what every page loads. */
const DRAWN: ReadonlySet<string> = new Set<IconWeight>(["regular", "bold", "fill"]);
const LEFT_OUT: ReadonlySet<string> = new Set<IconWeight>(["thin", "light", "duotone"]);

const ICON = /\/@phosphor-icons\/react\/dist\/defs\/(\w+)\.es\.js$/;
const APP = /\/src\/.*\.tsx?$/;
/** What JSX is compiled to, in a build and in dev. */
const JSX = /^_?jsx(s|DEV)?$/;

interface Node {
  type: string;
  start: number;
  end: number;
  [part: string]: unknown;
}

const isNode = (value: unknown): value is Node =>
  typeof value === "object" && value !== null && "type" in value;

function* nodesIn(value: unknown): Generator<Node> {
  if (Array.isArray(value)) for (const each of value) yield* nodesIn(each);
  else if (isNode(value)) {
    yield value;
    for (const part of Object.values(value)) yield* nodesIn(part);
  }
}

/** An icon's module with only the weights the app draws. */
export function drawnWeights(code: string, icon: string): string {
  const weights = [...nodesIn(parseAst(code))].find((node) => node.type === "ArrayExpression");
  const entries = (weights?.elements ?? []) as Node[];
  const kept = entries.filter(({ elements }) => {
    const [weight] = elements as [{ value: string }];
    return DRAWN.has(weight.value);
  });
  if (!weights || kept.length !== DRAWN.size)
    throw new Error(`${icon} doesn't hold its weights as iconWeights.ts expects`);
  const list = kept.map(({ start, end }) => code.slice(start, end)).join(",");
  return `${code.slice(0, weights.start)}[${list}]${code.slice(weights.end)}`;
}

/** The weights an expression can come to; null for one that isn't written out in it. */
function outcomes(node: Node): (string | null)[] {
  if (node.type === "Literal") return [String(node.value)];
  if (node.type !== "ConditionalExpression") return [null];
  return [...outcomes(node.consequent as Node), ...outcomes(node.alternate as Node)];
}

const isJsx = ({ type, callee }: Node) =>
  type === "CallExpression" &&
  isNode(callee) &&
  typeof callee.name === "string" &&
  JSX.test(callee.name);

const weightsIn = (nodes: Iterable<Node>) =>
  [...nodes]
    .filter(({ type, key }) => type === "Property" && isNode(key) && key.name === "weight")
    .flatMap(({ value }) => outcomes(value as Node));

/** Why the build can't draw every icon in a compiled module; null when it can. A left out weight
 * counts wherever a `weight` names it, so props spread into an icon do too. */
export function refusal(code: string): string | null {
  if (!code.includes("weight")) return null;
  const nodes = [...nodesIn(parseAst(code))];
  const leftOut = weightsIn(nodes).find((weight) => weight !== null && LEFT_OUT.has(weight));
  if (leftOut) return `the build leaves the icon weight "${leftOut}" out (iconWeights.ts)`;
  const props = nodes.filter(isJsx).flatMap((call) => (call.arguments as Node[])[1] ?? []);
  const drawn = weightsIn(props.flatMap(({ properties }) => (properties ?? []) as Node[]));
  return drawn.includes(null)
    ? 'write an icon\'s weight out where it is drawn, as in `weight={open ? "fill" : "regular"}`'
    : null;
}

/** Leaves the icon weights the app never draws out of the build, and stops it for one it does. */
export function iconWeights(): Plugin {
  return {
    name: "icon-weights",
    transform(code, id) {
      const [file = id] = id.split("?");
      const icon = ICON.exec(file)?.[1];
      if (icon) return { code: drawnWeights(code, icon), map: null };
      const why = APP.test(file) ? refusal(code) : null;
      if (why) throw new Error(`${file}: ${why}`);
      return null;
    },
  };
}
