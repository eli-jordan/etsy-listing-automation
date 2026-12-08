import Phone from "../phone/b-icon-chain";

export const meta = {
  title: "Hover · list · phone",
  viewport: "mobile",
  description: "B on a phone with a stage's card shown: a tap on a node opens it (no hover on touch).",
};

export default function Frame() {
  return <Phone tip={{ receipt: 4271093384, at: 1 }} />;
}
