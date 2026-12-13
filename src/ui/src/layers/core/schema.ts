import { ATTRS, KINDS, KIND_DEFAULTS } from "./model.ts";
import { REFERENCE_ROOTS } from "./refs.ts";

export function layerSchema() {
  const elements = Object.fromEntries(
    Object.entries(ATTRS).map(([type, attrs]) => [
      type,
      Object.fromEntries(
        attrs.map((attr) => [
          attr.key,
          {
            kind: attr.kind,
            default: attr.default,
            ...(attr.factor ? { factor: attr.factor } : {}),
            ...(attr.options ? { options: attr.options.map((o) => o.value) } : {}),
          },
        ]),
      ),
    ]),
  );
  return {
    version: 1,
    elements,
    kinds: KINDS,
    kind_defaults: KIND_DEFAULTS,
    reference_roots: REFERENCE_ROOTS,
  };
}
