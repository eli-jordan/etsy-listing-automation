import { Segmented } from "../../../components/ui/Segmented";
import { attrsOf, SHAPES, TYPED, type Attribute } from "../../core/model";
import { envFor, isRef } from "../../core/refs";
import { resolveElement, varsFor } from "../../core/resolve";
import type { Context, Element, Value } from "../../core/types";
import type { LayerEditor } from "../store";
import { NumberField, PanelHead, Row, Section, Slider } from "./controls";
import { ValueField, type ValueProps } from "./ValueField";
import { ReferenceControl } from "./ReferenceValue";
import type { ReferenceScope } from "./RefInput";

export function ElementPanel({
  element,
  context,
  editor,
}: {
  element: Element;
  context: Context;
  editor: LayerEditor;
}) {
  const component = editor.snapshot().component;
  const scope: ReferenceScope = component ? { where: "component", vars: varsFor(component) } : {};
  const resolved = resolveElement(element, envFor(context, scope));
  const attrs = attrsOf(element.type).filter(
    (attr) => !attr.when || isRef(element[attr.key]) || attr.when(resolved),
  );
  const sections = [...new Set(attrs.map((attr) => attr.section))];
  const titles = {
    text: "Text",
    image: "Image",
    art: "Sticker",
    shape: SHAPES.find((shape) => shape.value === resolved.shape)?.label ?? "Shape",
  };
  return (
    <>
      <PanelHead title={titles[element.type]} onClose={() => editor.select([])} />
      {sections.map((section) => (
        <Section key={section} title={section} closed={section === "Layout"}>
          {attrs
            .filter((attr) => attr.section === section)
            .map((attr) => (
              <Row
                key={attr.key}
                label={attr.label}
                stack={
                  attr.options
                    ? attr.options === SHAPES
                    : ["text", "colour", "image"].includes(attr.kind)
                }
              >
                <AttributeField
                  {...scope}
                  attr={attr}
                  label={attr.label}
                  value={element[attr.key] ?? attr.default}
                  onChange={(value) =>
                    editor.change(
                      { [element.id]: { [attr.key]: value } },
                      (TYPED.includes(attr.kind) && !attr.options) || isRef(element[attr.key])
                        ? { merge: `${element.id}.${attr.key}` }
                        : {},
                    )
                  }
                />
              </Row>
            ))}
        </Section>
      ))}
    </>
  );
}

function AttributeField({ attr, ...props }: ValueProps & ReferenceScope & { attr: Attribute }) {
  const number = attr.kind === "number" ? AttributeNumber : null;
  const Control = attr.options ? AttributeOptions : number;
  return Control ? (
    <ReferenceControl {...props} kind={attr.kind} fallback={attr.default}>
      <Control {...props} attr={attr} />
    </ReferenceControl>
  ) : (
    <ValueField {...props} kind={attr.kind} />
  );
}

function AttributeNumber({ attr, label, value, onChange }: ValueProps & { attr: Attribute }) {
  const { min = -Infinity, max = Infinity, step = 1, factor = 1, unit = "" } = attr;
  const shown = {
    label,
    unit,
    value: Number(value) * factor,
    onChange: (next: number) => onChange(Math.min(max, Math.max(min, next)) / factor),
  };
  if (attr.max === undefined) return <NumberField {...shown} />;
  return <Slider {...shown} min={min} max={max} step={step} />;
}

function AttributeOptions({ attr, label, value, onChange }: ValueProps & { attr: Attribute }) {
  const options = attr.options ?? [];
  return (
    <Segmented
      label={label}
      value={String(value)}
      options={options.map((option) => ({ ...option, value: String(option.value) }))}
      onChange={(next) =>
        onChange(options.find((option) => String(option.value) === next)?.value as Value)
      }
    />
  );
}
