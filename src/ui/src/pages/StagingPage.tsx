import { CheckCircleIcon } from "@phosphor-icons/react/dist/csr/CheckCircle";
import { CopySimpleIcon } from "@phosphor-icons/react/dist/csr/CopySimple";
import { InfoIcon } from "@phosphor-icons/react/dist/csr/Info";
import { ProhibitIcon } from "@phosphor-icons/react/dist/csr/Prohibit";
import { WarningIcon } from "@phosphor-icons/react/dist/csr/Warning";
import { WarningCircleIcon } from "@phosphor-icons/react/dist/csr/WarningCircle";
import { XIcon } from "@phosphor-icons/react/dist/csr/X";
import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import {
  batchQuery,
  patchStaging,
  stagingPath,
  stagingThumbnailUrl,
  type BatchDetail,
  type StagingDetail,
  type StagingRow,
} from "../api/batches";
import { client, dataOf } from "../api/client";
import { clock, dayMonth } from "../dates";
import { useData } from "../shell/query";
import { useIsPhone } from "../phone/usePhone";
import { CARD_HEAD, CARDS, card, NAME } from "./phoneLists/styles";
import {
  CELL,
  CELL_TEXT,
  COUNT,
  COUNTS,
  Count,
  END,
  ICON,
  LINK,
  MUTED_ROW,
  OK_TEXT,
  ROW,
  STATUS_TEXT,
  Status,
  QUIET,
} from "./batches/ui";

function time(iso: string): string {
  return clock(new Date(iso));
}

function day(iso: string): string {
  return dayMonth(new Date(iso));
}

function Check({ row, onUse }: { row: StagingRow; onUse: (name: string) => void }) {
  if (row.state === "invalid") {
    return (
      <Status tone="error" icon={ProhibitIcon}>
        <span>
          <strong>Not created.</strong> <span className={STATUS_TEXT}>{row.message}</span>
        </span>
      </Status>
    );
  }
  if (row.state === "name") {
    return (
      <Status tone="warn" icon={WarningIcon}>
        <span className={STATUS_TEXT}>
          {row.message}
          {row.suggestion && (
            <>
              {" "}
              <button
                type="button"
                className={LINK}
                onClick={() => onUse(row.suggestion as string)}
              >
                Use {row.suggestion}
              </button>
            </>
          )}
        </span>
      </Status>
    );
  }
  if (!row.note) {
    return (
      <Status tone="ok" icon={CheckCircleIcon}>
        Ready
      </Status>
    );
  }
  return (
    <Status tone="info" icon={row.sources.length > 1 ? CopySimpleIcon : InfoIcon}>
      <span>
        <span className={`${OK_TEXT} font-semibold`}>Ready.</span> {row.note}
      </span>
    </Status>
  );
}

/** Compact on the desktop. On a phone's card, 16px so iOS doesn't zoom in on focus. The
 * !important beats `.input`. */
const NAME_INPUT =
  "w-full max-w-[260px] min-h-[30px]! py-[3px]! px-[10px]! text-md! phone:[.m-card_&]:max-w-none phone:[.m-card_&]:min-h-[44px]! phone:[.m-card_&]:py-[8px]! phone:[.m-card_&]:px-[12px]! phone:[.m-card_&]:text-[16px]!";

function NameInput({ row, onCommit }: { row: StagingRow; onCommit: (name: string) => void }) {
  const [value, setValue] = useState(row.name);
  const commit = () => {
    if (value !== row.name) onCommit(value);
  };
  return (
    <input
      className={`input ${NAME_INPUT}${row.state === "name" ? " border-danger!" : ""}`}
      type="text"
      value={value}
      placeholder="Type a name"
      aria-invalid={row.state === "name" ? true : undefined}
      aria-label={`Listing name for ${row.sources[0]}`}
      onChange={(event) => setValue(event.target.value)}
      onBlur={commit}
      onKeyDown={(event) => {
        if (event.key === "Enter") event.currentTarget.blur();
      }}
    />
  );
}

function RowName({ row, onRename }: { row: StagingRow; onRename: (name: string) => void }) {
  return row.state === "invalid" ? (
    <span className="text-ink-soft text-sm">{row.name}</span>
  ) : (
    <NameInput key={row.name} row={row} onCommit={onRename} />
  );
}

function PhoneStagingCard({
  session,
  row,
  onEdit,
}: {
  session: string;
  row: StagingRow;
  onEdit: (body: Parameters<typeof patchStaging>[1]) => void;
}) {
  return (
    <li className={card(row.state === "invalid")}>
      <span className={CARD_HEAD}>
        <img className="listing-thumb" src={stagingThumbnailUrl(session, row.id)} alt="" />
        <span
          className={`${NAME} flex-1 [font-family:ui-monospace,monospace] text-md font-medium [overflow-wrap:anywhere]`}
        >
          {row.sources[0]}
        </span>
        <button
          type="button"
          className="flex-none grid place-items-center size-[40px] m-[-6px_-6px_-6px_0] [border:0] rounded-pill [background:transparent] text-ink-soft cursor-pointer"
          aria-label={`Remove ${row.sources[0]}`}
          onClick={() => onEdit({ remove: [row.id] })}
        >
          <XIcon className={ICON} />
        </button>
      </span>
      <RowName row={row} onRename={(name) => onEdit({ names: { [row.id]: name } })} />
      <Check row={row} onUse={(name) => onEdit({ names: { [row.id]: name } })} />
    </li>
  );
}

function plural(count: number, one: string, many: string): string {
  return `${count} ${count === 1 ? one : many}`;
}

function newRows(batch: BatchDetail, count: number): string {
  const first = batch.rows.length + 1;
  return count === 1
    ? `This becomes row ${first} of `
    : `These become rows ${first}–${first + count - 1} of `;
}

/** Where an add's rows land and which frozen template they use. */
function AddNote({ batch, count }: { batch: BatchDetail; count: number }) {
  return (
    <p className="text-sm text-ink-soft" style={{ margin: "0 0 var(--space-3)" }}>
      {count > 0 && (
        <>
          {newRows(batch, count)}
          <strong>{batch.label}</strong>.{" "}
        </>
      )}
      They use the batch's copy of <strong>{batch.listing_template}</strong>, frozen{" "}
      {day(batch.created_at)}; edits made to the template since then don't apply. Their briefs join
      the batch's AI queue after the rows already there.
    </p>
  );
}

function NewBatchNote({ session }: { session: StagingDetail }) {
  return (
    <p className="text-sm text-ink-soft" style={{ margin: "0 0 var(--space-3)" }}>
      Using <strong>{session.listing_template}</strong> as saved at{" "}
      {time(session.template_saved_at)}. Each name becomes both{" "}
      <span className="font-mono text-sm">listings/&lt;name&gt;/</span> and{" "}
      <span className="font-mono text-sm">designs/&lt;name&gt;.png</span>.
    </p>
  );
}

function Crumbs({ session, count }: { session: StagingDetail | null; count: number }) {
  const isPhone = useIsPhone();
  const batch = session?.batch;
  return (
    <>
      {!isPhone && (
        <>
          <Link className="page-head__crumb" to="/batches">
            Batches
          </Link>
          <span className="page-head__sep">/</span>
        </>
      )}
      {batch ? (
        <Link className="page-head__crumb" to={`/batches/${encodeURIComponent(batch)}`}>
          {session.batch_label ?? session.label}
        </Link>
      ) : (
        <Link
          className="page-head__crumb"
          to={`/batches/new?template=${encodeURIComponent(session?.listing_template ?? "")}`}
        >
          New batch
        </Link>
      )}
      <span className="page-head__sep">/</span>
      <h1 className="page-head__title">
        {batch ? "Add designs" : `Review ${plural(count, "design", "designs")}`}
      </h1>
    </>
  );
}

/** The batch an add appends to, for the row numbers and frozen date its note gives. */
function useTargetBatch(id: string | null | undefined): BatchDetail | null {
  return useData({ ...batchQuery(id ?? ""), enabled: Boolean(id) }).data ?? null;
}

function countState(rows: StagingRow[], state: StagingRow["state"]): number {
  return rows.filter((row) => row.state === state).length;
}

function fixNamesText(count: number): string {
  return `Fix ${plural(count, "name", "names")}`;
}

/** Create, or for an add Add to batch; held while anything would refuse the confirm. */
function ConfirmButton({
  session,
  creating,
  onConfirm,
}: {
  session: StagingDetail | null;
  creating: boolean;
  onConfirm: () => void;
}) {
  const rows = session?.rows ?? [];
  const ready = countState(rows, "ready");
  const nameProblems = countState(rows, "name");
  const alreadyIn = rows.filter((row) => row.in_batch).length;
  const listings = plural(ready + nameProblems, "listing", "listings");
  const held =
    !session ||
    nameProblems > 0 ||
    ready === 0 ||
    alreadyIn > 0 ||
    creating ||
    !!session.ai_blocked;
  const reason = alreadyIn > 0 ? "Remove the designs already in this batch first" : undefined;
  return (
    <button
      type="button"
      className="btn btn-primary"
      disabled={held}
      title={nameProblems > 0 ? `${fixNamesText(nameProblems)} first` : reason}
      onClick={onConfirm}
    >
      {session?.batch ? `Add ${listings} to batch` : `Create ${listings}`}
    </button>
  );
}

export function StagingPage() {
  const { id = "" } = useParams();
  const navigate = useNavigate();
  const [session, setSession] = useState<StagingDetail | null>(null);
  const [label, setLabel] = useState("");
  const [error, setError] = useState("");
  const [creating, setCreating] = useState(false);
  const isPhone = useIsPhone();

  useEffect(() => {
    let current = true;
    dataOf(client.GET("/api/staging/{session_id}", stagingPath(id)))
      .then((loaded) => {
        if (!current) return;
        setSession(loaded);
        setLabel(loaded.label);
      })
      .catch((exc: Error) => current && setError(exc.message));
    return () => {
      current = false;
    };
  }, [id]);

  function edit(body: Parameters<typeof patchStaging>[1]) {
    patchStaging(id, body)
      .then((next) => {
        setError("");
        setSession(next);
        setLabel(next.label);
      })
      .catch((exc: Error) => setError(exc.message));
  }

  function create() {
    setCreating(true);
    dataOf(client.POST("/api/staging/{session_id}/confirm", stagingPath(id)))
      .then((batch) => navigate(`/batches/${batch.id}`))
      .catch((exc: Error) => {
        setCreating(false);
        setError(exc.message);
      });
  }

  function cancel() {
    const template = session?.listing_template ?? "";
    const back = adding ? "/batches" : `/batches/new?template=${encodeURIComponent(template)}`;
    client
      .DELETE("/api/staging/{session_id}", stagingPath(id))
      .then(() => navigate(back))
      .catch((exc: Error) => setError(exc.message));
  }

  const adding = Boolean(session?.batch);
  const target = useTargetBatch(session?.batch);
  const rows = session?.rows ?? [];
  const ready = countState(rows, "ready");
  const nameProblems = countState(rows, "name");
  const invalid = countState(rows, "invalid");
  const merged = rows.reduce((sum, row) => sum + row.sources.length - 1, 0);
  const ignored = session?.ignored ?? [];
  const fixNames = fixNamesText(nameProblems);
  const aiBlocked = session?.ai_blocked ?? null;

  return (
    <>
      <div className="page-head">
        <Crumbs session={session} count={rows.length} />
        <div className="page-head__actions">
          <button type="button" className="btn btn-secondary" onClick={cancel} disabled={!session}>
            Cancel staging
          </button>
          <ConfirmButton session={session} creating={creating} onConfirm={create} />
        </div>
      </div>

      {error && (
        <p className="app__status" role="alert">
          {error}
        </p>
      )}

      {session && (
        <>
          <div className={COUNTS}>
            <Count dot="ok">
              <strong>{ready}</strong> ready
            </Count>
            {nameProblems > 0 && (
              <Count dot="warn">
                <strong>{nameProblems}</strong> {nameProblems === 1 ? "name" : "names"} to fix
              </Count>
            )}
            <Count dot="error">
              <strong>{invalid}</strong> won't be created
            </Count>
            {merged > 0 && (
              <Count dot="idle">
                <strong>{merged}</strong> {merged === 1 ? "duplicate" : "duplicates"} merged
              </Count>
            )}
            {ignored.length > 0 && (
              <details className={COUNT}>
                <summary className="text-ink-soft cursor-pointer [list-style:none] [&::-webkit-details-marker]:hidden hover:text-accent-700">
                  <strong>{ignored.length}</strong> other {ignored.length === 1 ? "file" : "files"}{" "}
                  ignored ▾
                </summary>
                <span className="font-mono text-sm text-ink-soft">{ignored.join(" · ")}</span>
              </details>
            )}
            {aiBlocked && (
              <>
                <span className="flex-1" />
                {/* In the strip's right side, so it keeps to the strip's height. */}
                <div
                  className="dv-callout dv-callout--blocked gap-[8px] items-center -my-1 py-[5px] px-[10px] text-md"
                  role="alert"
                >
                  <WarningCircleIcon className="dv-callout__icon w-[16px] h-[16px] mt-0" />
                  <div>
                    <strong>AI drafting can't run yet.</strong> {aiBlocked.message}{" "}
                    {aiBlocked.remedy}
                  </div>
                </div>
              </>
            )}
          </div>

          {adding ? (
            target && <AddNote batch={target} count={ready + nameProblems} />
          ) : (
            <NewBatchNote session={session} />
          )}

          <div className={`${ROW} mb-3`}>
            {adding ? (
              <>
                <strong>{plural(rows.length, "design", "designs")} staged</strong>
                <span className="text-sm text-ink-soft">
                  of 25 per upload · kept for 7 days if you leave
                </span>
              </>
            ) : (
              <label className="toolbar__filter phone:w-full phone:flex-col phone:[align-items:stretch] phone:gap-[4px]">
                <span className="toolbar__filter-label">Batch label</span>
                <input
                  className="input phone:w-full!"
                  type="text"
                  value={label}
                  style={{ width: 300 }}
                  onChange={(event) => setLabel(event.target.value)}
                  onBlur={() => label !== session.label && edit({ label })}
                  onKeyDown={(event) => event.key === "Enter" && event.currentTarget.blur()}
                />
              </label>
            )}
            <span className="flex-1" />
            {nameProblems > 0 ? (
              <Status tone="warn" icon={WarningIcon}>
                <span className={STATUS_TEXT}>{fixNames} to create the listings.</span>
              </Status>
            ) : (
              <span className="text-sm text-ink-soft">
                Briefs are drafted automatically. Review each brief, then start AI Mode for research
                and SEO. Nothing goes to Printify or Etsy.
              </span>
            )}
          </div>

          {isPhone ? (
            <ul className={CARDS} aria-label="Staged designs">
              {rows.map((row) => (
                <PhoneStagingCard key={row.id} session={id} row={row} onEdit={edit} />
              ))}
            </ul>
          ) : (
            <table className="listings bc-table">
              <thead>
                <tr>
                  <th style={{ width: "28%" }}>Design</th>
                  <th style={{ width: "26%" }}>Listing name</th>
                  <th>Check</th>
                  <th className={END}> </th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.id} className={row.state === "invalid" ? MUTED_ROW : undefined}>
                    <td>
                      <span className={CELL}>
                        <img
                          className="listing-thumb"
                          src={stagingThumbnailUrl(id, row.id)}
                          alt=""
                        />
                        <span className={CELL_TEXT}>
                          <span className="text-xs text-text whitespace-nowrap overflow-hidden text-ellipsis">
                            {row.sources[0]}
                          </span>
                        </span>
                      </span>
                    </td>
                    <td>
                      <RowName row={row} onRename={(name) => edit({ names: { [row.id]: name } })} />
                    </td>
                    <td>
                      <Check row={row} onUse={(name) => edit({ names: { [row.id]: name } })} />
                    </td>
                    <td className={END}>
                      <button
                        type="button"
                        className={QUIET}
                        aria-label={`Remove ${row.sources[0]}`}
                        title="Remove from batch"
                        onClick={() => edit({ remove: [row.id] })}
                      >
                        <XIcon className="flex-none w-[13px] h-[13px]" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          {!adding && (
            <p className="text-sm text-ink-soft" style={{ marginTop: "var(--space-3)" }}>
              This staging is saved on the server until {day(session.expires_at)}, so reloading the
              page won't lose it. Later edits to {session.listing_template} don't change it.
            </p>
          )}
        </>
      )}
    </>
  );
}
