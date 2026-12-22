const PREFIX =
  /^(christmas-2026|new-year-2027|valentines-day-2027|black-history-month-2027|aboriginal-art|artistic|line-art|vintage-nature|coding-x-music|custom)-/;
const NAMES: Record<string, string> = {
  "christmas-2026": "Christmas 2026",
  "new-year-2027": "New Year 2027",
  "valentines-day-2027": "Valentine's Day 2027",
  "black-history-month-2027": "Black History Month 2027",
  "aboriginal-art": "Aboriginal Art",
  artistic: "Artistic",
  "line-art": "Line art",
  "vintage-nature": "Vintage nature",
  "coding-x-music": "Coding x music",
  custom: "Made to order",
};
/** A slug as a person reads it, without its collection. */
export function pretty(name: string): string {
  const words = name.replace(PREFIX, "").replace(/-/g, " ");
  return words.charAt(0).toUpperCase() + words.slice(1);
}
export function collection(name: string): string {
  const found = PREFIX.exec(name)?.[1];
  return found ? (NAMES[found] ?? found) : "Everything else";
}
