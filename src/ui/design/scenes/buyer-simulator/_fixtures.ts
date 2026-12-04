// Fake buyers and threads for the buyer-simulator wireframes. Receipt ids start at 9000000000 so a
// simulated order can never be mistaken for a real Etsy receipt.
export const SIM = {
  appUrl: "localhost:8100",
  workspace: "naturally-inked-studio-workspace-sim",
  copiedOn: "Dec 4",
};

export type Convo = {
  id: string;
  buyer: string;
  initial: string;
  excerpt: string;
  time: string;
  unread: boolean;
  receipt: string;
  status: string;
};

export const CONVOS: Convo[] = [
  { id: "maya", buyer: "Maya R.", initial: "M", excerpt: "Love it! Could the bandana be blue instead of red?", time: "10:41 AM", unread: true, receipt: "9000000003", status: "changes_requested" },
  { id: "tom", buyer: "Tom B.", initial: "T", excerpt: "Here's a better photo of Pepper, the first one was dark", time: "9:15 AM", unread: false, receipt: "9000000002", status: "photo_check" },
  { id: "jess", buyer: "Jess L.", initial: "J", excerpt: "You sent: Here's your first proof! Reply to approve…", time: "Dec 3", unread: false, receipt: "9000000001", status: "proof_sent" },
];

export const ORDER = {
  receipt: "9000000003",
  listing: "Custom pet portrait tee · watercolour",
  variant: "Bella+Canvas 3001 · Heather Dust · M",
  answers: [
    ["Pet's name", "Biscuit"],
    ["Background", "Wildflowers"],
  ] as const,
  note: "It's a birthday present for my sister, she's obsessed with him!",
};
