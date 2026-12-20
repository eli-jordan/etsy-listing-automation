import { LockScreenPush } from "../../components/_pinterest";

export const meta = {
  title: "A · Push",
  viewport: "mobile",
  description: "Saturday's push on the lock screen; tapping it opens direction A's week list.",
};

export default function Frame() {
  return <LockScreenPush goto="pinterest-a-week/review" />;
}
