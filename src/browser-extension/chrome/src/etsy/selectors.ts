// Every dependency on Etsy's markup. Mapped by spike 6 on 2026-12-01 (seller view, en-US):
// Etsy's rows carry no data-* attributes, so capture leans on English screen-reader labels
// and classes. When Etsy changes its page, this is the file to fix; the zero-capture health
// report tells the app when that happens (ADR-0066, *Consequences*).
export const SEL = {
  // Inbox (/messages): cards in main#main-content > div.conversations-subapp (seen 2026-12-03)
  inboxRow: 'a.convo-card-link[href^="/messages/"]', // class fragile; the href route is stable
  srOnly: ".screen-reader-only", // "read message" / "unread message", "Date:", "Message:"
  rowCheckbox: 'input[type="checkbox"][data-clg-id="WtCheckbox"]', // else any checkbox in the card
  markUnread: /^mark (as )?unread$/i, // the toolbar's "Mark Unread", by text, label or tooltip

  // Conversation (/messages/<id>)
  messageList: ".scrolling-message-list", // one child per row
  buyerBubble: '[id^="emoji-reaction-bubble-"]', // id carries Etsy's message id; buyer only
  avatar: "img.convo-user-avatar-large", // on buyer rows only
  timestamp: ".timestamp-color", // local time, "1:02 PM"
  // NOT SEEN ON A REAL PAGE: how Etsy marks a message of the seller's that didn't go. Read by
  // its words beside the message (an alert in the row counts too), so a retry sends again
  // rather than counting it. Check on a real failed send before relying on it.
  unsentMark: /\b(not sent|failed to send|(could not|couldn't|can't|cannot) (be )?sen[dt]|try again)\b/i,
  // NOT SEEN ON A REAL PAGE (synthetic fixtures only): a photo the buyer attached, as an Etsy
  // image inside their message, maybe wrapped in a link to the full-size file. Check on a real
  // conversation before launch (launch-checklist.md). The buyer simulator marks its own
  // attachments, which it serves from the test app rather than Etsy's image host.
  attachmentImage:
    'img[src^="https://i.etsystatic.com/"]:not(.convo-user-avatar-large), img[data-studio-assist-attachment]',
  attachmentLink: 'a[href^="https://i.etsystatic.com/"]',
  orderLink: '.buyer-info a[href*="/your/orders/"]', // "Ordered Dec 1 #<receipt>"

  // Reply box
  compose: 'textarea[placeholder="Type your reply"]', // its id is random per load
  composeFallback: 'textarea[id^="message"]',
  // The toolbar under the text field, from a structure-only capture on 2026-12-03: a row of
  // two groups. The left holds Etsy's icon buttons (no aria-labels), then
  // div.create-custom-order-divider with "Create custom order"; the right holds Send. The
  // chip goes before that divider. Send is located only to keep clear of it.
  send: /^send$/i,
  customOrder: /create custom order/i,
  fileInput: 'input[type="file"][accept*="image"]', // single file; Etsy uploads at once
  anyChip: 'button[aria-label^="Remove "]',
  // An order's "Update ship by date" dialog, on /your/orders/sold/new?order_id=<receipt>, from a
  // structure-only look at the real page on 2026-12-16. The list's row and the order's drawer
  // each have a menu; the dialog opens in #wt-portals. Its confirm button is located only to
  // see the seller press it.
  orderActions: 'button[aria-label="Order actions"]',
  menuItem: '[role="menuitem"]',
  updateShipBy: /^update ship by date$/i,
  shipByDate: 'select[name="shipByDate"]', // options are epoch seconds
  shipByNote: 'textarea[name="noteMessage"]',
  shipByConfirm: 'button[type="submit"]', // pressed only for a date approved in the app
  // The order drawer's button when the buyer has no conversation yet (seen 2026-12-21): it opens
  // a reply box in the drawer, `compose` above. The order rows' speech-bubble icon is another
  // button, labelled only "Message" inside its shadow root. Once the order holds a message, such
  // as a ship-by note, the drawer shows it with a *Reply* in its place, which opens the same
  // reply box (seen 2026-12-23 on a completed order).
  messageBuyer: /^(message buyer|reply)$/i,
  // The order's latest message in the drawer, beside a date link to /conversations/<id>
  // (seen 2026-12-23 on a fresh load of a completed order).
  drawerMessage: "pre.note",
  drawerConversation: 'a[href*="/conversations/"]',

  uploadError: "Something went wrong", // Etsy's banner, e.g. for a 32x32 image
} as const;

/** The pending attachment Etsy shows once it has uploaded a file. */
export const chipFor = (name: string) =>
  `button[aria-label="Remove ${name.replace(/["\\]/g, "\\$&")}"]`;

export const LABEL = { date: "Date:", message: "Message:", unread: "unread" } as const;
