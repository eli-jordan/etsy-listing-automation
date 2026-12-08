import { Dashboard, TurnOnCard } from "./_parts";

export const meta = {
  title: "Dashboard with the one-time card",
  viewport: "mobile",
  description:
    "Shown once, only in the Home Screen app, while notifications are off on this iPhone. Not now hides it for good; Admin still has the switch.",
};

export default function Frame() {
  return (
    <div className="pn-frame">
      <Dashboard card={<TurnOnCard />} />
    </div>
  );
}
