# ADR-0079: Build Pinterest pin weeks with an agent and post them by bulk CSV

Status: accepted. First recorded 2026-12-21. Feature: [weekly Pinterest pins](../features/pinterest-pins-20261220/spec.md).

Every week the app prepares the next week's Pinterest pins for the seller to approve. Part of
that work follows rules: which listings are eligible, how many seasonal, new and best-selling
pins, the slots and the repeat rule. Part needs judgement and tools the app doesn't have:
spreading a week so it doesn't repeat itself, matching a pin to a board, writing for Pinterest
search, prompting and checking an AI scene in Kittl, and working pinterest.com in Chrome.
Pinterest's API is closed to the app until its Trial access is approved, and the token
generator gives read scopes only (spike S1).

**Decision.**

- **The app owns the rules and the records.** It builds a shortlist by rules (occasions,
  balance, 4-week repeat), keeps pin weeks, pins, boards and SEO variants in `state.db`, renders
  every app-made image and video, runs the review, writes the CSV and decides when each turn
  happens. The agent can only pick from the shortlist.
- **An agent does the judgement work, in one T3 thread per pin week.** The app starts the
  thread with a short brief and files in a run folder, like custom-order design runs, and sends
  every later turn of that week into the same thread: build, remakes, posting, verifying and
  the Monday read-back. The agent reports back through an `etsy-listings pinterest` CLI that
  calls the server, which validates every call. It gets its own module on `T3Client` rather
  than reusing the design-run queue, which stays custom-order code.
- **Posting is a bulk CSV uploaded in Chrome until the API is available.** The agent pushes the
  approved media to a public GitHub Pages repo the shop owns, then uploads the app's CSV on
  Pinterest's Bulk create Pins page with each pin's publish time (spike S3). A verify turn 3
  hours later and a weekly read-back turn learn what happened. When API access arrives, the
  posting and read-back code is rewritten; no posting abstraction is built now.

**Alternatives considered.**

- *The app calls an LLM API and Kie directly, no agent.* Cheaper and more predictable, but it
  loses Kittl through MCP, Chrome and the seller's ability to open the thread and steer it, and
  posting would still need a browser.
- *A headless `claude -p` run per week.* No thread to watch or steer, and MCP and Chrome access
  would need separate setup.
- *Generalise design runs into a shared agent-run core.* Less duplication, but it reworks live
  custom-order code before Pinterest ships anything. Revisit if a third agent-run user appears.
- *Playwright from the app for posting.* Needs a separately signed-in profile and breaks when
  Pinterest changes its pages; the agent adapts.
- *Serve media from the app through a public tunnel.* Makes part of the local app public.
- *Wait for API access before building.* Trial approval has no date; the CSV path works today.

**Consequences.**

- Posting needs the PC on with Chrome open and signed in to Pinterest. A failed turn pushes
  the reason and is retried.
- Pin links and stats arrive weekly, not live, until the API.
- The app never holds a Pinterest or GitHub credential.
- The media is public on GitHub Pages, which is what the pins show anyway; old weeks are pruned
  after 4 weeks.
- The words "batch" and "pin week" stay apart in code because listing batches already exist.
