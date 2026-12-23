# Sending from the order's timeline

Status: agreed with the seller 2026-12-21. The seller approves a message on the order's
timeline, on the phone or the PC, and the Chrome extension on the PC sends it on Etsy
(ADR-0080).

Design: the marver board *Send from your phone* (`src/ui/design/scenes/remote-send/`). Its
brief and note hold the same decisions in short; earlier rounds are on the Archive board.

## Why

Most buyer messages are drafted by the app: shipped notes, check-ins, review requests, a custom
order's proofs and reminders, and the note that goes with a new ship-by date. Sending one from
the phone meant copying it, opening Etsy's app, pasting and marking it sent. The extension can
press Send itself; what it needs is the seller's approval, given where the conversation can be
read.

## What the seller sees

**The draft sits at the end of the timeline.** The order's timeline already holds every
message with the buyer. The message the order would send next is its last entry, from *You*,
tagged with its kind (*Shipped note*, *Proof 1*), with the proof's images attached. Under it:
**Send** and **Edit**, and a quiet line saying whether the extension is online.

**Its look says where it has got to.**

| State | The message | The line under it |
|---|---|---|
| Draft | dashed border | Send · Edit · *The Listings extension is online* |
| Approved | dotted, muted | *Approved 3:05 pm · waiting for Chrome* · Cancel |
| Sending | dotted, muted | *Approved 3:05 pm · sending* |
| Sent | an ordinary message | ✓ *Approved 3:05 pm · Sent 3:07 pm* |
| Offline | dotted amber | *Approved · Chrome last checked in at 6:12 pm, sends when it's back* · Copy & open in Etsy · Cancel |
| Failed | solid red | *Not sent: Etsy's error* · Try again · Copy & open in Etsy · Put aside |
| Couldn't confirm | solid red | *Couldn't confirm it went: check the conversation* · Open conversation · Try again · Put aside |

While an approved message is on its way (approved, sending, retrying, or sent and not yet read
back), the order no longer asks for it: its Next step, status and Orders row read *{Kind} on its
way to {name}* with where the send is, and it leaves Needs you. A new ship-by date on its way
also ends the ship-by warning. Only a failure for good asks the seller again.

Once it is read back, a photo request or an extra revision's price isn't asked for again either,
though the order's status stays: until the buyer writes, *Needs a clearer photo* reads *Waiting
for {name}'s new photo* and moves to Waiting, and *Extra revision requested* reads *Create
{name}'s custom order* and stays under Needs you, since that step is the seller's.

The Orders list and the nav badge follow a message on its way by themselves, within ten seconds,
with no click or reload.

The server says all of this with the order's Next step, for the order page, the Orders row,
the phone's swipe and the ship-by card alike: whether its message is reviewed, handed off,
waited for or settled, and the words for each. An Orders row says where the send is in place of
its send button, and a failed send on any row, whatever its step: *Approved, sending soon*,
*Sending…*, *Not sent yet, trying again*, *Sent, checking Etsy*, *Not sent: open the order*.
While a message hasn't gone, the ship-by card holds the date and says why.

Etsy's alert after the press means it took nothing, so it reads as *Failed*. A press followed by
silence (no message read back, the tab closed, the PC slept) reads as *Couldn't confirm*, and
offers no Copy & open, since the message may already be there. *Put aside* drops a failure
without sending it.

**Edit** turns the message into a text box; Send sends what it then says.

**The Next card points at it.** The Next card keeps its title and words, and its one button
becomes **Review the note ↓** (or *the proof*), which scrolls the timeline to the draft. A
message that failed for good keeps the button, now leading to the failure, with why it didn't
go under it (*Couldn't confirm it went: check the conversation.*). On the
phone it is liquid glass; on the PC it is the app's orange button, with the card's other ways
out (Mark as sent, Skip this message; Refine design, Adjust mockup) quiet under a hairline.
**Send** in the timeline is blue glass on both.

**A new ship-by date** is picked in the ship-by card as before. **Review the note ↓** puts the
note at the end of the timeline with a read-only line above it, *Moves Etsy's ship-by date from
Thu, Dec 17 to Mon, Dec 21 when it sends*, and its button reads **Move date and send**. The
extension picks the date in Etsy's dialog, fills the note and presses *Update and message
buyer*.

**Every other send button opens the review.** The Orders list's send buttons and the phone's
send swipe open the order at its draft instead of handing off to Etsy, so nothing is approved
without the conversation in view. *Copy & open in Etsy* stays for when the extension is offline
or failed, and pressing it withdraws the approval: the seller is sending it by hand.

**An approval goes once, and only while it is due.** Mark as sent, Skip this message and *I
changed it on Etsy* withdraw an approval of the same message that is still waiting. The
extension's claim re-checks that the order still sends that message, so one the seller sent by
hand and the app has since read is dropped rather than sent again. So is a shipped note once
the parcel is delivered, a message to a custom order that has moved on, and a proof whose
version has changed since the seller approved its pictures. The claim answers the words as they
read then, so an edit made after the poll is what goes.

## How it is sent

The extension asks the app every minute what to check (its existing send-watch poll); the answer
now also lists approved messages. For each, the extension claims it, opens the order's
conversation (or the order, for a ship-by date, or for a first message the order's *Message
buyer*) in a background tab, checks the page is that order's, attaches and fills, presses Send,
reads the conversation back and reports the message it found, then takes the next approved
message straight away. The read-back is what marks the follow-up sent or moves the custom order,
as the seller's own send would. When the tab couldn't read it back (a ship-by note, a first
message), the extension checks the conversation every minute, for up to an hour (a PC that
sleeps through part of it still gets its checks after), until the message is there; the order
reads *Sent, checking Etsy* until then. One still not there after the hour reads as *Couldn't
confirm* and waits for the seller, who can open the conversation, try again or put it aside. A failure is reported with
Etsy's words: only an alert Etsy shows after the press counts as its answer, and only when the
conversation doesn't show the message a moment later; a message the conversation shows marked
as not sent is a refusal too. A tab that went quiet before it pressed sent nothing.
Whichever page it sends from, the extension presses Etsy's button at most once for a claim: it
notes the press before it makes it, and a page that reloads afterwards presses nothing. The
conversation then counts the message sent if it shows it; the ship-by dialog and the order's
drawer can't tell, so the send reads *Couldn't confirm*. Before pressing Send in
a conversation, the extension looks for a seller message with the approved words, written since
the approval and with no failure marked on it. Most of the words must match, not every letter:
Etsy shows a link without its `https://`. One there counts as sent, with no press, so a
retry of a message that went never sends it twice. A failure before Send was pressed goes back to the extension after 1, 2, 4, 8
and then 15 minutes, the last half an hour after the first failure; the order reads *Not sent yet,
trying again* meanwhile. A failure after the press, or one after the last retry, waits for the
seller: the order joins Needs you and the phone gets one push, *A message to {name} didn't
send*. Trying again by hand starts the count afresh, but the extension still looks for
the words since they were first approved, so a first try that did go isn't sent twice. A send
that couldn't be confirmed settles by itself once the app reads its words in the conversation,
which the extension checks every minute for an hour after the press.

A Chrome that wakes after its three minutes are up presses nothing, and one whose claim the app
gave up can't report on the next claim. The extension puts off reloading itself while a send
runs, and an app that can't be reached hears the report at the next poll. When the app doesn't
say whether it is a buyer simulator, nothing is sent.

## Out of scope

- Expiring an approval while Chrome stays closed; the seller can cancel it.
- Sending a message the app didn't draft (a reply in the seller's own words).
