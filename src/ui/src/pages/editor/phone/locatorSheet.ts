/** A phone sheet holding the locator's template list, the Add media sheet's and the swatch
 * picker's: its rows taller for a finger, its own frame and title gone. Raw, so the classes read
 * the same to Tailwind's scanner as they did written in the JSX. */
export const LOCATOR_SHEET = String.raw`[&_.locator]:p-0 [&_.locator]:[border:none] [&_.locator]:[background:transparent] [&_.locator\_\_title]:hidden [&_.locator\_\_list]:min-h-0 [&_.locator\_\_list]:overflow-visible [&_.loc-tmpl\_\_head]:min-h-[52px] [&_.loc-tmpl_.btn-like]:min-h-[40px] [&_.locator\_\_modes_.seg-opt]:min-h-[44px]`;
