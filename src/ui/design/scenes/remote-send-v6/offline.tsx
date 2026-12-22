import { Regular } from "./_phone";

export const meta = {
  title: "Computer offline · v6",
  viewport: "mobile",
  description: "The computer is offline: an amber dotted border, and the line under it offers Copy & open in Etsy or Cancel.",
};

export default function Frame() {
  return <Regular state="offline" view="timeline" />;
}
