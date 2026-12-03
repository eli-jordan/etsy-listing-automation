import { EditorFrame } from "./_Editor";
import { KindChooser } from "./_parts";

export const meta = {
  title: "V3 Up front · new listing",
  viewport: "laptop",
  description: "Variation 3, a new listing from any + New listing button: it asks what the listing prints before showing a picker or tabs.",
};

export default function Frame() {
  return <EditorFrame name="" custom={false} tabs={false} top={<KindChooser />} />;
}
