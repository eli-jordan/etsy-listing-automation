/** The main button's look when it goes on without deciding anything. */
export const NEXT =
  "btn-secondary [border:1.5px_solid_var(--color-accent)] [background:var(--color-neutral-100)] text-accent-700 hover:[background:color-mix(in_srgb,var(--color-accent)_9%,var(--color-neutral-100))]!";

/** Its look while something else comes first. */
export const WAITS = "border-0 [background:var(--color-neutral-200)] text-ink-soft";

/** The look of what it does. */
export const LOOK = {
  approve: "btn-primary",
  next: NEXT,
  write: `${WAITS} hover:[background:var(--color-neutral-300)]!`,
};

/** The focus ring's own ground, for a button on a photo, which can have any colour. */
export const RING_ON_PHOTO = "focus-visible:[box-shadow:0_0_0_6px_var(--color-neutral-100)]";

/** The same for a button that is the whole photo, whose ring lies inside it. */
export const RING_IN_PHOTO =
  "[outline-offset:-4px] focus-visible:[box-shadow:inset_0_0_0_6px_var(--color-neutral-100)]";
