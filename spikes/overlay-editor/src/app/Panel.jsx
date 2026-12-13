// SPIKE, throwaway. The one contextual panel: what it shows follows the selection, then the tool.
// Element settings come from the attribute schema (model.js ATTRS): every row gets the same `{}`
// affordance, so every attribute can hold a reference.
import { useEffect, useRef, useState } from "react";
import { KINDS, KIND_DEFAULTS, SHAPES, TEXT_STYLES, attrsOf, newArt, newImage, newText } from "../core/model.js";
import { envFor, evaluate, isRef, refOf, refsIn, singleRef } from "../core/refs.js";
import { issuesFor, resolveElement, variableValue, varsFor } from "../core/resolve.js";
import * as A from "./actions.js";
import { ensureFont, naturalSize } from "./assets.js";
import { canvasApi } from "./Canvas.jsx";
import { Button, ColourField, IconButton, Menu, MenuItem, NumberField, Section, Segmented, Slider, TextField, Toggle } from "./controls.jsx";
import FontPicker from "./FontPicker.jsx";
import { Icon } from "./icons.jsx";
import { RefButton, RefChip, RefInput } from "./RefInput.jsx";
import { commit, ctxOf, fieldsOf, get, inPreset, nodesOf, presetsOf, setSamplePick, setUi, toast, usagesOf, useStore } from "./store.js";
import { presetScene, useThumb } from "./thumbs.js";

const EMOJI = "artist_palette balloon bone butterfly camera cat_face check_mark_button cherry_blossom christmas_tree crown dog dog_face fire four_leaf_clover glowing_star guitar hibiscus hundred_points musical_notes party_popper paw_prints raccoon rainbow red_heart ribbon rocket rose sparkles sparkling_heart star sun sunflower teddy_bear wrapped_gift".split(" ");
const emojiSrc = (n) => `stickers/fluent/${n}.svg`;

const KIND_ICON = { text: "type", number: "hash", colour: "palette", image: "image", font: "font", visible: "eye" };

export default function Panel() {
  const ui = useStore((s) => s.ui);
  const doc = useStore((s) => s.doc);
  const s = get();
  const preset = inPreset(s);
  const nodes = nodesOf(s);
  const picked = ui.selection.map((id) => nodes.find((n) => n.id === id)).filter(Boolean);

  let body;
  if (picked.length > 1) body = <MultiPanel nodes={picked} preset={preset} />;
  else if (picked.length === 1 && picked[0].type === "instance") body = <InstancePanel node={picked[0]} />;
  else if (picked.length === 1) body = <ElementPanel key={picked[0].id} el={picked[0]} draft={preset ? doc.draft : null} />;
  else if (!preset && ui.tool === "text") body = <TextLibrary />;
  else if (ui.tool === "image") body = <ImageLibrary />;
  else if (ui.tool === "sticker") body = <StickerLibrary />;
  else if (!preset && ui.tool === "preset") body = <PresetLibrary />;
  else if (preset) body = <PresetPanel draft={doc.draft} />;
  else if (ui.tool === "text") body = <TextLibrary />;
  else body = <ImagePanel />;

  return (
    <aside className="panel" onKeyDown={(e) => e.stopPropagation()}>
      {body}
    </aside>
  );
}

function Header({ title, sub, chip, onClose }) {
  return (
    <header className="panel-head">
      <div className="panel-title">
        <h2>{title}</h2>
        {chip}
      </div>
      {sub && <p className="panel-sub">{sub}</p>}
      {onClose && <IconButton icon="x" label="Close" size={16} className="panel-close" onClick={onClose} />}
    </header>
  );
}

const deselect = () => A.select([]);
const backToSelect = () => setUi({ tool: "select" });

/** Problems as a compact list: amber for missing values, red for broken references and cycles. */
function Issues({ issues, title }) {
  if (!issues.length) return null;
  const errors = issues.filter((i) => i.level === "error").length;
  return (
    <div className={`issues ${errors ? "has-error" : ""}`} role="alert">
      <div className="issues-head">
        <Icon name={errors ? "error" : "warning"} size={15} />
        <b>{title ?? (issues.length === 1 ? "1 thing needs a value" : `${issues.length} things need attention`)}</b>
      </div>
      <ul>
        {issues.map((i) => (
          <li key={i.message} className={i.level}>
            {i.message}
          </li>
        ))}
      </ul>
    </div>
  );
}

const InlineIssue = ({ issues }) =>
  issues.length ? (
    <div className={`inline-issue ${issues.some((i) => i.level === "error") ? "error" : ""}`}>
      <Icon name={issues.some((i) => i.level === "error") ? "error" : "warning"} size={13} />
      <span>{issues[0].message}</span>
    </div>
  ) : null;

// ---- image (nothing selected): the image, then the listing's fields ----------------------------------

function ImagePanel() {
  const s = get();
  const ctx = ctxOf(s);
  const nodes = nodesOf(s);
  const presets = presetsOf(s);
  if (!ctx) return null;
  const label = `${ctx.image.mockup} · ${ctx.image.colourName}`;
  const issues = issuesFor(nodes, presets, ctx);
  return (
    <>
      <Header title={ctx.listing.label} sub={<span className="cap">{label}</span>} />
      {issues.length > 0 && (
        <div className="pad">
          <Issues issues={issues} />
        </div>
      )}
      <FieldsSection listing={ctx.listing} />
      <LayersSection nodes={nodes} presets={presets} count={nodes.length + 1} bottom={<MockupLayerRow image={ctx.image} />}>
        Add a component, a sticker or some text from the toolbar below.
      </LayersSection>
    </>
  );
}

/** The mockup photo: always the bottom layer, locked. Nothing selected means it is. */
function MockupLayerRow({ image }) {
  return (
    <li>
      <button type="button" className="layer layer-mockup on" onClick={() => A.select([])} aria-current="true">
        <span className="layer-mockup-thumb">
          <img src={image.src} alt="" />
        </span>
        <span className="layer-name">Mockup · {image.mockup}</span>
        <Icon name="lock" size={14} />
      </button>
    </li>
  );
}

/** Mockup settings, for the editor dialog's top bar: the shirt colour, and on a custom listing which
 *  sample (and proof) this mockup prints. It decides {listing.sample.*}. Template and colour name are
 *  already in the dialog title. */
export function MockupBar() {
  const ctx = ctxOf(useStore((s) => s)); // the whole state: ctxOf builds a new object each call
  if (!ctx) return null;
  const { listing, image } = ctx;
  const samples = listing.samples ?? [];
  const value = image.sample ? `${image.sample.id}:${image.sample.proof}` : "";
  return (
    <div className="mock-bar">
      <span className="mock-swatch" style={{ background: image.colourHex }} title={`Shirt colour: ${image.colourName}`} />
      {listing.kind === "custom" ? (
        <label className="mock-bar__sample" title="The shirt prints this sample's proof, and {listing.sample.…} reads its answers on this image.">
          <span>Sample</span>
          <select
            aria-label={`Sample printed on ${image.mockup}`}
            value={value}
            onChange={(e) => {
              const [id, proof] = e.target.value.split(":");
              setSamplePick(image.key, { id, proof });
            }}
          >
            {!value && (
              <option value="" disabled>
                Choose a sample
              </option>
            )}
            {samples.map((sm) => (
              <optgroup key={sm.id} label={sm.label}>
                {Object.keys(sm.proofs).map((proof, i) => (
                  <option key={proof} value={`${sm.id}:${proof}`}>
                    {`${sm.label} · proof ${i + 1}`}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
        </label>
      ) : (
        <span className="mock-bar__note">Prints the listing design</span>
      )}
    </div>
  );
}

function layerName(n, presets, variables = []) {
  // Inside a component, {var.x} reads as the variable's label: "Bottom line", not "{var.bottom}".
  const label = (name) => variables.find((v) => v.name === name)?.label ?? name;
  const readable = (t) => t.replace(/\{var\.([A-Za-z0-9_]+)\}/g, (_, v) => label(v));
  if (n.type === "instance") return presets.find((p) => p.id === n.preset)?.name ?? "Missing component";
  if (n.type === "text") return readable(n.text ?? "").trim() || "Empty text";
  if ((n.type === "art" || n.type === "image") && isRef(n.src)) return readable(n.src);
  if (n.type === "art") return (n.src ?? "").split("/").pop().replace(".svg", "").replaceAll("_", " ");
  if (n.type === "shape") return SHAPES.find((x) => x.value === n.shape)?.label ?? "Shape";
  return "Image";
}

/** Top to bottom. A group shows once, where its topmost member is, with its members under it. */
function layerRows(nodes) {
  const rows = [];
  const seen = new Set();
  for (const n of [...nodes].reverse()) {
    if (!n.groupId) rows.push({ node: n });
    else if (!seen.has(n.groupId)) {
      seen.add(n.groupId);
      rows.push({ group: n.groupId, members: [...nodes].reverse().filter((m) => m.groupId === n.groupId) });
    }
  }
  return rows;
}

/** The Layers section of the image and component panels: top layer first, each with show / hide and a
 *  menu (right-click or …) to delete it. `bottom` is a fixed row under the rest (the mockup photo). */
function LayersSection({ nodes, presets, variables, count = nodes.length, bottom = null, children }) {
  const selection = useStore((s) => s.ui.selection);
  const [menu, setMenu] = useState(null); // { ids, label, x, y }
  const open = (ids, label) => (e) => {
    e.preventDefault();
    const r = e.currentTarget.getBoundingClientRect();
    setMenu({ ids, label, x: e.type === "contextmenu" ? e.clientX : r.right, y: e.type === "contextmenu" ? e.clientY : r.bottom });
  };
  const rowProps = { presets, variables, selection, open };
  return (
    <Section title="Layers" aside={<span className="count">{count}</span>}>
      <ul className="layers">
        {layerRows(nodes).map((row) =>
          row.group ? <GroupLayerRow key={row.group} members={row.members} {...rowProps} /> : <LayerRow key={row.node.id} node={row.node} {...rowProps} />,
        )}
        {bottom}
      </ul>
      {!nodes.length && <p className="muted small hint">{children}</p>}
      {menu && (
        <Menu
          anchor={null}
          onClose={() => setMenu(null)}
          style={{ position: "fixed", top: Math.min(menu.y + 4, window.innerHeight - 60), left: Math.min(menu.x, window.innerWidth - 220), right: "auto" }}
        >
          <div className="menu-title">{menu.label}</div>
          <MenuItem
            icon="trash"
            danger
            onClick={() => {
              A.removeNodes(menu.ids);
              setMenu(null);
            }}
          >
            Delete
          </MenuItem>
        </Menu>
      )}
    </Section>
  );
}

/** Show / hide for one or more layers. A layer whose visibility is bound to a variable shows the binding
 *  instead: the variable decides, per image. */
function EyeButton({ nodes, label }) {
  const bound = nodes.length === 1 && isRef(nodes[0].visible) ? nodes[0].visible : null;
  if (bound) {
    return (
      <span className="layer-eye bound" title={`Shown when ${bound} is on`}>
        <Icon name="variable" size={14} />
      </span>
    );
  }
  const hidden = nodes.every((n) => n.visible === false);
  return (
    <button
      type="button"
      className={`layer-eye ${hidden ? "off" : ""}`}
      aria-label={`${hidden ? "Show" : "Hide"} ${label}`}
      aria-pressed={hidden}
      title={hidden ? "Show" : "Hide"}
      onClick={(e) => {
        e.stopPropagation();
        A.setVisible(nodes.map((n) => n.id), hidden);
      }}
    >
      <Icon name={hidden ? "eyeOff" : "eye"} size={15} />
    </button>
  );
}

function MoreButton({ onOpen, label }) {
  return (
    <button type="button" className="layer-more" aria-label={`More for ${label}`} title="More" onClick={onOpen}>
      <Icon name="more" size={15} />
    </button>
  );
}

function GroupLayerRow({ members, presets, variables, selection, open }) {
  const ids = members.map((m) => m.id);
  const on = ids.every((id) => selection.includes(id));
  const hidden = members.every((m) => m.visible === false);
  return (
    <li>
      <div className={`layer-row ${on ? "on" : ""} ${hidden ? "hidden" : ""}`} onContextMenu={open(ids, "Group")}>
        <button type="button" className="layer" onClick={() => A.select(ids)} aria-current={on || undefined}>
          <Icon name="group" size={16} />
          <span className="layer-name">Group</span>
          <span className="count">{members.length}</span>
        </button>
        <EyeButton nodes={members} label="group" />
        <MoreButton onOpen={open(ids, "Group")} label="group" />
      </div>
      <ul className="layers layer-children">
        {members.map((m) => (
          <LayerRow key={m.id} node={m} presets={presets} variables={variables} selection={selection} open={open} />
        ))}
      </ul>
    </li>
  );
}

function LayerRow({ node, presets, variables, selection, open }) {
  const icon = { instance: "preset", text: "text", image: "image", art: "sticker", shape: "shape" }[node.type];
  const name = layerName(node, presets, variables);
  const on = selection.includes(node.id);
  return (
    <li>
      <div className={`layer-row ${on ? "on" : ""} ${node.visible === false ? "hidden" : ""}`} onContextMenu={open([node.id], name)}>
        <button type="button" className="layer" onClick={() => A.select([node.id])} aria-current={on || undefined}>
          <Icon name={icon} size={16} />
          <span className="layer-name">{name}</span>
          {node.type === "instance" && <span className="chip chip-linked">Linked</span>}
        </button>
        <EyeButton nodes={[node]} label={name} />
        <MoreButton onOpen={open([node.id], name)} label={name} />
      </div>
    </li>
  );
}

// ---- listing fields ------------------------------------------------------------------------------

/** Values defined once per listing, for every image of it: {listing.field.<name>}. */
function FieldsSection({ listing }) {
  const fields = useStore((s) => fieldsOf(s, listing.name));
  const [adding, setAdding] = useState(false);
  const btn = useRef(null);
  const [focus, setFocus] = useState(null);
  return (
    <Section
      title="Listing fields"
      className="fields"
      aside={
        <span className="bind">
          <button ref={btn} type="button" className="section-add" onClick={() => setAdding((o) => !o)}>
            <Icon name="plus" size={13} /> Add
          </button>
          {adding && (
            <KindMenu
              anchor={btn.current}
              title="New field"
              onClose={() => setAdding(false)}
              onPick={(k) => {
                setFocus(A.addField(listing.name, k));
                setAdding(false);
              }}
            />
          )}
        </span>
      }
    >
      {fields.length === 0 ? (
        <div className="fields-empty">
          <Icon name="tag" size={18} />
          <p>
            Fields hold values you use on several images of this listing, like a tagline or an accent colour. Use one anywhere as <code>{"{listing.field.…}"}</code>.
          </p>
        </div>
      ) : (
        <p className="muted small">Used by any image of this listing as {"{listing.field.…}"}.</p>
      )}
      {fields.map((f, i) => (
        <FieldRow key={i} field={f} listing={listing.name} autoFocus={focus === f.name} />
      ))}
    </Section>
  );
}

function FieldRow({ field: f, listing, autoFocus }) {
  const ctx = ctxOf(get());
  const issues = evaluate(f.value, f.kind, envFor(ctx, { where: "field" })).issues;
  return (
    <VarCard
      kind={f.kind}
      label={f.label}
      path={`listing.field.${f.name}`}
      autoFocus={autoFocus}
      onRename={(t) => A.renameField(listing, f.name, t)}
      onKind={(k) => A.setFieldKind(listing, f.name, k)}
      onRemove={() => A.removeField(listing, f.name)}
      issues={issues}
    >
      <ValueEditor kind={f.kind} value={f.value} where="field" onChange={(v, merge) => A.setFieldValue(listing, f.name, v, merge)} preview />
    </VarCard>
  );
}

function KindMenu({ anchor, onClose, onPick, title, current }) {
  return (
    <Menu anchor={anchor} onClose={onClose} align="right">
      {title && <div className="menu-title">{title}</div>}
      {Object.entries(KINDS).map(([k, v]) => (
        <MenuItem key={k} icon={KIND_ICON[k]} hint={current === k ? "✓" : null} onClick={() => onPick(k)}>
          {v.label}
        </MenuItem>
      ))}
    </Menu>
  );
}

/** A named, typed value: a listing field or a preset variable. Rename in place, change its kind, remove. */
function VarCard({ kind, label, path, onRename, onKind, onRemove, issues = [], note, children, autoFocus, onMove }) {
  const [kindOpen, setKindOpen] = useState(false);
  const kindBtn = useRef(null);
  const input = useRef(null);
  useEffect(() => {
    if (autoFocus) {
      input.current?.focus();
      input.current?.select();
    }
  }, [autoFocus]);
  return (
    <div className={`var-card ${issues.some((i) => i.level === "error") ? "has-error" : ""}`}>
      <div className="var-card-head">
        <span className="bind">
          <button ref={kindBtn} type="button" className={`kind-btn t-${kind}`} title={`${KINDS[kind].label} · change kind`} onClick={() => setKindOpen((o) => !o)}>
            <Icon name={KIND_ICON[kind]} size={13} stroke={2} />
          </button>
          {kindOpen && (
            <KindMenu
              anchor={kindBtn.current}
              title="Kind"
              current={kind}
              onClose={() => setKindOpen(false)}
              onPick={(k) => {
                onKind(k);
                setKindOpen(false);
              }}
            />
          )}
        </span>
        <span className="var-card-name">
          <input ref={input} className="var-name" value={label} aria-label="Name" onChange={(e) => onRename(e.target.value)} onKeyDown={(e) => e.key === "Enter" && e.target.blur()} />
          <code>{path}</code>
        </span>
        {onMove && (
          <span className="var-move">
            <IconButton icon="up" label="Move up" size={13} onClick={() => onMove(-1)} />
            <IconButton icon="down" label="Move down" size={13} onClick={() => onMove(1)} />
          </span>
        )}
        <IconButton icon="trash" label="Remove" size={14} className="var-remove" onClick={onRemove} />
      </div>
      <div className="var-card-body">{children}</div>
      <InlineIssue issues={issues} />
      {note && !issues.length && <div className="var-note">{note}</div>}
    </div>
  );
}

/**
 * A value of one kind: text is a chip input; colour, image, number and show/hide get their usual
 * control, plus a `{}` button that swaps in one reference.
 */
function ValueEditor({ kind, value, onChange, where, preview = false, placeholder }) {
  const ctx = ctxOf(get());
  if (kind === "text") {
    const shown = preview && refsIn(value).length ? evaluate(value, "text", envFor(ctx, { where })).value : null;
    return (
      <>
        <RefInput value={value ?? ""} onChange={(v) => onChange(v, true)} where={where} multiline placeholder={placeholder} />
        {shown !== null && (
          <div className="shows">
            Shows <b>{shown || "nothing"}</b> on this image
          </div>
        )}
      </>
    );
  }
  const path = singleRef(value);
  return (
    <div className="value-ed">
      <div className="value-ed-main">
        {path ? <RefChip path={path} where={where} onRemove={() => onChange(KIND_DEFAULTS[kind], false)} /> : <KindControl kind={kind} value={value} onChange={onChange} ctx={ctx} />}
      </div>
      <RefButton slot={kind} where={where} bound={!!path} onPick={(p) => onChange(refOf(p), false)} />
    </div>
  );
}

function KindControl({ kind, value, onChange, ctx }) {
  if (kind === "number") return <NumberField value={Number(value) || 0} onChange={(n) => onChange(n, false)} />;
  if (kind === "colour") return <ColourField value={value ?? "#000000"} onChange={(c) => onChange(c, false)} />;
  if (kind === "visible") return <Toggle value={value !== false} onChange={(b) => onChange(b, false)} label={value !== false ? "Shown" : "Hidden"} />;
  if (kind === "font") return <FontPicker value={value || KIND_DEFAULTS.font} onChange={(f) => onChange(f, false)} />;
  return <ImageSelect value={value} onPick={(src) => onChange(src, false)} ctx={ctx} />;
}

// ---- several selected ----------------------------------------------------------------------------

function MultiPanel({ nodes, preset }) {
  const [naming, setNaming] = useState(false);
  const [name, setName] = useState("");
  const hasInstance = nodes.some((n) => n.type === "instance");
  const group = A.selectedGroup();
  return (
    <>
      <Header title={group ? "Group" : `${nodes.length} selected`} sub={group ? `${nodes.length} items · double-click one on the image to change it` : null} onClose={deselect} />
      <Section title="Group">
        {group ? (
          <>
            <p className="muted small">These move, resize and arrange together.</p>
            <Button icon="ungroup" onClick={A.ungroupSelection}>
              Ungroup <kbd>Ctrl Shift G</kbd>
            </Button>
          </>
        ) : (
          <>
            <p className="muted small">Keep these together, so they move, resize and arrange as one.</p>
            <Button icon="group" onClick={A.groupSelection}>
              Group <kbd>Ctrl G</kbd>
            </Button>
          </>
        )}
      </Section>
      {!preset && (
        <Section title="New component">
          <p className="muted small">Save these as a graphic component you can add to any image. You'll choose what changes per listing next.</p>
          {hasInstance ? (
            <p className="note">The selection includes a linked component. Detach it first.</p>
          ) : naming ? (
            <div className="inline-form">
              <TextField value={name} onChange={setName} placeholder="Component name" autoFocus />
              <Button kind="primary" onClick={() => A.saveAsPreset(name.trim(), canvasApi.selectionBox())}>
                Save
              </Button>
            </div>
          ) : (
            <Button kind="primary" icon="preset" onClick={() => setNaming(true)}>
              New component
            </Button>
          )}
        </Section>
      )}
      <OrderSection />
    </>
  );
}

function OrderSection() {
  return (
    <Section title="Arrange">
      <div className="btn-row">
        <IconButton icon="front" label="Bring forward" kbd="]" onClick={() => A.reorder("forward")} />
        <IconButton icon="back" label="Send backward" kbd="[" onClick={() => A.reorder("backward")} />
        <span className="spacer" />
        <IconButton icon="duplicate" label="Duplicate" kbd="Ctrl D" onClick={A.duplicate} />
        <IconButton icon="trash" label="Delete" kbd="Del" onClick={A.removeSelection} />
      </div>
    </Section>
  );
}

// ---- a linked preset on an image -----------------------------------------------------------------

function InstancePanel({ node }) {
  const s = get();
  const presets = presetsOf(s);
  const preset = presets.find((p) => p.id === node.preset);
  const ctx = ctxOf(s);
  const [confirm, setConfirm] = useState(false);
  if (!preset) return <Header title="Missing component" onClose={deselect} />;
  const uses = usagesOf(s.doc, preset.id).length;
  return (
    <>
      <Header
        title={preset.name}
        chip={
          <span className="chip chip-linked">
            <Icon name="link" size={13} /> Linked
          </span>
        }
        sub={`Follows its component · on ${uses} image${uses === 1 ? "" : "s"}`}
        onClose={deselect}
      />
      <Section title="Values">
        {preset.variables.length ? (
          preset.variables.map((v) => <InstanceValue key={v.name} variable={v} preset={preset} node={node} ctx={ctx} />)
        ) : (
          <p className="muted small">This component has no variables. Edit the component to choose what can change per image.</p>
        )}
        {preset.variables.length > 0 && <p className="muted small hint">To share a value across images, point it at a listing field.</p>}
      </Section>
      <Section title="Component">
        <div className="stack">
          <Button icon="edit" onClick={() => A.editComponent(preset.id)}>
            Edit component
          </Button>
          {confirm ? (
            <div className="confirm">
              <p>
                Detach this copy so you can move and restyle its parts? It stops following changes to <b>{preset.name}</b>.
              </p>
              <div className="btn-row">
                <Button kind="danger" icon="unlink" onClick={() => A.detach(node.id)}>
                  Detach
                </Button>
                <Button kind="ghost" onClick={() => setConfirm(false)}>
                  Cancel
                </Button>
              </div>
            </div>
          ) : (
            <Button kind="ghost" icon="unlink" onClick={() => setConfirm(true)}>
              Detach…
            </Button>
          )}
        </div>
      </Section>
      <OrderSection />
    </>
  );
}

function InstanceValue({ variable: v, preset, node, ctx }) {
  const own = Object.hasOwn(node.values ?? {}, v.name);
  const value = own ? node.values[v.name] : v.default;
  const { issues } = variableValue(preset, node.values, v.name, ctx);
  return (
    <div className="inst-value">
      <div className="inst-value-head">
        <span className={`kind-dot t-${v.kind}`}>
          <Icon name={KIND_ICON[v.kind]} size={11} stroke={2.1} />
        </span>
        <span className="inst-value-label">{v.label}</span>
        {own ? (
          <button type="button" className="link" onClick={() => A.setVariable(node.id, v.name, undefined, false)} title="Go back to the component's default">
            <Icon name="reset" size={12} /> Default
          </button>
        ) : (
          <span className="default-tag">Default</span>
        )}
      </div>
      <ValueEditor kind={v.kind} value={value} where="instance" onChange={(x, merge) => A.setVariable(node.id, v.name, x, merge)} preview />
      <InlineIssue issues={issues} />
    </div>
  );
}

// ---- one element: every attribute from the schema, each bindable ----------------------------------

const SECTION_ORDER = ["Text", "Picture", "Sticker", "Shape", "Style", "Framing", "Layout", "Effects"];
const openSections = new Set(["Text", "Picture", "Sticker", "Shape", "Style", "Framing", "Effects"]);

function ElementPanel({ el, draft }) {
  const where = draft ? "preset" : "free";
  const s = get();
  const ctx = ctxOf(s);
  const env = envFor(ctx, { where, vars: draft ? varsFor(draft) : [] });
  const issues = [];
  const resolved = resolveElement(el, env, issues);
  const [, bump] = useState(0);
  const title = { text: "Text", image: "Image", shape: SHAPES.find((x) => x.value === resolved.shape)?.label ?? "Shape", art: "Sticker" }[el.type];
  const groups = new Map();
  for (const a of attrsOf(el.type)) {
    if (a.when && !isRef(el[a.key]) && !a.when(resolved)) continue;
    if (!groups.has(a.section)) groups.set(a.section, []);
    groups.get(a.section).push(a);
  }
  const bound = attrsOf(el.type).filter((a) => a.key !== "text" && isRef(el[a.key])).length;
  const seen = new Map();
  for (const i of issues) seen.set(i.message, i);
  return (
    <>
      <Header
        title={title}
        sub={draft ? `Part of ${draft.name}${bound ? ` · ${bound} setting${bound === 1 ? "" : "s"} use variables` : ""}` : bound ? `${bound} setting${bound === 1 ? "" : "s"} use listing data` : null}
        onClose={deselect}
      />
      {seen.size > 0 && (
        <div className="pad">
          <Issues issues={[...seen.values()]} />
        </div>
      )}
      {SECTION_ORDER.filter((name) => groups.has(name)).map((name) => {
        const attrs = groups.get(name);
        const open = openSections.has(name) || attrs.some((a) => isRef(el[a.key]));
        const n = attrs.filter((a) => a.key !== "text" && isRef(el[a.key])).length;
        return (
          <Section
            key={name}
            className={open ? "" : "closed"}
            title={
              <button
                type="button"
                className="section-toggle"
                onClick={() => {
                  if (openSections.has(name)) openSections.delete(name);
                  else openSections.add(name);
                  bump((x) => x + 1);
                }}
              >
                <Icon name={open ? "down" : "chevronRight"} size={13} stroke={2} />
                {name}
              </button>
            }
            aside={n ? <span className="bound-count">{n} bound</span> : null}
          >
            {open && attrs.map((a) => <AttrRow key={a.key} el={el} a={a} resolved={resolved} where={where} />)}
          </Section>
        );
      })}
      <OrderSection />
    </>
  );
}

/** One attribute: its literal control, or the reference it holds as a chip. Same for every attribute. */
function AttrRow({ el, a, resolved, where }) {
  const raw = el[a.key];
  const set = (v, merge) => A.setAttr(el.id, a.key, v, merge ? a.key : null);
  if (a.control === "template") {
    return (
      <div className="attr attr-stack">
        <span className="attr-label">{a.label}</span>
        <RefInput value={raw ?? ""} onChange={(t) => set(t, true)} where={where} multiline label={a.label} />
      </div>
    );
  }
  const path = singleRef(raw);
  const unbind = () => {
    const v = resolved[a.key];
    set(v === undefined || v === null || v === "rgba(0,0,0,0)" ? a.default : v);
  };
  const wide = a.control === "image" || a.control === "sticker" || a.control === "colour" || a.control === "shape";
  return (
    <div className={`attr ${wide ? "attr-stack" : ""} ${path ? "is-bound" : ""}`}>
      <span className="attr-label">
        {a.label}
        <RefButton slot={a.kind} where={where} bound={!!path} onPick={(p) => set(refOf(p))} title={where === "preset" ? `Use a variable for ${a.label.toLowerCase()}` : `Use listing data for ${a.label.toLowerCase()}`} />
      </span>
      <div className="attr-control">{path ? <RefChip path={path} where={where} onRemove={unbind} /> : <Literal a={a} value={raw} resolved={resolved} onChange={set} />}</div>
    </div>
  );
}

function Literal({ a, value, resolved, onChange }) {
  const f = a.factor ?? 1;
  const v = value ?? a.default;
  switch (a.control) {
    case "number":
      return <NumberField value={(Number(v) || 0) * f} unit={a.unit === "px" ? "" : a.unit} onChange={(x) => onChange(Math.max(a.min ?? -Infinity, x) / f, true)} />;
    case "slider":
      return <Slider value={Math.round((Number(v) || 0) * f * 100) / 100} min={a.min} max={a.max} step={a.step ?? 1} unit={a.unit === "px" ? "" : a.unit} onChange={(x) => onChange(x / f, true)} />;
    case "colour":
      return <ColourField value={v} onChange={(c) => onChange(c)} />;
    case "toggle":
      return <Toggle value={v !== false} onChange={(b) => onChange(b)} label={v !== false ? "Shown" : "Hidden"} />;
    case "segmented":
      return (
        <Segmented
          value={v}
          options={a.options}
          onChange={(x) => {
            if (a.key === "fontWeight") ensureFont(resolved.fontFamily, x);
            onChange(x);
          }}
        />
      );
    case "font":
      return <FontPicker value={v} onChange={(x) => onChange(x)} />;
    case "image":
      return <ImageSelect value={v} onPick={(x) => onChange(x)} ctx={ctxOf(get())} />;
    case "sticker":
      return (
        <div className="emoji-grid">
          {EMOJI.map((n) => (
            <button key={n} type="button" className={`emoji ${v === emojiSrc(n) ? "on" : ""}`} onClick={() => onChange(emojiSrc(n))} title={n.replaceAll("_", " ")}>
              <img src={emojiSrc(n)} alt="" />
            </button>
          ))}
        </div>
      );
    case "shape":
      return (
        <div className="shape-kinds">
          {SHAPES.map((o) => (
            <button key={o.value} type="button" className={`shape-kind ${v === o.value ? "on" : ""}`} onClick={() => onChange(o.value)} title={o.label} aria-label={o.label}>
              <Icon name={o.value} size={18} />
            </button>
          ))}
        </div>
      );
    default:
      return <TextField value={v} onChange={(x) => onChange(x, true)} />;
  }
}

// ---- the preset being edited ---------------------------------------------------------------------

function PresetPanel({ draft }) {
  const [adding, setAdding] = useState(false);
  const [focus, setFocus] = useState(null);
  const btn = useRef(null);
  const ctx = ctxOf(get());
  return (
    <>
      <Header title="Component" sub={ctx ? `Previewing with ${ctx.listing.label} · ${ctx.image.colourName}` : "Changes here apply to every linked image."} />
      <Section title="Name">
        <TextField value={draft.name} onChange={(t) => A.renamePreset(t)} />
      </Section>
      <Section title="Size">
        <div className="pair size-pair">
          <span className="size-pair__k">W</span>
          <NumberField value={draft.width} unit="px" onChange={(n) => A.resizePreset(n, null)} />
          <span className="size-pair__k">H</span>
          <NumberField value={draft.height} unit="px" onChange={(n) => A.resizePreset(null, n)} />
        </div>
      </Section>
      <Section
        title="Variables"
        aside={
          <span className="bind">
            <button ref={btn} type="button" className="section-add" onClick={() => setAdding((o) => !o)}>
              <Icon name="plus" size={13} /> Add
            </button>
            {adding && (
              <KindMenu
                anchor={btn.current}
                title="New variable"
                onClose={() => setAdding(false)}
                onPick={(k) => {
                  setFocus(A.addVariable(k));
                  setAdding(false);
                }}
              />
            )}
          </span>
        }
      >
        {draft.variables.length === 0 ? (
          <div className="fields-empty">
            <Icon name="variable" size={18} />
            <p>Variables are what changes per image: a caption, a photo, a colour. Add one, then bind any setting of a part to it with the {"{ }"} button.</p>
          </div>
        ) : (
          <p className="muted small">Each image starts from these defaults. Defaults can use data every listing has.</p>
        )}
        {draft.variables.map((v, i) => (
          <VariableCard key={i} v={v} draft={draft} ctx={ctx} autoFocus={focus === v.name} />
        ))}
      </Section>
      <LayersSection nodes={draft.elements} presets={presetsOf(get())} variables={draft.variables}>
        Add text, a picture, a sticker or a shape from the toolbar below.
      </LayersSection>
    </>
  );
}

function VariableCard({ v, draft, ctx, autoFocus }) {
  const uses = draft.elements.filter((el) => attrsOf(el.type).some((a) => refsIn(el[a.key]).includes(`var.${v.name}`))).length;
  const issues = evaluate(v.default, v.kind, envFor(ctx, { where: "default" })).issues.filter((i) => i.level === "error");
  return (
    <VarCard
      kind={v.kind}
      label={v.label}
      path={`var.${v.name}`}
      autoFocus={autoFocus}
      onRename={(t) => A.renameVariable(v.name, t)}
      onKind={(k) => A.setVariableKind(v.name, k)}
      onRemove={() => A.removeVariable(v.name)}
      onMove={(d) => A.moveVariable(v.name, d)}
      issues={issues}
      note={uses ? `Used by ${uses} part${uses === 1 ? "" : "s"}` : "Not used yet: select a part and bind a setting with { }"}
    >
      <div className="default-row">
        <span className="default-label">Default</span>
        <div className="default-value">
          <ValueEditor kind={v.kind} value={v.default} where="default" onChange={(x, merge) => A.setVariableDefault(v.name, x, merge)} placeholder="Default, or { for listing data" />
        </div>
      </div>
    </VarCard>
  );
}

// ---- image choices -----------------------------------------------------------------------------

function uploads() {
  try {
    return JSON.parse(localStorage.getItem("overlay-spike-uploads") ?? "[]");
  } catch {
    return [];
  }
}

// Mockup only: the sim workspace's common-media pictures (1024px copies). The real app lists
// common-media/ through GET /api/common-media, and an upload here would save into it.
const COMMON_MEDIA = [
  { src: "mock/common-media/cc1717-info-card.jpg", label: "Info card" },
  { src: "mock/common-media/cc1717-size-guide-male-and-female.jpg", label: "Size guide, male and female" },
];

/** Pictures by where they come from: this listing, then the shop's common media and uploads. */
function imageGroups(kind, ctx) {
  const listing = [];
  for (const sample of ctx?.listing?.samples ?? []) {
    if (sample.photo) listing.push({ src: sample.photo, label: `${sample.label} · photo` });
    for (const [id, src] of Object.entries(sample.proofs)) listing.push({ src, label: `${sample.label} · proof ${id}` });
  }
  if (kind === "sample-image") return [{ title: "This listing", opts: listing }];
  if (ctx?.listing?.design) listing.push({ src: ctx.listing.design, label: "Listing design" });
  const common = [...COMMON_MEDIA, ...uploads().map((u) => ({ src: u.src, label: u.name }))];
  const stickers = EMOJI.map((n) => ({ src: emojiSrc(n), label: n.replaceAll("_", " "), sticker: true }));
  return [
    { title: "This listing", opts: listing },
    { title: "Common media", opts: common, upload: true },
    { title: "Stickers", opts: stickers },
  ];
}

const imageOptions = (kind, ctx) => imageGroups(kind, ctx).flatMap((g) => g.opts);

export async function uploadFile(file) {
  const res = await fetch(`/api/upload?name=${encodeURIComponent(file.name)}`, { method: "POST", body: file });
  const { src } = await res.json();
  localStorage.setItem("overlay-spike-uploads", JSON.stringify([{ src, name: file.name }, ...uploads()].slice(0, 24)));
  return src;
}

/** An image value as one compact row (thumbnail and name); the pictures open in a flyout. */
function ImageSelect({ value, onPick, ctx }) {
  const [open, setOpen] = useState(null);
  const btn = useRef(null);
  // Fixed to the window, beside the panel's scroll box: below the row when it fits, else above.
  const place = () => {
    const r = btn.current.getBoundingClientRect();
    const h = Math.min(472, window.innerHeight * 0.6 + 12);
    const top = r.bottom + 6 + h <= window.innerHeight - 8 ? r.bottom + 6 : Math.max(8, r.top - 6 - h);
    return { position: "fixed", top, right: Math.max(8, window.innerWidth - r.right), left: "auto" };
  };
  const known = imageGroups("image", ctx)
    .flatMap((g) => g.opts)
    .find((o) => o.src === value);
  const name = !value ? "Choose a picture" : known?.label ?? decodeURIComponent(value.split("/").pop()).replace(/\.[a-z0-9]+$/i, "");
  return (
    <span className="bind image-select">
      <button ref={btn} type="button" className={`image-select-btn ${open ? "on" : ""}`} onClick={() => setOpen((o) => (o ? null : place()))} aria-expanded={!!open}>
        <span className={`image-select-thumb ${known?.sticker ? "sticker" : ""}`}>{value ? <img src={value} alt="" /> : <Icon name="image" size={15} />}</span>
        <span className="image-select-name">{name}</span>
        <Icon name="chevronDown" size={14} />
      </button>
      {open && (
        <Menu anchor={btn.current} onClose={() => setOpen(null)} align="right" style={open}>
          <div className="image-flyout">
            <ImagePicker
              value={value}
              ctx={ctx}
              onPick={(src) => {
                onPick(src);
                setOpen(null);
              }}
            />
          </div>
        </Menu>
      )}
    </span>
  );
}

function ImagePicker({ kind = "image", value, onPick, ctx, large, opts: only, upload = kind !== "sample-image" }) {
  const groups = only ? [{ title: null, opts: only, upload }] : imageGroups(kind, ctx).map((g) => ({ ...g, upload: upload && g.upload }));
  const input = useRef(null);
  return (
    <div className="pick-groups">
      {groups.map((g, gi) =>
        g.opts.length || g.upload ? (
          <div key={gi}>
            {g.title && groups.length > 1 && <div className="pick-group-title">{g.title}</div>}
            <div className={`pick-grid ${large ? "large" : ""} ${g.opts[0]?.sticker ? "stickers" : ""}`}>
              {g.opts.map((o) => (
                <button key={o.src} type="button" className={`pick ${o.sticker ? "pick-sticker" : ""} ${o.src === value ? "on" : ""}`} onClick={() => onPick(o.src)} title={o.label}>
                  <img src={o.src} alt={o.label} loading="lazy" />
                </button>
              ))}
              {g.upload && (
                <button type="button" className="pick pick-upload" onClick={() => input.current.click()} title="Upload a picture">
                  <Icon name="upload" size={18} />
                  <span>Upload</span>
                </button>
              )}
            </div>
          </div>
        ) : null,
      )}
      {upload && (
        <input
          ref={input}
          type="file"
          accept="image/*"
          hidden
          onChange={async (e) => {
            const file = e.target.files?.[0];
            if (file) onPick(await uploadFile(file));
            e.target.value = "";
          }}
        />
      )}
      {kind === "sample-image" && !groups.some((g) => g.opts.length) && <p className="muted small">This listing has no custom samples.</p>}
    </div>
  );
}

// ---- libraries for the add tools ---------------------------------------------------------------

function TextLibrary() {
  useEffect(() => {
    TEXT_STYLES.forEach((t) => ensureFont(t.fontFamily, t.fontWeight));
  }, []);
  return (
    <>
      <Header title="Text" sub="Click on the image to start typing, or add a style." onClose={backToSelect} />
      <Section>
        <div className="styles">
          {TEXT_STYLES.map((t) => (
            <button
              key={t.name}
              type="button"
              className="style-card"
              onClick={() => A.addNode({ ...newText(t, A.centre()) })}
              style={{ fontFamily: `'${t.fontFamily}'`, fontWeight: t.fontWeight, letterSpacing: (t.letterSpacing ?? 0) / 4 }}
            >
              {t.text}
              <small>{t.name}</small>
            </button>
          ))}
        </div>
      </Section>
    </>
  );
}

function ImageLibrary() {
  const ctx = ctxOf(get());
  const add = async (src) => A.addNode(newImage(src, A.centre(), await naturalSize(src)));
  return (
    <>
      <Header title="Image" sub="Pictures from this listing or the shop's common media, or upload your own." onClose={backToSelect} />
      {imageGroups("image", ctx).map((g) => (
        <Section key={g.title} title={g.title} aside={<span className="count">{g.opts.length}</span>}>
          {g.opts.length || g.upload ? <ImagePicker value={null} onPick={add} ctx={ctx} large opts={g.opts} upload={!!g.upload} /> : <p className="muted small">No pictures on this listing yet.</p>}
        </Section>
      ))}
    </>
  );
}

function StickerLibrary() {
  const s = get();
  const preset = inPreset(s);
  return (
    <>
      <Header title="Stickers" sub={preset ? "Emoji art for this component." : "Emoji art. Badges, tags and other graphics with text are components: Add component (L)."} onClose={backToSelect} />
      <Section title="Emoji" aside={<span className="muted tiny">Fluent Emoji · MIT</span>}>
        <div className="emoji-grid">
          {EMOJI.map((n) => (
            <button key={n} type="button" className="emoji" onClick={() => A.addNode(newArt(emojiSrc(n), A.centre()))} title={n.replaceAll("_", " ")}>
              <img src={emojiSrc(n)} alt="" />
            </button>
          ))}
        </div>
      </Section>
    </>
  );
}

function PresetLibrary() {
  const s = get();
  return (
    <>
      <Header title="Add component" sub="Add one to this image. Each stays linked to its component." onClose={backToSelect} />
      <Section>
        <PresetGrid presets={s.doc.presets} showEdit />
      </Section>
      <p className="muted small pad">To make your own, select things on the image and choose New component, or open Graphic components.</p>
    </>
  );
}

function PresetGrid({ presets, showEdit = true }) {
  return (
    <div className="preset-grid">
      {presets.map((p) => (
        <PresetCard key={p.id} preset={p} showEdit={showEdit} />
      ))}
    </div>
  );
}

function PresetCard({ preset, showEdit }) {
  const s = get();
  const ctx = ctxOf(s);
  const thumb = useThumb(presetScene(preset, ctx), 220);
  const uses = usagesOf(s.doc, preset.id).length;
  return (
    <div className="preset-card">
      <button type="button" className="preset-add" onClick={() => A.addPreset(preset)} title={`Add ${preset.name}`}>
        <span className="preset-thumb">{thumb ? <img src={thumb} alt="" /> : <span className="shimmer" />}</span>
        <span className="preset-name">{preset.name}</span>
        <span className="preset-meta">
          {preset.variables.length} variable{preset.variables.length === 1 ? "" : "s"}
          {uses ? ` · on ${uses}` : ""}
        </span>
      </button>
      {showEdit && <IconButton icon="edit" label="Edit component" size={15} className="preset-edit" onClick={() => A.editComponent(preset.id)} />}
    </div>
  );
}

export { commit };
