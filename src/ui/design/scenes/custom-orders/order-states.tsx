import { Diagram, Doc, Md } from "@marver-design/marver/content";

export const meta = {
  title: "Order statuses",
  viewport: "laptop",
  intent: "spec",
  description: "Proposed seller-facing order statuses: what each means, what moves an order in and out, and who acts. For review before the build.",
};

const TABLE = `| Status | Group | Means | Enters when | Leaves when |
|---|---|---|---|---|
| **Needs a clearer photo** | Needs you | The photo check failed (no pet, two pets, too small, too dark). Nothing was generated | Intake finds a bad photo | The buyer replies with a photo (→ Generating), or you choose Generate anyway |
| **Generating** | Waiting | The design agent is making candidates or an edit, or the app is making the print file | Photo passes; you ask for an edit or new candidates; the buyer approves | Candidates ready (→ Pick a proof), edit ready (→ Review revision), print file ready (→ Approve in Printify) |
| **Pick a proof** | Needs you | Candidates are ready for the first proof | First generation finishes | You send the proof on Etsy (→ Proof sent) |
| **Proof sent** | Waiting | Waiting on the buyer. The proof asks for a reply within 24 hours; then the app drafts a reminder. At 48 hours the latest proof prints anyway and the app drafts a printing notice | The extension sees the proof sent | Reply classified: approval (→ Generating the print file), changes (→ Generating the edit), question (→ Buyer asked a question); or no reply by the print-anyway time (→ approved, printing notice drafted) |
| **Review revision** | Needs you | The buyer asked for changes and the edited revision is ready | The edit finishes | You send it (→ Proof sent). Two revisions are free |
| **Buyer asked a question** | Needs you | A reply that isn't approval or changes | A reply is classified as a question | You answer on Etsy (→ Proof sent) |
| **Approve in Printify** | Needs you | Print file uploaded, Printify order on hold | The print file passes its checks and the order is created | You approve it in Printify (→ In production) |
| **In production** | Waiting | Printify is printing | Printify reports the order approved | Printify reports a shipment (→ Shipped) |
| **Shipped** | Done | Tracking pushed to Etsy; Etsy completes the order on delivery | A shipment reaches Ready to ship | Stays here |
| **Blocked** | Needs you | The design agent can't run: T3 Code isn't running, or no provider has credits | A run fails to start (T3 exits at once) or a generation fails for credits or auth | You start T3 Code, top up or reconnect. The app retries on the next hourly sync, or on Retry now |
| **Cancelled** | Done | Etsy cancelled the order | The receipt poll sees it | Stays here; an on-hold Printify order is cancelled too |`;

export default function OrderStates() {
  return (
    <Doc layout="wide">
      <Md>{`# Order statuses (proposal)

One status per order, and it always says what happens next. **Needs you** sorts to the top of [Custom orders](goto:custom-orders/desktop). Internal steps (photo check, finishing the print file, waiting for the seller) fold into these, so the list stays short. Every status shows on the [order page](goto:custom-orders/desktop): use the dashed *Prototype · show* strip at the top to switch between them.`}</Md>
      <Md>{TABLE}</Md>
      <Diagram title="Transitions">{`
          stateDiagram-v2
            direction TB
            [*] --> NeedsPhoto: photo fails
            [*] --> Generating: photo passes
            NeedsPhoto --> Generating: new photo
            Generating --> PickProof: candidates ready
            PickProof --> ProofSent: you send
            ProofSent --> Generating: changes
            Generating --> ReviewRevision: edit ready
            ReviewRevision --> ProofSent: you send
            ProofSent --> Question: question
            Question --> ProofSent: you answer
            ProofSent --> Finishing: approval or no reply
            Finishing --> ApproveInPrintify: print file ready
            ApproveInPrintify --> InProduction: you approve
            InProduction --> Shipped: tracking
      `}</Diagram>
      <Md>{`### To agree on

- **Names.** "Review revision" replaces "Buyer asked for changes": the status names your job, and the timeline says why.
- **Finishing.** After approval the print file takes about a minute, so it shows as *Generating*, not its own status. OK?
- **Silence.** Agreed in the design: reply within 24 hours (stated in the proof), reminder then, print anyway at 48 hours with a printing notice. Both are shop settings, and the listing description states the policy.
- **Third revision.** After 2 free revisions, does a change request still go to *Generating* (and you charge on Etsy), or stop at *Buyer asked a question* for you to decide?
- **Blocked** can come from any generating step; it isn't drawn above.`}</Md>
    </Doc>
  );
}
