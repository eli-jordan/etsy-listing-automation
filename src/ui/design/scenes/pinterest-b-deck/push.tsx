import { LockScreenPush } from "../../components/_pinterest";

export const meta = {
  title: "B · Push",
  viewport: "mobile",
  description: "Saturday's push on the lock screen; tapping it opens direction B's deck at the first pin.",
};

export default function Frame() {
  return <LockScreenPush goto="pinterest-b-deck/review" />;
}
