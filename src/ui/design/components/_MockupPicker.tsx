// The Listing Images tab's mockup picker, made general: a template list with colour chips
// (the app's locator markup and classes) and the preview pane with Adjust position (the
// template-positions stage). Two callers:
//   - listing: picks the listing's default proof mockup and its position, across the
//     colours the listing sells;
//   - order: starts from the listing's default and adjusts it for one order, in the one
//     colour the buyer ordered.
import { useState } from "react";
import { LabelSearch } from "../../src/components/LabelSearch";
import { PositionStage } from "../scenes/template-positions/_PositionStage";
import { clampPose, type Pose, type Rect } from "../scenes/template-positions/_geometry";
import { limits } from "../scenes/template-positions/_fixtures";
import "../scenes/template-positions/_positions.css";
import "./_MockupPicker.css";

export type MockupTemplate = {
  name: string;
  /** Locator subtitle, as the app words it. */
  kind: string;
  /** Mockup Templates labels, for the locator's label search. */
  labels: string[];
  box: Rect;
  /** Colour name → photo. A template with no photo in a colour can't mock that colour. */
  photos: Record<string, string>;
};

export type MockupChoice = { template: string; pose: Pose };

export const IDENTITY: Pose = { scale: 1, dx: 0, dy: 0, rotation: 0 };
const same = (a: Pose, b: Pose) => a.scale === b.scale && a.dx === b.dx && a.dy === b.dy && a.rotation === b.rotation;

type Props = {
  templates: MockupTemplate[];
  /** Colours that matter: the listing's colours, or just the ordered one. */
  colours: string[];
  artwork: string;
  value: MockupChoice;
  onChange: (c: MockupChoice) => void;
  /** Order mode: the listing's default, shown as a badge with Reset to listing. */
  listingDefault?: MockupChoice;
  /** Optional line under the preview saying who the choice applies to. */
  scope?: string;
  title?: string;
};

export function MockupPicker({ templates, colours, artwork, value, onChange, listingDefault, scope, title = "Mockup template" }: Props) {
  const [open, setOpen] = useState(value.template);
  const [colour, setColour] = useState(colours[0]);
  const [adjusting, setAdjusting] = useState(false);
  const current = templates.find((t) => t.name === value.template) ?? templates[0];
  const photo = current.photos[colour] ?? Object.values(current.photos)[0];
  const isDefault = listingDefault && listingDefault.template === value.template && same(listingDefault.pose, value.pose);
  const covered = (t: MockupTemplate) => colours.filter((c) => t.photos[c]);
  const [query, setQuery] = useState("");
  const [pills, setPills] = useState<string[]>([]);
  const term = query.trim().toLowerCase();
  const shown = templates.filter((t) => pills.every((p) => t.labels.includes(p)) && t.name.toLowerCase().includes(term));

  return (
    <div className="images-tab mp">
      <div className="locator">
        <div className="locator__head">
          <span className="locator__title">{title}</span>
        </div>
        <LabelSearch items={templates.map((t) => t.labels)} on={pills} onOn={setPills} query={query} onQuery={setQuery} />
        <div className="locator__result" role="status">
          {`${shown.length} of ${templates.length} template${templates.length === 1 ? "" : "s"}`}
        </div>
        <div className="locator__list">
          {shown.length === 0 && <p className="locator__empty">No template matches.</p>}
          {shown.map((t) => {
            const has = covered(t);
            const usable = has.length > 0;
            const chosen = t.name === value.template;
            return (
              <div key={t.name} className={[open === t.name ? "loc-tmpl loc-tmpl--open" : "loc-tmpl", usable ? "" : "mp-tmpl--off"].join(" ")}>
                <button type="button" className="loc-tmpl__head mp-head" onClick={() => setOpen(open === t.name ? "" : t.name)}>
                  <span className="loc-tmpl__mini">
                    <img src={t.photos[colour] ?? Object.values(t.photos)[0]} alt="" />
                  </span>
                  <span className="loc-tmpl__text">
                    <span className="loc-tmpl__name">{t.name}</span>
                    <span className="loc-tmpl__kind">{t.kind}</span>
                  </span>
                  {chosen && <span className="loc-tmpl__count">{listingDefault ? (isDefault ? "Listing default" : "This order") : "Proof default"}</span>}
                  {listingDefault?.template === t.name && !chosen && <span className="loc-tmpl__count">Listing default</span>}
                  <span className="loc-tmpl__caret" aria-hidden="true">
                    ▾
                  </span>
                </button>
                {open === t.name && (
                  <div className="loc-tmpl__body">
                    {usable ? (
                      <>
                        <div className="cchips">
                          {colours.map((c) => (
                            <button
                              key={c}
                              type="button"
                              className={t.photos[c] ? (chosen && c === colour ? "cchip cchip--in" : "cchip") : "cchip mp-chip--none"}
                              disabled={!t.photos[c]}
                              aria-pressed={chosen && c === colour}
                              title={t.photos[c] ? `Preview on ${c}` : `No ${c} photo`}
                              onClick={() => {
                                setColour(c);
                                if (!chosen) onChange({ template: t.name, pose: IDENTITY });
                              }}
                            >
                              {c}
                            </button>
                          ))}
                        </div>
                        {has.length < colours.length && (
                          <p className="loc-tmpl__note">
                            No photo for {colours.filter((c) => !t.photos[c]).join(", ")}. Orders in those colours use the next template that has one.
                          </p>
                        )}
                        {!chosen && (
                          <button type="button" className="btn-like btn-like--primary btn-sm" onClick={() => onChange({ template: t.name, pose: IDENTITY })}>
                            {listingDefault ? "Use for this order" : "Use as proof mockup"}
                          </button>
                        )}
                      </>
                    ) : (
                      <p className="loc-tmpl__note">
                        Photos in {Object.keys(t.photos).join(" and ")} only, none in {colours.length === 1 ? colours[0] : "this listing's colours"}.
                      </p>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      <div className="images-right">
        <div className="preview-pane">
          <div className="preview-stage preview-stage--large mp-stage">
            <PositionStage
              photo={photo}
              size={{ w: 480, h: 480 }}
              artwork={artwork}
              layers={[{ id: "main", box: current.box, pose: value.pose, label: "Design" }]}
              editing={adjusting ? "main" : null}
              ghost
              limits={limits}
              onChange={(_, p) => onChange({ ...value, pose: clampPose(p, limits) })}
            />
          </div>
          <div className="preview-foot tp-foot">
            <span className="preview-meta">
              <span className="preview-meta__title">
                {current.name} · {colour}
              </span>
              {scope && <span className="tp-note">{scope}</span>}
            </span>
            <span className="tp-controls">
              {listingDefault && !isDefault && (
                <button type="button" className="tp-link" onClick={() => onChange(listingDefault)}>
                  Reset to listing
                </button>
              )}
              {!listingDefault && !same(value.pose, IDENTITY) && (
                <button type="button" className="tp-link" onClick={() => onChange({ ...value, pose: IDENTITY })}>
                  Reset to template
                </button>
              )}
              <label className="tp-switch">
                <span>Adjust position</span>
                <button
                  type="button"
                  role="switch"
                  aria-checked={adjusting}
                  aria-label="Adjust position"
                  className={adjusting ? "switch switch--on" : "switch"}
                  onClick={() => setAdjusting(!adjusting)}
                >
                  <span className="switch__knob" />
                </button>
              </label>
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}

/** The composite on its own (no locator, no handles), for thumbnails and the order page. */
export function MockupComposite({ template, colour, artwork, pose }: { template: MockupTemplate; colour: string; artwork: string; pose: Pose }) {
  return (
    <div className="mp-composite">
      <PositionStage
        photo={template.photos[colour] ?? Object.values(template.photos)[0]}
        size={{ w: 480, h: 480 }}
        artwork={artwork}
        layers={[{ id: "main", box: template.box, pose }]}
        limits={limits}
      />
    </div>
  );
}
