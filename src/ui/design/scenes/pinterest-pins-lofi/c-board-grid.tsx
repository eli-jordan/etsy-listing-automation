import { Box, Btn, wf, WF_CSS } from "./_wf";

export const meta = {
  title: "C · Board preview (wireframe)",
  viewport: "mobile",
  description: "Wireframe: the week as a two-column masonry preview, every pin ticked by default; tap one for a bottom sheet.",
};

const H = [180, 230, 200, 160, 240, 190, 210];

export default function Frame() {
  return (
    <div style={wf.page}>
      <style>{WF_CSS}</style>
      <p style={wf.h1}>Next week on Pinterest</p>
      <div style={{ display: "flex", gap: 6, margin: "6px 0 10px" }}>
        <Btn>All boards</Btn>
        <Btn>New Years Eve Shirts</Btn>
        <Btn>Funny DevOps</Btn>
      </div>
      <div style={{ columns: 2, columnGap: 8 }}>
        {H.map((h, i) => (
          <div key={i} style={{ breakInside: "avoid", marginBottom: 8 }} data-goto="pinterest-c-grid/sheet">
            <Box label={`day ${i + 1} · ✓ ticked`} w="100%" h={h} />
          </div>
        ))}
      </div>
      <div style={wf.bar}>
        <span>7 of 7 ticked</span>
        <Btn goto="pinterest-c-grid/after">Approve 7 pins</Btn>
      </div>
    </div>
  );
}
