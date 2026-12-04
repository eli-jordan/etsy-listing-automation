import shot from "../../assets/proof-mockup/current-customisation-tab.png";

export const meta = {
  title: "Today · Customisation tab",
  viewport: "monitor",
  description: "Screenshot of the live Customisation tab (listing foo, 2026-12-04): the full template locator makes the page 3,500px tall.",
};

export default function Frame() {
  return <img src={shot} alt="The Customisation tab today" style={{ display: "block", width: 1440 }} />;
}
