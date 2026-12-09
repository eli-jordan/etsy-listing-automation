import { WarningIcon } from "@phosphor-icons/react/dist/csr/Warning";
import { useEffect, useRef } from "react";
import { useBackupStatus } from "../../shell/backupStatus";
import type { BackupPage } from "./backup/BackupSection";
import { address, BACKUP_PAGES, type Section, SECTION_LABELS, SECTIONS } from "./adminSections";

type Pick = (section: Section, page?: BackupPage) => void;

function prefersReducedMotion(): boolean {
  return (
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

/** A new section starts at its top, under the chips. */
function toTop() {
  window.scrollTo({ top: 0 });
}

function Chip({
  id,
  current,
  backupOn,
  warn,
  onPick,
}: {
  id: Section;
  current: boolean;
  backupOn: boolean;
  warn: boolean;
  onPick: Pick;
}) {
  const backup = id === "backup";
  return (
    <a
      href={address(id)}
      className={`flex-none inline-flex items-center gap-[6px] min-h-[40px] py-0 px-[14px] border rounded-pill text-md font-semibold no-underline whitespace-nowrap [-webkit-tap-highlight-color:transparent] ${current ? "border-accent-300 bg-accent-200 text-accent-800" : "border-divider bg-surface text-ink-muted"}`}
      aria-current={current ? "page" : undefined}
      onClick={(event) => {
        event.preventDefault();
        onPick(id);
        toTop();
      }}
    >
      {SECTION_LABELS[id]}
      {backup && !backupOn && <span className="text-ink-faint text-sm font-medium">off</span>}
      {warn && (
        <span
          className="inline-flex text-[var(--color-warning-600,var(--color-accent-700))]"
          role="img"
          aria-label="Needs attention"
        >
          <WarningIcon size={14} weight="fill" />
        </span>
      )}
    </a>
  );
}

/** `signInWarns`: the Etsy sign-in ends within two weeks, so Connected shops carries the dot. */
export function PhoneSections({
  section,
  backupPage,
  signInWarns = false,
  onPick,
}: {
  section: Section;
  backupPage: BackupPage;
  signInWarns?: boolean;
  onPick: Pick;
}) {
  const { view } = useBackupStatus();
  const on = view.state === "on";
  const row = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const strip = row.current;
    const chip = strip?.querySelector<HTMLElement>("[aria-current='page']");
    if (!strip || !chip || typeof strip.scrollTo !== "function") return;
    strip.scrollTo({
      left: chip.offsetLeft - (strip.clientWidth - chip.offsetWidth) / 2,
      behavior: prefersReducedMotion() ? "auto" : "smooth",
    });
  }, [section]);

  return (
    <nav
      className="sticky top-0 z-15 grid gap-2 -mt-2 -mx-3 mb-0 py-2 px-0 border-b border-b-divider bg-[color-mix(in_srgb,var(--color-bg)_94%,transparent)] [-webkit-backdrop-filter:saturate(1.4)_blur(14px)] [backdrop-filter:saturate(1.4)_blur(14px)]"
      aria-label="Admin sections"
    >
      <div
        ref={row}
        className="relative flex gap-2 py-0 px-3 overflow-x-auto overscroll-x-contain scroll-px-3 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        {SECTIONS.map((id) => (
          <Chip
            key={id}
            id={id}
            current={id === section}
            backupOn={on}
            warn={(id === "backup" && view.banner !== null) || (id === "connected" && signInWarns)}
            onPick={onPick}
          />
        ))}
      </div>
      {section === "backup" && on && (
        <div className="grid grid-cols-[1fr_1fr] mx-3 my-0 p-[3px] rounded-md bg-ink-7">
          {BACKUP_PAGES.map(([page, label]) => (
            <a
              key={page}
              href={address("backup", page)}
              className={`relative flex items-center justify-center min-h-[36px] rounded-[calc(var(--radius-md)-2px)] text-md font-semibold no-underline after:absolute after:inset-[-4px_0] after:content-[''] ${backupPage === page ? "bg-surface text-text [box-shadow:0_1px_2px_rgb(40_30_20/0.12)]" : "text-ink-muted"}`}
              aria-current={backupPage === page ? "page" : undefined}
              onClick={(event) => {
                event.preventDefault();
                onPick("backup", page);
              }}
            >
              {label}
            </a>
          ))}
        </div>
      )}
    </nav>
  );
}
