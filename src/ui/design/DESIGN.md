# Listings UI

Source of truth: `src/index.css`; `design/theme.css` imports it unchanged for canvas frames.

- Ground: light warm paper `--color-bg`; surfaces are a slightly deeper oat `--color-surface`; cards are near white `--color-neutral-100` with `--shadow-sm`, so they stand off the page.
- Ink: near-black `--color-text`, with a divider derived from it and three solid inks for secondary text (`--ink-muted`, `--ink-soft`, `--ink-faint`).
- Primary accent: burnt clay `--color-accent` marks actions, selection, and unfinished work. Text on a filled button is white; small accent text on a surface uses `--color-accent-700`.
- Contrast: normal text is at least 4.5:1 against what it sits on; `src/themeContrast.test.ts` works it out from the tokens.
- Settled or successful state: restrained sage `--color-accent-2`; danger is warm brick red.
- Type: Zilla Slab bold carries headings, with lining figures of equal width; Figtree is the clear, compact working voice, buttons included.
- Scale: 42 / 32 / 25 / 20px heading steps; 15px body copy with generous 1.55 line height.
- Spacing follows the 4.4px-based `--space-*` rhythm; avoid one-off gaps when a token fits.
- Inputs, buttons, and structural cards use a crisp 4px radius; tags remain fully pill-shaped.
- Borders are quiet, ink-derived dividers; elevation is a soft brown shadow, not glossy.
- Copy is practical and reassuring: state the next action, explain risk plainly, and avoid marketplace hype.
- Both light and dark canvas modes are available; frames use semantic tokens so the chosen mode can carry them.
