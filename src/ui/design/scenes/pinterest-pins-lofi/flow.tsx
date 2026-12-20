import { Diagram, Doc } from "@marver-design/marver/content";

export const meta = {
  title: "Pin review flow",
  intent: "diagram",
  description: "The weekly pin loop every direction follows: batch, push, review, approve, post, results.",
};

export default () => (
  <Doc layout="document">
    <Diagram title="One week of pins">{`
      flowchart TD
        Sat[Saturday 9 am: agent prepares 7 pins] --> Push[Push: next week's pins are ready]
        Push --> Review[Review the pending week]
        Review --> Pin[Open one pin]
        Pin -->|swap wording, regenerate, edit, move day| Review
        Review -->|skip| Empty[Slot stays empty]
        Empty -->|pull in a listing| Review
        Review -->|approve each or Approve all| Sched[Scheduled]
        Sched -->|8 pm ET| Posted
        Sched -->|upload refused| Failed
        Failed -->|retry| Sched
        Posted --> Results[Results: clicks by type]
        Results -->|after 20+ clicks per type| Mix[Next week's mix shifts]
    `}</Diagram>
  </Doc>
);
