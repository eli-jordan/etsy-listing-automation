import { Dashboard } from "./_parts";

export const meta = {
  title: "Dashboard",
  viewport: "mobile",
  description: "Where the Home Screen app opens, once the card has been answered: nothing about notifications here.",
};

export default function Frame() {
  return (
    <div className="pn-frame">
      <Dashboard />
    </div>
  );
}
