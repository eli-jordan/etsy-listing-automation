import { useEffect, useRef, useState } from "react";
import { InfoIcon } from "@phosphor-icons/react/dist/csr/Info";
import { ArrowCounterClockwiseIcon } from "@phosphor-icons/react/dist/csr/ArrowCounterClockwise";
import "./marigold.css";
import { SheetGrabber } from "../phone/SheetGrabber";
import { useIsPhone } from "../phone/usePhone";
const defaults = { num_inference_steps: 10, ensemble_size: 3 };
type Key = keyof typeof defaults;
const fields = {
  num_inference_steps: {
    name: "Inference steps",
    body: "The number of denoising steps in each prediction. More steps take longer and may improve the result; extra steps do not guarantee better folds.",
    link: "https://huggingface.co/docs/diffusers/main/using-diffusers/marigold_usage#speeding-up-inference",
  },
  ensemble_size: {
    name: "Ensemble size",
    body: "The number of predictions combined for each map. More predictions can reduce inconsistent estimates, at the cost of preparation time. Three or more also enable uncertainty estimates.",
    link: "https://huggingface.co/docs/diffusers/main/using-diffusers/marigold_usage#maximizing-precision-and-ensembling",
  },
};
export function InferenceSettings({
  value,
  onSave,
  templateName,
  limits = { num_inference_steps: 10, ensemble_size: 3 },
  capabilityKnown = false,
}: {
  value: typeof defaults;
  onSave: (value: typeof defaults) => void;
  templateName: string;
  limits?: typeof defaults;
  capabilityKnown?: boolean;
}) {
  const [open, setOpen] = useState(false);

  const [draft, setDraft] = useState(defaults);

  const [highlight, setHighlight] = useState<Key | null>(null);
  const dialog = useRef<HTMLElement>(null);
  const launch = useRef<HTMLButtonElement>(null);
  const phone = useIsPhone();
  // Not on a phone, where focusing a field opens the keyboard over the sheet
  // before the seller has read it.
  useEffect(() => {
    if (open && !phone) dialog.current?.querySelector<HTMLInputElement>("input")?.focus();
  }, [open, phone]);
  const close = () => {
    setOpen(false);
    launch.current?.focus();
  };
  return (
    <div className="font-body [&_svg]:shrink-0">
      <button
        ref={launch}
        className="btn btn-secondary w-full justify-between! px-[13px] py-[11px] phone:min-h-[44px]"
        onClick={() => {
          setDraft({ ...value });
          setOpen(true);
        }}
      >
        Advanced settings <span>→</span>
      </button>
      {open && (
        <div
          className="fixed inset-0 z-60 flex items-center justify-center bg-[#3028204d] p-[20px] max-[600px]:p-[10px] phone:items-end phone:p-0"
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              e.stopPropagation();
              close();
            }
            if (e.key === "Tab") {
              const elements = dialog.current?.querySelectorAll<HTMLElement>(
                "button:not(:disabled), input, a[href]",
              );
              if (!elements?.length) return;
              const first = elements[0],
                last = elements[elements.length - 1];
              if (e.shiftKey && document.activeElement === first) {
                e.preventDefault();
                last?.focus();
              } else if (!e.shiftKey && document.activeElement === last) {
                e.preventDefault();
                first?.focus();
              }
            }
          }}
        >
          <section
            ref={dialog}
            className="flex max-h-[calc(100vh-40px)] w-[730px] max-w-full flex-col overflow-hidden rounded-[12px] bg-bg text-text [box-shadow:0_12px_50px_#30282035] max-[600px]:max-h-[calc(100vh-20px)] phone:max-h-[calc(100dvh-40px)] phone:w-full phone:overflow-y-auto phone:overscroll-contain phone:rounded-[18px_18px_0_0] phone:motion-safe:animate-[phone-sheet-in_0.24s_cubic-bezier(0.2,0.8,0.2,1)] phone:[&>.sheet-grabber]:m-0 phone-landscape:max-h-[calc(100dvh-12px)] phone-landscape:w-[min(100%,600px)]"
            role="dialog"
            aria-modal="true"
            aria-labelledby="mi-heading"
          >
            <SheetGrabber sheetRef={dialog} onDismiss={close} />
            <header className="flex items-start gap-[16px] border-b border-b-divider p-[24px] max-[600px]:p-[18px] phone:px-[18px] phone:pt-0 phone:pb-[14px]">
              <div>
                <span className="text-[9px] tracking-[0.12em] text-neutral-600">
                  {templateName}
                </span>
                <h2
                  id="mi-heading"
                  className="mx-0 my-[8px] [font:24px_var(--font-heading,var(--font-body))] phone:text-[20px]"
                >
                  Advanced Marigold Settings
                </h2>
                <p className="m-0 text-[12px] text-neutral-700">
                  Custom settings for Marigold map preparation.
                </p>
              </div>
              <button
                className="ml-auto bg-transparent px-[3px] py-0 text-[23px] text-neutral-700 [border:0] phone:min-h-[44px] phone:min-w-[44px]"
                aria-label="Close Advanced Marigold Settings"
                onClick={close}
              >
                ×
              </button>
            </header>
            <div className="grid grid-cols-[1fr_1.1fr] gap-[24px] overflow-auto px-[24px] pt-[8px] pb-[24px] max-[600px]:grid-cols-[1fr] max-[600px]:gap-0 phone:grid-cols-[1fr] phone:gap-0 phone:overflow-visible phone:px-[18px] phone:pb-[18px]">
              <div>
                <p className="mx-0 mt-[12px] mb-[18px] text-[11px] leading-[1.55] text-neutral-700">
                  Changes take effect the next time you prepare this template.
                  {!capabilityKnown &&
                    " Checking runtime capability; supported defaults are the current limits."}
                </p>
                <div className="flex flex-col gap-[24px]">
                  {(Object.keys(fields) as Key[]).map((key) => (
                    <div key={key}>
                      <div className="mb-[7px] flex items-center gap-[6px]">
                        <label
                          htmlFor={"mi-" + key}
                          className="m-0 flex items-center gap-[5px] text-[12px] font-semibold text-text"
                        >
                          {fields[key].name}
                        </label>
                        <button
                          className="inline-flex bg-transparent p-0 text-neutral-700 [border:0] phone:min-h-[44px] phone:min-w-[44px] [&_svg]:size-[16px]"
                          aria-label={"About " + fields[key].name}
                          onClick={() => setHighlight(key)}
                        >
                          <InfoIcon />
                        </button>
                      </div>
                      <input
                        id={"mi-" + key}
                        className="w-full rounded-[5px] border border-divider bg-bg px-[10px] py-[8px] text-text [font:14px_var(--font-body)] phone:min-h-[44px]"
                        aria-describedby={"mi-help-" + key}
                        type="number"
                        min={1}
                        max={limits[key]}
                        step={1}
                        value={draft[key]}
                        onChange={(e) => setDraft({ ...draft, [key]: Number(e.target.value) })}
                      />
                      <span className="mt-[4px] block text-[10px] text-neutral-600">
                        Default: {defaults[key]}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
              <aside className="flex flex-col gap-[14px] pt-[16px]">
                {(Object.keys(fields) as Key[]).map((key) => (
                  <div
                    id={"mi-help-" + key}
                    className={`rounded-[6px] border bg-accent-100 p-[12px] text-[11px] leading-[1.6] ${highlight === key ? "border-accent" : "border-divider"}`}
                    key={key}
                  >
                    <div className="flex items-center gap-[7px] text-accent-800 [&_svg]:size-[16px]">
                      <InfoIcon />
                      <strong className="text-[11px] font-semibold">{fields[key].name}</strong>
                    </div>
                    <p className="mx-0 my-[8px]">{fields[key].body}</p>
                    <a
                      href={fields[key].link}
                      className="text-accent-800 underline-offset-[3px]"
                      target="_blank"
                      rel="noreferrer"
                    >
                      Marigold documentation ↗
                    </a>
                  </div>
                ))}
              </aside>
            </div>
            <footer className="flex items-center justify-between gap-[16px] border-t border-t-divider px-[24px] py-[18px] max-[600px]:px-[18px] max-[600px]:py-[14px] phone:sticky phone:bottom-0 phone:bg-bg phone:px-[18px] phone:pt-[12px] phone:pb-[calc(12px+env(safe-area-inset-bottom,0px))]">
              <button
                className="inline-flex cursor-pointer items-center gap-[6px] bg-transparent p-0 text-accent-800 [border:0] [font:11px_var(--font-body)] phone:min-h-[44px] [&_svg]:size-[16px]"
                onClick={() => setDraft({ ...defaults })}
              >
                <ArrowCounterClockwiseIcon />
                Reset to defaults
              </button>
              <button
                className="btn btn-primary phone:min-h-[44px]!"
                disabled={
                  !Object.values(draft).every((n) => Number.isInteger(n) && n >= 1) ||
                  draft.num_inference_steps > limits.num_inference_steps ||
                  draft.ensemble_size > limits.ensemble_size
                }
                onClick={() => {
                  onSave({ ...draft });

                  close();
                }}
              >
                Save settings
              </button>
            </footer>
          </section>
        </div>
      )}
    </div>
  );
}
