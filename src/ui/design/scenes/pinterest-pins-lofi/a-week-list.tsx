import { Box, Btn, wf, WF_CSS } from "./_wf";

export const meta = {
  title: "A · Week list (wireframe)",
  viewport: "mobile",
  description: "Wireframe: seven day rows, each with thumbnail, title, reason and inline Approve/Skip; sticky Approve-all bar.",
};

const DAYS = ["Mon 28", "Tue 29", "Wed 30", "Thu 31", "Fri 1", "Sat 2", "Sun 3"];

export default function Frame() {
  return (
    <div style={wf.page}>
      <style>{WF_CSS}</style>
      <p style={wf.h1}>Pins for Dec 28 – Jan 3</p>
      <p style={wf.muted}>7 pins · 4 app-made · 2 AI scenes · 1 video · all post 8 pm ET</p>
      <div style={{ height: 10 }} />
      {DAYS.map((d) => (
        <div key={d} style={wf.row} data-goto="pinterest-a-week/edit">
          <div style={{ width: 36, fontSize: 12, fontWeight: 700 }}>{d}</div>
          <Box label="pin 2:3" w={52} h={78} />
          <div style={{ flex: 1 }}>
            <div style={{ fontWeight: 600 }}>Pin title (picked variant)</div>
            <div style={wf.muted}>Listing · Seasonal · Board</div>
            <div style={{ display: "flex", gap: 6, marginTop: 6 }}>
              <Btn>Approve</Btn>
              <Btn>Skip</Btn>
            </div>
          </div>
        </div>
      ))}
      <div style={wf.bar}>
        <span>0 of 7 approved</span>
        <Btn goto="pinterest-a-week/after">Approve all 7</Btn>
      </div>
    </div>
  );
}
