# ADR-0065: Run design work as T3 agent sessions

Status: accepted. First recorded 2026-12-02. Amended 2026-12-11: what a run reports moves
the order through the app's run-outcome module (see the amendment below).

Generating, editing, checking and classifying for custom orders run as T3 Code
agent sessions of one skill, `custom-order-design`, started with
`t3 thread start … --output-schema … --wait --json` (spike 10). An agent
handles the odd cases a fixed pipeline would need new code for (two pets, an
unusual request, a crop that needs judgement), and every run is a thread the
seller can open and continue.

**Providers live in the skill.** Kie and Kittl are called by the skill (its Kie
helper and the Kittl MCP connector), not by the app, so a new model or prompt
change is a skill edit, not an app deploy. The app enforces what it can see: a
wall-clock timeout, a cap on versions added and the listing's allowed models
when a version is added. The skill enforces each run's generation and spend
budget, which the app writes into the run folder.

**The app stays the only writer.** The agent reads the order folder directly
but changes it only through `etsy-listings design context | check |
add-version | log | print-file`, a thin client to the running server. Locks
are per process, so a CLI writing files beside the server could corrupt an
order. No command changes status, sends a message or touches Printify.

**Classification is a run too.** Reading a buyer reply as approval, changes,
question or note is a `classify` job rather than a call through the
`AiProvider` chain, so every model call for an order sits in one log the seller
can open. The app applies the result; the seller corrects it with "Not right?".

**Consequences.** Design work depends on T3 Code running: if it isn't, the
order goes to *blocked* with "Start T3 Code" and retries hourly. Runs share a
queue with a configurable limit (10 by default). The `claude`, `codex` and
`grok` CLI adapters stay for SEO and other one-shot tasks.

## Amendment, 2026-12-11: runs report, the app moves the order

"No command changes status" stopped being true when `design add-version` began moving an
order waiting on its first proof to review, and a seller session's `design photo-crop` began
accepting a photo. The design commands still decide no status. Each one reports what the run
did: a version saved, a photo check's crop or sentence, a print file, a question for the
seller, the run's end. The app's run-outcome module (`core/application/orders/run_outcome.py`)
is the one place that turns those reports into moves through the transition table. It also
says whether a run's work is still wanted. A run that finishes after its first version
already moved the order on changes nothing, so the normal path never relies on a refused
transition. A photo the seller accepts in a session goes through the table's `photo_accepted`
whichever command accepted it, and any run asked for on an order that needed a photo drops
the photo request's sentence.

The alternative was to keep each command's move where the command is handled. It was
rejected because four places then decided how a run moves its order, and two of them
disagreed about whether an accepted photo clears the photo request's sentence.
