import { LockScreenPush } from "../../components/_pinterest";

export const meta = {
  title: "C · Push",
  viewport: "mobile",
  description: "Saturday's push on the lock screen; tapping it opens direction C's board preview.",
};

export default function Frame() {
  return <LockScreenPush goto="pinterest-c-grid/review" />;
}
