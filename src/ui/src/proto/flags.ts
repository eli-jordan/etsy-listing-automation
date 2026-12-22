/** UX review prototypes, off unless this browser's localStorage `proto` names them. */
const read = () => {
  try {
    return new Set((localStorage.getItem("proto") ?? "").split(",").filter(Boolean));
  } catch {
    return new Set<string>();
  }
};
const flags = read();
export const proto = (id: string) => flags.has(id);
if (flags.has("theme")) document.documentElement.dataset.proto = "theme";
if (flags.has("keep")) document.documentElement.dataset.keep = "";
const font = [...flags].find((flag) => flag.startsWith("font-"));
if (font) document.documentElement.dataset.font = font.slice(5);
if (flags.has("dark")) document.documentElement.dataset.proto = "dark";
