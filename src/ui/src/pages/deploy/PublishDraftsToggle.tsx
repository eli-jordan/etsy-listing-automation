export function PublishDraftsToggle({
  checked,
  disabled,
  onChange,
  goingLive,
  single = false,
}: {
  checked: boolean;
  disabled: boolean;
  onChange: (publish: boolean) => void;
  goingLive: readonly string[];
  single?: boolean;
}) {
  return (
    <label className="m-0 flex cursor-pointer items-start gap-2 text-md">
      <input
        type="checkbox"
        className="mt-[3px] [accent-color:var(--color-accent)]"
        checked={checked}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
      />
      <span className="[input:disabled+&]:opacity-60">
        <strong>{single ? "Publish on Etsy" : "Publish new listings on Etsy"}</strong>
        <span className="block text-ink-soft">{hint(checked, goingLive.length, single)}</span>
        {checked && !single && (
          <ul
            className="mx-0 mt-1 mb-0 flex flex-wrap gap-[4px] p-0 [list-style:none]"
            aria-label="Listings that go live"
          >
            {goingLive.map((listing) => (
              <li
                key={listing}
                className="rounded-pill border border-divider px-[8px] py-[1px] text-sm [overflow-wrap:anywhere]"
              >
                {listing}
              </li>
            ))}
          </ul>
        )}
      </span>
    </label>
  );
}

function hint(checked: boolean, count: number, single: boolean): string {
  if (single) {
    return checked
      ? "It goes live once every step has run. Etsy charges its listing fee."
      : "Off: it stays an Etsy draft for you to publish yourself.";
  }
  if (!checked) {
    return `Off: new listings stay Etsy drafts for you to publish yourself. On, ${count} would go live.`;
  }
  return count === 1
    ? "This listing goes live once every step has run. Etsy charges its listing fee."
    : `These ${count} listings go live once every step has run. Etsy charges its listing fee for each.`;
}
