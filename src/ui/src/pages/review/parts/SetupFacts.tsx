import type { BatchReview, ReviewSetupLine } from "../../../api/batches";
import { PART } from "../reviewRules";

const FILE = "m-0 font-mono text-xs text-ink-muted [overflow-wrap:anywhere]";

const priced = ({ name, about }: { name: string; about: string | null }) =>
  about === null ? name : `${name}, ${about}`;

/** What one part of a listing's setup is, so the seller knows that it is the right one: its name,
 * its file, what is in it, and what the batch has when that is something else. */
export function SetupFacts({
  line,
  batchs,
}: {
  line: ReviewSetupLine;
  /** What the batch has for that part. */
  batchs: BatchReview["setup"][ReviewSetupLine["part"]];
}) {
  const { name, file, facts, part, state } = line;
  return (
    <div className="grid gap-[10px] text-sm leading-[1.4] whitespace-normal">
      <div>
        <p className="m-0 text-md font-bold text-text">{name}</p>
        {file === null ? (
          <p className="m-0 text-ink-muted">
            {part === "garment"
              ? "There is no such garment profile."
              : "It has no file of its own."}
          </p>
        ) : (
          <p className={FILE}>{file}</p>
        )}
      </div>
      {facts.length > 0 && (
        <dl className="m-0 grid grid-cols-[auto_minmax(0,1fr)] gap-x-[12px] gap-y-[4px]">
          {facts.map(({ label, value }) => (
            <div key={label} className="contents">
              <dt className="text-ink-muted">{label}</dt>
              <dd className="m-0 whitespace-pre-line text-text">{value}</dd>
            </div>
          ))}
        </dl>
      )}
      {state === "same" ? (
        <p className="m-0 text-accent-2-700">The same as the batch&apos;s.</p>
      ) : (
        <div className="rounded-[8px] bg-[color-mix(in_srgb,var(--color-warning)_22%,var(--color-neutral-100))] px-[10px] py-[7px] text-warning-ink">
          <p className="m-0">
            The batch&apos;s {PART[part]} is <b>{priced(batchs)}</b>
          </p>
          {batchs.file !== null && <p className={`${FILE} text-warning-ink`}>{batchs.file}</p>}
        </div>
      )}
    </div>
  );
}
