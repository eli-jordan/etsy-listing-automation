import { Segmented } from "../../../components/ui/Segmented";
import { attrsOf, SHAPES, type Attribute } from "../../core/model";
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
  const sections = [...new Set(attrs.map((attr) => attr.section ?? "Settings"))];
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
            .filter((attr) => (attr.section ?? "Settings") === section)
            .map((attr) => (
              <Row
                key={attr.key}
                label={attr.label}
                stack={["template", "colour", "image", "sticker", "shape"].includes(attr.control)}
              >
                <AttributeField
                  {...scope}
                  attr={attr}
                  label={attr.label}
                  value={element[attr.key] ?? attr.default}
                  onChange={(value) =>
                    editor.change(
                      { [element.id]: { [attr.key]: value } },
                      ["template", "number", "slider", "font", "image", "sticker"].includes(
                        attr.control,
                      ) || isRef(element[attr.key])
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
  const labelled = { ...props, label: attr.label };
  const controls = {
    number: AttributeNumber,
    slider: AttributeSlider,
    segmented: AttributeOptions,
    shape: AttributeOptions,
  };
  const Control = controls[attr.control as keyof typeof controls];
  return Control ? (
    <ReferenceControl {...labelled} kind={attr.kind} fallback={attr.default}>
      <Control {...labelled} attr={attr} />
    </ReferenceControl>
  ) : (
    <ValueField {...labelled} kind={attr.kind} />
  );
}

function AttributeNumber({ attr, label, value, onChange }: ValueProps & { attr: Attribute }) {
  const factor = attr.factor ?? 1;
  return (
    <NumberField
      label={label}
      value={Number(value) * factor}
      {...(attr.unit ? { unit: attr.unit } : {})}
      onChange={(next) =>
        onChange(Math.min(attr.max ?? Infinity, Math.max(attr.min ?? -Infinity, next)) / factor)
      }
    />
  );
}

function AttributeSlider({ attr, label, value, onChange }: ValueProps & { attr: Attribute }) {
  const factor = attr.factor ?? 1;
  return (
    <Slider
      label={label}
      value={Number(value) * factor}
      min={attr.min ?? 0}
      max={attr.max ?? 100}
      step={attr.step ?? 1}
      {...(attr.unit ? { unit: attr.unit } : {})}
      onChange={(next) =>
        onChange(Math.min(attr.max ?? 100, Math.max(attr.min ?? 0, next)) / factor)
      }
    />
  );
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
