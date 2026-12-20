import { EditPage } from "./_edit";

export const meta = {
  title: "A · One pin, with bottom line",
  viewport: "mobile",
  description: "The same pin page with the layout toggle on 'With bottom line': one line of five words or fewer over the photo.",
};

export default function Frame() {
  return <EditPage strip />;
}
