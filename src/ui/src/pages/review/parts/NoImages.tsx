import type { ReviewListing } from "../../../api/batches";

/** What stands for the images of a listing without any: one whose file can't be read says why. */
export function NoImages({
  blocked,
  className,
}: Pick<ReviewListing, "blocked"> & { className: string }) {
  return (
    <div
      className={`flex flex-col items-center justify-center gap-[8px] bg-surface p-[24px] text-center text-ink-muted ${className}`}
    >
      <b className="text-text">No images yet</b>
      {blocked.map(({ part, where, message }) => (
        <span key={`${part} ${where} ${message}`} className="text-md">
          {message}
        </span>
      ))}
    </div>
  );
}
