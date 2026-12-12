// SPIKE, throwaway. The one contextual panel: what it shows follows the selection, then the tool.
import { useEffect, useRef, useState } from "react";
import { BINDABLE, KINDS, TEXT_STYLES, newArt, newImage, newText, sourceLabel, sourceOptions } from "../core/model.js";
import { tokensIn, variableState } from "../core/resolve.js";
import * as A from "./actions.js";
import { ensureFont, naturalSize } from "./assets.js";
import { canvasApi } from "./Canvas.jsx";
import { Button, ColourField, IconButton, Menu, MenuItem, NumberField, Row, Section, Segmented, Slider, TextField, Toggle } from "./controls.jsx";
import FontPicker from "./FontPicker.jsx";
import { Icon } from "./icons.jsx";
import { commit, ctxOf, get, imageByKey, inPreset, nodesOf, presetsOf, resetAll, setUi, toast, usagesOf, useStore } from "./store.js";
import { exportPng, imageScene, presetScene, useThumb } from "./thumbs.js";

const EMOJI = "artist_palette balloon bone butterfly camera cat_face check_mark_button cherry_blossom christmas_tree crown dog dog_face fire four_leaf_clover glowing_star guitar hibiscus hundred_points musical_notes party_popper paw_prints raccoon rainbow red_heart ribbon rocket rose sparkles sparkling_heart star sun sunflower teddy_bear wrapped_gift".split(" ");
const emojiSrc = (n) => `stickers/fluent/${n}.svg`;

const TYPE_NAMES = { text: "Text", image: "Image", shape: "Shape", art: "Sticker", instance: "Preset" };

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
  else if (picked.length === 1) body = <ElementPanel el={picked[0]} draft={preset ? doc.draft : null} />;
  else if (!preset && ui.tool === "text") body = <TextLibrary />;
  else if (ui.tool === "image") body = <ImageLibrary />;
  else if (ui.tool === "sticker") body = <StickerLibrary />;
  else if (!preset && ui.tool === "polaroid") body = <PresetLibrary category="polaroid" />;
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

// ---- image (nothing selected) ------------------------------------------------------------------

function ImagePanel() {
  const s = get();
  const ctx = ctxOf(s);
  const nodes = nodesOf(s);
  const presets = presetsOf(s);
  const [busy, setBusy] = useState(false);
  if (!ctx) return null;
  const label = `${ctx.image.mockup} · ${ctx.image.colourName}`;
  return (
    <>
      <Header title={ctx.listing.label} sub={<span className="cap">{label}</span>} />
      <Section title="On this image" aside={<span className="count">{nodes.length || ""}</span>}>
        {nodes.length ? (
          <ul className="layers">
            {[...nodes].reverse().map((n) => (
              <LayerRow key={n.id} node={n} presets={presets} />
            ))}
          </ul>
        ) : (
          <div className="empty">
            <Icon name="sparkle" size={20} />
            <p>Nothing on this image yet.</p>
            <p className="muted">Add a Polaroid, a sticker or some text from the toolbar below.</p>
          </div>
        )}
      </Section>
      <div className="panel-foot">
        <Button
          icon="download"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            await exportPng(imageScene(nodes, presets, ctx), `${ctx.image.entryId}.png`).finally(() => setBusy(false));
          }}
        >
          {busy ? "Rendering…" : "Export PNG"}
        </Button>
        <Button kind="ghost" onClick={() => confirmReset()} title="Forget all changes and start from the seeded presets">
          Reset demo
        </Button>
      </div>
    </>
  );
}

function confirmReset() {
  toast("This clears every change in this prototype.", { label: "Reset", run: resetAll });
}

function layerName(n, presets) {
  if (n.type === "instance") return presets.find((p) => p.id === n.preset)?.name ?? "Missing preset";
  if (n.type === "text") return n.text?.trim() || "Empty text";
  if (n.type === "art") return (n.src ?? "").split("/").pop().replace(".svg", "").replaceAll("_", " ");
  if (n.type === "shape") return n.shape === "ellipse" ? "Ellipse" : "Rectangle";
  return "Image";
}

function LayerRow({ node, presets }) {
  const icon = { instance: "preset", text: "text", image: "image", art: "sticker", shape: "grid" }[node.type];
  return (
    <li>
      <button type="button" className="layer" onClick={() => A.select([node.id])}>
        <Icon name={icon} size={16} />
        <span className="layer-name">{layerName(node, presets)}</span>
        {node.type === "instance" && <span className="chip chip-linked">Linked</span>}
      </button>
    </li>
  );
}

// ---- several selected ----------------------------------------------------------------------------

function MultiPanel({ nodes, preset }) {
  const [naming, setNaming] = useState(false);
  const [name, setName] = useState("");
  const hasInstance = nodes.some((n) => n.type === "instance");
  return (
    <>
      <Header title={`${nodes.length} selected`} onClose={deselect} />
      {!preset && (
        <Section title="Make a preset">
          <p className="muted small">Save these as a preset you can add to any image. You'll choose what changes per listing next.</p>
          {hasInstance ? (
            <p className="note">The selection includes a linked preset. Unlink it with Edit freely first.</p>
          ) : naming ? (
            <div className="inline-form">
              <TextField value={name} onChange={setName} placeholder="Preset name" autoFocus />
              <Button kind="primary" onClick={() => A.saveAsPreset(name.trim(), canvasApi.selectionBox())}>
                Save
              </Button>
            </div>
          ) : (
            <Button kind="primary" icon="preset" onClick={() => setNaming(true)}>
              Save as preset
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
  if (!preset) return <Header title="Missing preset" onClose={deselect} />;
  const states = variableState(preset, node.values, ctx);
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
        sub={`Follows its preset · on ${uses} image${uses === 1 ? "" : "s"}`}
        onClose={deselect}
      />
      <Section title="Fill in">
        {preset.variables.length ? (
          preset.variables.map((v) => <VariableField key={v.name} variable={v} state={states[v.name]} instance={node} ctx={ctx} />)
        ) : (
          <p className="muted small">This preset has no variables. Edit the preset to choose what can change per image.</p>
        )}
      </Section>
      <Section title="Preset">
        <div className="stack">
          <Button icon="edit" onClick={() => A.openPreset(preset.id)}>
            Edit preset
          </Button>
          {confirm ? (
            <div className="confirm">
              <p>
                Unlink this copy so you can move and restyle its parts? It stops following changes to <b>{preset.name}</b>.
              </p>
              <div className="btn-row">
                <Button kind="danger" icon="unlink" onClick={() => A.detach(node.id)}>
                  Unlink and edit
                </Button>
                <Button kind="ghost" onClick={() => setConfirm(false)}>
                  Cancel
                </Button>
              </div>
            </div>
          ) : (
            <Button kind="ghost" icon="unlink" onClick={() => setConfirm(true)}>
              Edit freely…
            </Button>
          )}
        </div>
      </Section>
      <OrderSection />
    </>
  );
}

function SourceNote({ variable, state, onReset, listing }) {
  const label = sourceLabel(variable.source, listing);
  if (state.from === "override")
    return (
      <div className="source">
        <span className="dot dot-override" />
        Changed for this image
        <button type="button" className="link" onClick={onReset}>
          <Icon name="reset" size={13} /> {label ? "Use listing value" : "Use default"}
        </button>
      </div>
    );
  if (state.from === "listing")
    return (
      <div className="source">
        <span className="dot dot-listing" />
        From listing · {label}
      </div>
    );
  return (
    <div className="source">
      <span className="dot" />
      Preset default
      {variable.source ? (variable.source.startsWith("sample.") && !listing?.samples?.length ? " · no custom samples on this listing" : ` · this listing has no ${label?.toLowerCase()}`) : ""}
    </div>
  );
}

function VariableField({ variable: v, state, instance, ctx }) {
  const set = (value, merge = true) => A.setVariable(instance.id, v.name, value, merge);
  const reset = () => A.setVariable(instance.id, v.name, undefined, false);
  return (
    <div className="var-field">
      <div className="var-label">{v.label}</div>
      <ValueControl kind={v.kind} value={state.value} onChange={set} ctx={ctx} />
      <SourceNote variable={v} state={state} onReset={reset} listing={ctx?.listing} />
    </div>
  );
}

function ValueControl({ kind, value, onChange, ctx }) {
  if (kind === "text") return <TextField value={value ?? ""} onChange={(t) => onChange(t)} />;
  if (kind === "number") return <Slider value={Number(value) || 0} min={6} max={400} onChange={(n) => onChange(n)} />;
  if (kind === "colour") return <ColourField value={value ?? "#000000"} onChange={(c) => onChange(c, false)} />;
  if (kind === "visible") return <Toggle value={value !== false} onChange={(b) => onChange(b, false)} label={value !== false ? "Shown" : "Hidden"} />;
  return <ImagePicker kind={kind} value={value} onPick={(src) => onChange(src, false)} ctx={ctx} />;
}

// ---- image choices -----------------------------------------------------------------------------

function uploads() {
  try {
    return JSON.parse(localStorage.getItem("overlay-spike-uploads") ?? "[]");
  } catch {
    return [];
  }
}

function imageOptions(kind, ctx) {
  const opts = [];
  for (const sample of ctx?.listing?.samples ?? []) {
    if (sample.photo) opts.push({ src: sample.photo, label: `${sample.label} · photo` });
    for (const [id, src] of Object.entries(sample.proofs)) opts.push({ src, label: `${sample.label} · proof ${id}` });
  }
  if (kind !== "sample-image") {
    if (ctx?.listing?.design) opts.push({ src: ctx.listing.design, label: "Listing design" });
    for (const u of uploads()) opts.push({ src: u.src, label: u.name });
  }
  return opts;
}

export async function uploadFile(file) {
  const res = await fetch(`/api/upload?name=${encodeURIComponent(file.name)}`, { method: "POST", body: file });
  const { src } = await res.json();
  localStorage.setItem("overlay-spike-uploads", JSON.stringify([{ src, name: file.name }, ...uploads()].slice(0, 24)));
  return src;
}

function ImagePicker({ kind = "image", value, onPick, ctx, large }) {
  const opts = imageOptions(kind, ctx);
  const input = useRef(null);
  return (
    <div className={`pick-grid ${large ? "large" : ""}`}>
      {opts.map((o) => (
        <button key={o.src} type="button" className={`pick ${o.src === value ? "on" : ""}`} onClick={() => onPick(o.src)} title={o.label}>
          <img src={o.src} alt={o.label} loading="lazy" />
        </button>
      ))}
      {kind !== "sample-image" && (
        <button type="button" className="pick pick-upload" onClick={() => input.current.click()} title="Upload a picture">
          <Icon name="upload" size={18} />
          <span>Upload</span>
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
        </button>
      )}
      {kind === "sample-image" && !opts.length && <p className="muted small">This listing has no custom samples.</p>}
    </div>
  );
}

// ---- one element -----------------------------------------------------------------------------

function ElementPanel({ el, draft }) {
  const set = (patch, merge) => A.update([el.id], patch, merge ? `${el.id}:${merge}` : null);
  const title = { text: "Text", image: "Image", shape: "Shape", art: "Sticker" }[el.type];
  const bindable = draft ? BINDABLE[el.type] ?? [] : [];
  const bind = (key) => {
    const b = bindable.find((x) => x.key === key);
    return b ? <BindTag el={el} prop={b} draft={draft} /> : null;
  };
  const boundVar = (key) => (draft && el.bind?.[key] ? draft.variables.find((v) => v.name === el.bind[key]) : null);
  // A bound property's control edits the variable's default.
  const field = (key, fallback) => {
    const v = boundVar(key);
    if (!v) return { value: el[key] ?? fallback, onChange: (x, merge = key) => set({ [key]: x }, merge) };
    return { value: v.default ?? fallback, onChange: (x) => A.updateVariable(v.name, { default: x }, `def:${v.name}`) };
  };
  return (
    <>
      <Header title={title} sub={draft ? `Part of ${draft.name}` : null} onClose={deselect} />
      {el.type === "text" && <TextControls el={el} set={set} draft={draft} bind={bind} field={field} />}
      {el.type === "image" && <ImageControls el={el} set={set} bind={bind} field={field} />}
      {el.type === "shape" && <ShapeControls el={el} set={set} bind={bind} field={field} />}
      {el.type === "art" && <ArtControls el={el} set={set} bind={bind} field={field} />}
      <Section title="Effects">
        <Row label="Opacity">
          <Slider value={Math.round((el.opacity ?? 1) * 100)} min={0} max={100} unit="%" onChange={(v) => set({ opacity: v / 100 }, "opacity")} />
        </Row>
        <Row label="Shadow">
          <Slider value={Math.round((el.shadow ?? 0) * 100)} min={0} max={100} unit="%" onChange={(v) => set({ shadow: v / 100 }, "shadow")} />
        </Row>
        {draft && (
          <Row label="Visible" extra={bind("visible")}>
            {boundVar("visible") ? <span className="muted small">Set per image</span> : <Toggle value={el.visible !== false} onChange={(b) => set({ visible: b })} />}
          </Row>
        )}
      </Section>
      <OrderSection />
    </>
  );
}

function TextControls({ el, set, draft, bind, field }) {
  const textVars = draft ? draft.variables.filter((v) => v.kind === "text") : [];
  const fill = field("fill", "#000000");
  const size = field("fontSize", 100);
  const single = draft && tokensIn(el.text).length === 1 && /^\s*\{\{[^}]+\}\}\s*$/.test(el.text);
  const tokenVar = single ? draft.variables.find((v) => v.name === tokensIn(el.text)[0]) : null;
  return (
    <>
      <Section title="Text">
        {draft ? (
          <>
            <Row label="Content" extra={bind("text")}>
              {tokenVar ? (
                <TextField value={tokenVar.default ?? ""} placeholder="Default value" onChange={(t) => A.updateVariable(tokenVar.name, { default: t }, `def:${tokenVar.name}`)} />
              ) : (
                <TextField multiline value={el.text} onChange={(t) => set({ text: t }, "text")} />
              )}
            </Row>
            {!tokenVar && textVars.length > 0 && (
              <div className="token-row">
                <span className="muted small">Insert</span>
                {textVars.map((v) => (
                  <button key={v.name} type="button" className="token" onClick={() => set({ text: `${el.text}{{${v.name}}}` })}>
                    {`{{${v.name}}}`}
                  </button>
                ))}
              </div>
            )}
          </>
        ) : (
          <Row label="Content">
            <TextField multiline value={el.text} onChange={(t) => set({ text: t }, "text")} />
          </Row>
        )}
        <Row label="Font">
          <FontPicker value={el.fontFamily} onChange={(f) => set({ fontFamily: f })} />
        </Row>
        <Row label="Size" extra={bind("fontSize")}>
          <div className="pair">
            <NumberField value={size.value} onChange={(v) => size.onChange(v, "size")} unit="px" />
            <Segmented
              value={Number(el.fontWeight) >= 600 ? 700 : 400}
              options={[
                { value: 400, label: "Regular" },
                { value: 700, label: "Bold" },
              ]}
              onChange={(w) => {
                ensureFont(el.fontFamily, w);
                set({ fontWeight: w });
              }}
            />
          </div>
        </Row>
        <Row label="Colour" extra={bind("fill")}>
          <ColourField value={fill.value} onChange={(c) => fill.onChange(c, null)} />
        </Row>
        <Row label="Align">
          <Segmented
            value={el.align ?? "center"}
            options={[
              { value: "left", icon: "alignLeft", title: "Left" },
              { value: "center", icon: "alignCenter", title: "Centre" },
              { value: "right", icon: "alignRight", title: "Right" },
            ]}
            onChange={(a) => set({ align: a })}
          />
        </Row>
      </Section>
      <Section title="Shape">
        <Row label="Curve">
          <Slider value={el.arc ?? 0} min={-300} max={300} step={5} unit="°" onChange={(v) => set({ arc: v }, "arc")} />
        </Row>
        <Row label="Spacing">
          <Slider value={el.letterSpacing ?? 0} min={-10} max={40} step={0.5} onChange={(v) => set({ letterSpacing: v }, "spacing")} />
        </Row>
        <Row label="Line height">
          <Slider value={el.lineHeight ?? 1.15} min={0.7} max={2.2} step={0.05} onChange={(v) => set({ lineHeight: v }, "lh")} />
        </Row>
        <Row label="Outline">
          <Slider value={Math.round((el.outline ?? 0) * 100)} min={0} max={100} unit="%" onChange={(v) => set({ outline: v / 100 }, "outline")} />
        </Row>
        {(el.outline ?? 0) > 0 && (
          <Row label="Outline colour">
            <ColourField value={el.outlineColour ?? "#ffffff"} onChange={(c) => set({ outlineColour: c })} />
          </Row>
        )}
      </Section>
    </>
  );
}

function ImageControls({ el, set, bind, field }) {
  const ctx = ctxOf(get());
  const src = field("src", null);
  return (
    <>
      <Section title="Picture" aside={bind("src")}>
        <ImagePicker value={src.value} onPick={(v) => src.onChange(v, null)} ctx={ctx} />
      </Section>
      <Section title="Framing">
        <Row label="Fit">
          <Segmented
            value={el.fit ?? "cover"}
            options={[
              { value: "cover", label: "Fill" },
              { value: "contain", label: "Whole" },
            ]}
            onChange={(f) => set({ fit: f })}
          />
        </Row>
        {(el.fit ?? "cover") === "cover" && (
          <>
            <Row label="Focus ↔">
              <Slider value={Math.round((el.focusX ?? 0.5) * 100)} min={0} max={100} unit="%" onChange={(v) => set({ focusX: v / 100 }, "fx")} />
            </Row>
            <Row label="Focus ↕">
              <Slider value={Math.round((el.focusY ?? 0.5) * 100)} min={0} max={100} unit="%" onChange={(v) => set({ focusY: v / 100 }, "fy")} />
            </Row>
          </>
        )}
        <Row label="Corners">
          <Slider value={el.cornerRadius ?? 0} min={0} max={Math.round(Math.min(el.width, el.height) / 2)} onChange={(v) => set({ cornerRadius: v }, "radius")} />
        </Row>
      </Section>
    </>
  );
}

function ShapeControls({ el, set, bind, field }) {
  const fill = field("fill", "#cccccc");
  const stroke = field("stroke", "#ffffff");
  return (
    <Section title="Shape">
      <Row label="Kind">
        <Segmented
          value={el.shape}
          options={[
            { value: "rect", label: "Rectangle" },
            { value: "ellipse", label: "Ellipse" },
          ]}
          onChange={(v) => set({ shape: v })}
        />
      </Row>
      <Row label="Fill" extra={bind("fill")}>
        <ColourField value={fill.value} onChange={(c) => fill.onChange(c, null)} />
      </Row>
      <Row label="Outline" extra={bind("stroke")}>
        <ColourField value={stroke.value} onChange={(c) => stroke.onChange(c, null)} />
      </Row>
      <Row label="Outline width">
        <Slider value={el.strokeWidth ?? 0} min={0} max={60} onChange={(v) => set({ strokeWidth: v }, "sw")} />
      </Row>
      {el.shape === "rect" && (
        <Row label="Corners">
          <Slider value={el.cornerRadius ?? 0} min={0} max={Math.round(Math.min(el.width, el.height) / 2)} onChange={(v) => set({ cornerRadius: v }, "radius")} />
        </Row>
      )}
    </Section>
  );
}

function ArtControls({ el, bind, field }) {
  const src = field("src", null);
  return (
    <Section title="Sticker" aside={bind("src")}>
      <div className="emoji-grid">
        {EMOJI.map((n) => (
          <button key={n} type="button" className={`emoji ${src.value === emojiSrc(n) ? "on" : ""}`} onClick={() => src.onChange(emojiSrc(n), null)} title={n.replaceAll("_", " ")}>
            <img src={emojiSrc(n)} alt="" />
          </button>
        ))}
      </div>
    </Section>
  );
}

/** In the preset editor: bind a property to a variable, or show which one it uses. */
function BindTag({ el, prop, draft }) {
  const [open, setOpen] = useState(false);
  const btn = useRef(null);
  const isText = prop.key === "text";
  const tokenName = isText && /^\s*\{\{[^}]+\}\}\s*$/.test(el.text) ? tokensIn(el.text)[0] : null;
  const name = isText ? tokenName : el.bind?.[prop.key];
  const v = name ? draft.variables.find((x) => x.name === name) : null;
  const choices = draft.variables.filter((x) => x.kind === prop.kind || (prop.kind === "image" && x.kind === "sample-image"));
  const current = isText ? el.text : el[prop.key];
  return (
    <span className="bind">
      <button ref={btn} type="button" className={`bind-btn ${v ? "bound" : ""}`} onClick={() => setOpen((o) => !o)} title={v ? `Uses variable "${v.label}"` : "Make this a variable"}>
        <Icon name="variable" size={13} />
        {v && <span>{v.label}</span>}
      </button>
      {open && (
        <Menu anchor={btn.current} onClose={() => setOpen(false)} align="left">
          {v ? (
            <>
              <div className="menu-title">Uses “{v.label}”</div>
              <MenuItem icon="unlink" onClick={() => { A.unbindProp(el.id, prop.key, v.default ?? current); setOpen(false); }}>
                Stop using the variable
              </MenuItem>
            </>
          ) : (
            <>
              <div className="menu-title">{prop.label}: changes per image</div>
              <MenuItem icon="plus" onClick={() => { A.bindProp(el.id, prop.key, prop.kind, null, current, defaultLabel(el, prop)); setOpen(false); }}>
                New variable
              </MenuItem>
              {choices.map((c) => (
                <MenuItem key={c.name} icon="variable" onClick={() => { A.bindProp(el.id, prop.key, prop.kind, c.name, current); setOpen(false); }}>
                  Use “{c.label}”
                </MenuItem>
              ))}
            </>
          )}
        </Menu>
      )}
    </span>
  );
}

function defaultLabel(el, prop) {
  if (prop.key === "text") return "Caption";
  if (prop.key === "src") return el.type === "art" ? "Sticker" : "Picture";
  if (prop.key === "visible") return `Show ${TYPE_NAMES[el.type]?.toLowerCase() ?? "part"}`;
  return `${TYPE_NAMES[el.type] ?? "Part"} ${prop.label.toLowerCase()}`;
}

// ---- the preset being edited ---------------------------------------------------------------------

function PresetPanel({ draft }) {
  const s = get();
  const ctx = ctxOf(s);
  const usages = usagesOf(s.doc, draft.id);
  return (
    <>
      <Header title="Preset" sub="Changes here apply to every linked image when you save." />
      <Section title="Name">
        <TextField value={draft.name} onChange={(t) => A.renamePreset(t)} />
      </Section>
      <Section
        title="Variables"
        aside={<span className="muted small">{draft.variables.length ? "" : "none yet"}</span>}
      >
        {draft.variables.length === 0 && (
          <p className="muted small">
            Select a part and press <Icon name="variable" size={12} /> next to a setting to let it change per image, e.g. a caption, a photo or a colour.
          </p>
        )}
        {draft.variables.map((v) => (
          <VariableEditor key={v.name} v={v} draft={draft} ctx={ctx} />
        ))}
      </Section>
      <Section title="Preview with">
        <select className="field" value={s.ui.previewKey ?? ""} onChange={(e) => setUi({ previewKey: e.target.value })}>
          {s.listings.map((l) => (
            <optgroup key={l.name} label={l.label}>
              {l.images.map((i) => (
                <option key={i.key} value={i.key}>
                  {i.mockup} · {i.colourName}
                </option>
              ))}
            </optgroup>
          ))}
        </select>
      </Section>
      <Section title={`Used on ${usages.length} image${usages.length === 1 ? "" : "s"}`}>
        {usages.length ? (
          <ul className="usages">
            {usages.map((u) => (
              <UsageRow key={u.key + u.node.id} usage={u} draft={draft} active={u.key === s.ui.previewKey} />
            ))}
          </ul>
        ) : (
          <p className="muted small">Not on any image yet.</p>
        )}
      </Section>
    </>
  );
}

function UsageRow({ usage, draft, active }) {
  const s = get();
  const ctx = imageByKey(s, usage.key);
  const nodes = s.doc.images[usage.key]?.elements ?? [];
  const presets = s.doc.presets.map((p) => (p.id === draft.id ? draft : p));
  const thumb = useThumb(ctx ? imageScene(nodes, presets, ctx) : null, 112);
  if (!ctx) return null;
  const overridden = Object.keys(usage.node.values ?? {}).length;
  return (
    <li>
      <button type="button" className={`usage ${active ? "on" : ""}`} onClick={() => setUi({ previewKey: usage.key })}>
        <span className="usage-thumb">{thumb ? <img src={thumb} alt="" /> : <span className="shimmer" />}</span>
        <span className="usage-text">
          <b>{ctx.listing.label}</b>
          <span>
            {ctx.image.mockup} · {ctx.image.colourName}
            {overridden ? ` · ${overridden} changed` : ""}
          </span>
        </span>
        {active && <span className="chip">Previewing</span>}
      </button>
    </li>
  );
}

function VariableEditor({ v, draft, ctx }) {
  const options = sourceOptions(v.kind, ctx?.listing);
  const unused = !A.variableInUse(draft, v.name);
  return (
    <div className="var-edit">
      <div className="var-edit-head">
        <input className="var-name" value={v.label} onChange={(e) => A.updateVariable(v.name, { label: e.target.value }, `label:${v.name}`)} />
        <span className="chip">{KINDS[v.kind]?.label}</span>
        <IconButton icon="trash" label="Remove variable" size={15} onClick={() => A.removeVariable(v.name)} />
      </div>
      {unused && <p className="note small">Not used by any part yet.</p>}
      {options.length > 0 && (
        <Row label="From listing">
          <select className="field" value={v.source ?? ""} onChange={(e) => A.updateVariable(v.name, { source: e.target.value || undefined })}>
            <option value="">Nothing (default only)</option>
            {options.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        </Row>
      )}
      <Row label={v.source ? "Fallback" : "Default"}>
        <DefaultControl v={v} ctx={ctx} />
      </Row>
    </div>
  );
}

function DefaultControl({ v, ctx }) {
  const set = (x) => A.updateVariable(v.name, { default: x }, `def:${v.name}`);
  if (v.kind === "image" || v.kind === "sample-image") {
    return <ImagePicker kind={v.kind} value={v.default} onPick={set} ctx={ctx} />;
  }
  return <ValueControl kind={v.kind} value={v.default ?? (v.kind === "visible" ? true : "")} onChange={set} ctx={ctx} />;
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
      <Header title="Image" sub="Pictures from this listing, or upload your own." onClose={backToSelect} />
      <Section>
        <ImagePicker value={null} onPick={add} ctx={ctx} large />
      </Section>
    </>
  );
}

function StickerLibrary() {
  const s = get();
  const preset = inPreset(s);
  return (
    <>
      <Header title="Stickers" sub={preset ? "Emoji art for this preset." : "Stickers with text are presets: fill them in per image."} onClose={backToSelect} />
      {!preset && (
        <Section title="With text">
          <PresetGrid presets={s.doc.presets.filter((p) => p.category === "sticker")} />
        </Section>
      )}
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

function PresetLibrary({ category }) {
  const s = get();
  const list = category ? s.doc.presets.filter((p) => p.category === category) : s.doc.presets;
  return (
    <>
      <Header
        title={category === "polaroid" ? "Polaroid" : "Presets"}
        sub={category === "polaroid" ? "A photo card that fills from the listing's sample." : "Add one to this image. Each stays linked to its preset."}
        onClose={backToSelect}
      />
      <Section>
        <PresetGrid presets={list} showEdit />
      </Section>
      {!category && <p className="muted small pad">To make your own, select things on the image and choose Save as preset.</p>}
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
      {showEdit && <IconButton icon="edit" label="Edit preset" size={15} className="preset-edit" onClick={() => A.openPreset(preset.id)} />}
    </div>
  );
}

export { commit };
