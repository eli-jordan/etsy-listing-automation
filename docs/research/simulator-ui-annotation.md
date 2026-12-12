# Sending simulator UI feedback to a coding agent

Research date 2026-12-12. This comparison covers upstream documentation,
source and published packages. For the implementation using a custom Chrome
extension and a persistent MCP client, see [the setup guide](../../README.md#editing-the-simulator-ui-from-chrome).

**Recommendation.** Use T3 Code's built-in picker when working inside T3.
For regular Chrome with Studio assist, try ui-annotate if a separate Codex run
is fine. If Chrome must send to a T3 thread and every simulator launch should
include the toolbar, inject Agentation from a simulator-only Vite plugin.
All three need a way to display the edited source.

## The shortest path inside T3 Code

Open the simulator URL in the coding thread's [Browser panel](https://t3.codes/docs/browser).
Choose Annotate, pick an element or draw a region, type the change and press
**Ctrl+Enter** to send when enabled. **Enter** attaches it to the draft.
The [desktop shortcut handler](https://github.com/pingdotgg/t3code/blob/5586e14280bd3af7e0164a8a10ee6d7c938049f8/apps/desktop/src/preview/AnnotationKeyboard.ts)
distinguishes these actions. The [picker](https://github.com/pingdotgg/t3code/blob/5586e14280bd3af7e0164a8a10ee6d7c938049f8/apps/desktop/src/preview/PickPreload.ts#L1879-L1966)
requests a screenshot crop and uses [React Grab primitives](https://github.com/pingdotgg/t3code/blob/5586e14280bd3af7e0164a8a10ee6d7c938049f8/apps/desktop/src/preview/PageWorld.ts)
for the selector, component, styles and available source frames. A region also
works for whitespace or part of a canvas where there is no separate DOM node.

Add a [project action](https://t3.codes/docs/t3-json) with `previewUrl` and
`autoOpenPreview` to [t3.json](../../t3.json) to open the development simulator
beside the thread. This needs no in-page toolbar or agent endpoint. It only
covers the T3 browser. The [simulator command](../../src/etsy_listings/cli/ui.py)
also supports a workflow in Chrome with Studio assist installed.

## Live updates in this repo

The [simulator host](../../src/etsy_listings/server/hosting.py) serves
[built files](../../src/etsy_listings/server/api/app.py) from the checkout or
the installed wheel. An edit to a TSX file cannot reach that page on refresh
until it is rebuilt. The [Vite config](../../src/ui/vite.config.ts) already
has [React Fast Refresh](https://vite.dev/plugins/), but its development
proxy targets the **live** app on port 8000.

For a source checkout, give the simulator a separate development launcher.
Run FastAPI on the configured simulator port (normally 8100) and Vite on a
dedicated loopback address, for example `http://localhost:8101`. Open the
Vite address. Use strict ports so a conflict stops startup. Check
[`/api/app-config`](../../src/etsy_listings/server/api/simulator.py) for
`simulator: true` before serving the UI and stop proxying if the simulator
exits. Never fall back to the live API.

| Browser request | Handling in the simulator's Vite server |
|---|---|
| `/api/*`, `/simulator/uploads/*` | [Proxy](https://vite.dev/config/server-options#server-proxy) to the simulator, preserving the browser Host so links in app config return to Vite. |
| `/messages`, its descendants, `/your/orders/sold`, `/simulator`, `/simulator/purchase` | Internally serve [simulator.html](../../src/ui/simulator.html) for document requests, preserving URL and query. Its meta tag identifies the page to [Studio assist](../../src/browser-extension/chrome/src/simulator.ts). |
| Seller pages such as `/orders` | Serve [index.html](../../src/ui/index.html) through the existing SPA fallback. |

Run Vite in the **same worktree** the agent edits. CSS and compatible React
edits appear as the agent saves files. A full reload can lose form state.
Backend changes and [extension UI](../../src/browser-extension/chrome/src/content/content.tsx)
have separate restart or rebuild cycles. Test the extension's open shadow
root separately if its controls are in scope.

A wrapper or project action leaves the application untouched. To make the
existing bare `etsy-listings simulator` command do this automatically, its
launcher must start the tooling, or the browser must already have an extension
configured for that origin. Keep an opt-out for static serving. A wheel on its
own has no editable frontend source to watch.

## Tools for other browsers

| Tool | How it reaches the page | What has to be running |
|---|---|---|
| [Agentation](https://www.agentation.com/install) | Mount a React component. Desktop, React 18+. | Nothing for Markdown copy. A receiver for Send, or an MCP server and an agent reading it for automatic pickup. |
| [React Grab](https://github.com/aidenybai/react-grab#vite) | Vite entry import or [Chrome extension](https://github.com/aidenybai/react-grab/blob/main/apps/web-extension/src/manifest.json). | Nothing for copy. A local clipboard watcher and an agent calling `pull` for automatic pickup. |
| [ui-annotate](https://github.com/AnarchyGhost/ui-annotate#delivery-modes) | Chrome or Firefox extension. | A local daemon and installed CLI for Background agent. Live session needs a running Claude Code channel. |
| [claude-annotate](https://github.com/FinalAngel/claude-annotate#how-it-works) | The Claude Code plugin opens a separate Chrome profile through Playwright. | The Claude Code session that opened the page. |

### Agentation

The [toolbar](https://github.com/benjitaylor/agentation#features) collects
notes on elements, text, groups and rectangular areas. Each
[`Annotation`](https://github.com/benjitaylor/agentation/blob/main/package/src/types.ts)
includes a comment, element path and position. React component names and
source locations are optional. The [toolbar](https://github.com/benjitaylor/agentation/blob/main/package/LICENSE)
and [MCP server](https://github.com/benjitaylor/agentation/blob/main/mcp/LICENSE)
use PolyForm Shield 1.0.0. The terms prohibit competing offerings, require
retaining notices and require the license to accompany redistribution.

For a deliberate batch, [`<Agentation onSubmit={send} />`](https://github.com/benjitaylor/agentation/tree/main/package#props)
calls `send(output, annotations)` with Markdown and an `Annotation[]`. The
[toolbar awaits the callback](https://github.com/benjitaylor/agentation/blob/f27a3d8975e28f2e7b4e4e1759645a6db7c2397b/package/src/components/page-toolbar-css/index.tsx#L3192-L3266)
and keeps feedback on rejection. Alternatively, set [`webhookUrl`](https://www.agentation.com/webhooks)
and leave Auto-Send off. Send posts JSON with `event: "submit"`, `timestamp`,
`url`, `output` and `annotations`. Both integrations fire if configured together.
The receiver must start or contact the agent.

For [MCP sync](https://www.agentation.com/mcp), configure the client to run
`npx -y agentation-mcp server` and mount
`<Agentation endpoint="http://localhost:4747" />`. An agent can fetch
`agentation_get_all_pending` later or loop on `agentation_watch_annotations`.
The watch responds to new notes as they are created, before any manual Send.

### React Grab

[React Grab](https://github.com/aidenybai/react-grab#how-it-works) (MIT)
copies element markup and the component stack with available file and line
references. The Vite setup is `if (import.meta.env.DEV) import("react-grab")`.
The extension injects at document start and requests access to all URLs.
For custom delivery, the [plugin API](https://github.com/aidenybai/react-grab/blob/main/packages/react-grab/src/types.ts)
exposes `registerPlugin` with `hooks.onCopySuccess(elements, content)`.

The [official agent skill](https://github.com/aidenybai/react-grab/blob/main/skills/react-grab/SKILL.md)
loops on `npx react-grab@latest pull --max-age 0`. The first call starts
the watcher on the browser's machine. Each grab yields JSON with `content`
and an optional `prompt` from Comment. The watcher reads the clipboard and
starts no agent. The publisher deprecated the standalone
[Codex](https://registry.npmjs.org/@react-grab/codex/0.1.29) and
[Claude Code](https://registry.npmjs.org/@react-grab/claude-code/0.1.29) providers.

### Direct delivery without application edits

[ui-annotate](https://github.com/AnarchyGhost/ui-annotate#background-agent)
([MIT](https://github.com/AnarchyGhost/ui-annotate/blob/main/LICENSE)) can run
its daemon independently with `pnpm exec ui-annotate serve`. Background agent
batches new notes after a quiet period and [launches a CLI](https://github.com/AnarchyGhost/ui-annotate/blob/main/packages/server/src/dispatch.ts)
in the project root, for example
`codex exec --sandbox workspace-write --skip-git-repo-check -C <root> -o <output> -`.
It can edit files without a review step. The project reports
[React 19 source mapping](https://github.com/AnarchyGhost/ui-annotate#source-location)
with Vite's React plugin 6 in development, with DOM context as fallback.
It requires a [source build and reports Linux testing](https://github.com/AnarchyGhost/ui-annotate#status).
On Windows, set Project root explicitly. [Port lookup](https://github.com/AnarchyGhost/ui-annotate/blob/main/packages/server/src/project-root.ts)
only handles Linux and macOS.

Set **Load on every visit** and **Background agent** just for the simulator
development origin. The extension [stores these settings per origin](https://github.com/AnarchyGhost/ui-annotate/blob/91343cfcef8512699389c72a61f8ecea33e971dc/apps/extension/lib/settings.ts).
Update Project root if reusing that port for another worktree. On this machine,
Node 24's shell-free `spawnSync('codex', ['--version'])` returned `ENOENT`.
The native `codex.exe` path returned `codex-cli 0.177.1`. The [daemon](https://github.com/AnarchyGhost/ui-annotate/blob/91343cfcef8512699389c72a61f8ecea33e971dc/packages/server/src/dispatch.ts)
accepts that path via `UI_ANNOTATE_CODEX_BIN`. This checks executable discovery
only. Windows pairing, editing and resolution still need a trial.

[claude-annotate](https://github.com/FinalAngel/claude-annotate#the-channel-flag)
([MIT](https://github.com/FinalAngel/claude-annotate/blob/main/LICENSE)) supports
an explicit Send with DOM context and screenshot crops. `/annotate <url>`
opens a local site. Push into that session requires Claude Code's development
channel flag. Otherwise `/annotate <url> --poll` waits for Send and
`/annotate pull` retrieves the last batch on demand.

## If regular Chrome should send directly to T3

Use a separate simulator Vite configuration. A serve-only plugin can use
[`transformIndexHtml` and `configureServer`](https://vite.dev/guide/api-plugin)
to mount Agentation in its own React root on both pages and accept Send
locally. Keep the toolbar available with picking idle until activated.
Send one batch per explicit submission. If each saved note should immediately
start work, use `onAnnotationAdd` instead. No changes are needed in either
React entry point, any page component or the shop API.

Bind the receiver at launch to a verified coding thread in this worktree.
Keep an authorized [T3 MCP client](https://t3.codes/docs/outside-agents)
open in the receiver and use `t3_thread_send` for each submission. If the
receiver creates the thread, use `t3_thread_launch` once with the
[existing worktree](https://github.com/pingdotgg/t3code/blob/24a511903371fbdb0688c2c393a36f69888ad765/apps/server/src/mcp/toolkits/project/tools.ts#L156-L185).
The [design project](../../src/etsy_listings/core/application/orders/t3_project.py)
normally points at seller data. Keep it out of the coding workflow. Serialize
requests, deduplicate retries and pause on questions. Local `t3 thread send --help`
confirms that another message would answer an outstanding question. Show
accepted, running, needs input, failed and completed separately from Vite's
intermediate updates. A [T3 webhook](https://t3.codes/docs/project-settings#webhook-automations)
is another way to trigger a fixed thread if feedback on completion can stay in T3.

Keep dispatch on loopback. Check the [host](https://vite.dev/config/server-options#server-allowedhosts)
and [origin and session token](https://cheatsheetseries.owasp.org/cheatsheets/Cross-Site_Request_Forgery_Prevention_Cheat_Sheet.html)
and reject browser-supplied commands, paths or thread IDs as routing choices.
Treat page text as untrusted context. Limit it to what identifies the target,
omit form values and buyer details, and make screenshots deliberate. Keep
agent credentials out of the page and dispatch unavailable on LAN, live and
production builds.

**Effort estimate for one developer.** Allow half a day to a day for the
launcher, both routes and a T3 preview action. Allow another half day for a
Windows ui-annotate trial, or one to three days for Agentation with a T3
receiver, status and tests. A custom picker built on React Grab primitives
would also need selection, highlighting, keyboard handling, comment entry
and a region fallback. Budget roughly a week total for that desktop version.
These estimates exclude mobile editing and extension hot reload.

For acceptance, change a button on a seller page and a buyer page, verify a
hard refresh on a conversation, check Studio assist still works, and confirm
the change persists in source. Try a duplicate Send, an unavailable agent,
an occupied port and a non-simulator backend. Verify that none of those sends
work to the wrong checkout or shop.

## Where dispatch time goes

Checked against the installed T3 Code nightly `0.1.16-nightly.20261211.6055`.
The [preview Send handler](https://github.com/pingdotgg/t3code/blob/24a511903371fbdb0688c2c393a36f69888ad765/apps/web/src/components/ChatView.tsx#L3533-L3540)
passes the annotation and image to the ordinary composer. Its
[client runtime](https://github.com/pingdotgg/t3code/blob/24a511903371fbdb0688c2c393a36f69888ad765/packages/client-runtime/src/operations/commands.ts#L865-L1005)
uses the existing WebSocket session. A normal follow-up sends
`message.dispatch` through [`orchestration.dispatchCommand`](https://github.com/pingdotgg/t3code/blob/24a511903371fbdb0688c2c393a36f69888ad765/packages/client-runtime/src/operations/commands.ts#L357-L364).
New threads and worktree preparation use `orchestration.launchThread`.

Each [CLI invocation](https://github.com/pingdotgg/t3code/blob/24a511903371fbdb0688c2c393a36f69888ad765/apps/server/src/cli/thread.ts#L251-L302)
opens a short-lived MCP session. [Start](https://github.com/pingdotgg/t3code/blob/24a511903371fbdb0688c2c393a36f69888ad765/apps/server/src/cli/thread.ts#L1062-L1087)
resolves the project before launching. Our [client](../../src/etsy_listings/core/clients/t3.py)
then runs `thread show` for the link before the [design queue](../../src/etsy_listings/core/application/orders/design_runs.py)
records the send. That second command can delay the displayed confirmation
even when the agent has already started.

Three read-only `thread list` calls via the Windows launcher took 1.67–1.91 s
each. These include project lookup and listing overhead. The local
`t3 trace summary` showed three server-side `t3_thread_send` calls with a
206 ms median and 37 provider starts with a 294 ms median and 3 s 90th
percentile. These are independent samples across the machine. They do not
measure a single launch. To isolate a delay, time submission, server
acceptance, provider start and first output for the same run.
