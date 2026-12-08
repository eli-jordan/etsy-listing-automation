import Custom from "../detail/a-custom-desktop";

export const meta = {
  title: "Hover · order page",
  viewport: "laptop",
  description: "The order page's chain with the Proof stage's hover card open: which candidate was sent, and when.",
};

export default function Frame() {
  return <Custom tipAt={1} />;
}
