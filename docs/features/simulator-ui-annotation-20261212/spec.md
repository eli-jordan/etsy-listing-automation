# Simulator UI annotation

A developer running a local simulator from source can select an element on
either the seller UI or the buyer simulator in Chrome, describe a change
and send it directly to a T3 Code agent. The developer can see the resulting
frontend edits in the same tab as the agent saves files.

The extension activates by default on a local development simulator once
installed. Picking is deliberate and must not trigger the selected control.
The developer can cancel before sending. A submission identifies the page
and element and includes source context where available. The developer can
see whether the submission succeeded, whether T3 needs input and whether
the run finished.

The coding agent works in the checkout serving the page. Requests reuse an
MCP session and a dedicated coding thread, independent of order design and
SEO work. The simulator must remain usable without T3 or the extension.

Instrumentation stays outside application components. The live app, static
builds and LAN servers expose no annotation dispatch. The bridge keeps T3
credentials out of the page and controls the destination of each request.
