import { Box, Btn, wf, WF_CSS } from "./_wf";

export const meta = {
  title: "B · Swipe deck (wireframe)",
  viewport: "mobile",
  description: "Wireframe: one pin at a time, nearly full screen; swipe right approves, left skips, tap opens edit.",
};

export default function Frame() {
  return (
    <div style={wf.page}>
      <style>{WF_CSS}</style>
      <p style={wf.muted}>Pin 1 of 7 · Mon Dec 28, 8 pm ET</p>
      <div style={{ display: "flex", gap: 3, margin: "6px 0 12px" }}>
        {Array.from({ length: 7 }, (_, i) => (
          <div key={i} style={{ flex: 1, height: 4, background: i === 0 ? "#333" : "#ccc" }} />
        ))}
      </div>
      <div data-goto="pinterest-b-deck/edit" style={{ cursor: "pointer" }}>
        <Box label="pin image 2:3 (tap to edit)" w="100%" h={440} />
      </div>
      <p style={{ fontWeight: 600, margin: "10px 0 2px" }}>Pin title (picked variant)</p>
      <p style={wf.muted}>Listing · Seasonal: NYE in 3 days · Board</p>
      <div style={{ display: "flex", justifyContent: "space-around", marginTop: 16 }}>
        <Btn>← Skip</Btn>
        <Btn goto="pinterest-b-deck/edit">Edit</Btn>
        <Btn goto="pinterest-b-deck/after">Approve →</Btn>
      </div>
    </div>
  );
}
