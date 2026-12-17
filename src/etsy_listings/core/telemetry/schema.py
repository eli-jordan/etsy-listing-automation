"""The telemetry database: one ``event`` table, and a view per kind of event for queries."""

from __future__ import annotations

from typing import Final

INSERT: Final = """
INSERT INTO event (launch_id, kind, name, started_at, duration_ms, id, trace_id, parent_id,
                   session_id, view_id, device, attributes)
VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
"""

_STARTED: Final = "strftime('%Y-%m-%dT%H:%M:%fZ', e.started_at, 'unixepoch')"

SCHEMA: Final = f"""
CREATE TABLE IF NOT EXISTS launch (
    id TEXT PRIMARY KEY,
    started_at REAL NOT NULL,
    app TEXT NOT NULL,
    version TEXT NOT NULL,
    dropped INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS event (
    launch_id TEXT NOT NULL,
    kind TEXT NOT NULL,
    name TEXT NOT NULL,
    started_at REAL NOT NULL,
    duration_ms REAL NOT NULL,
    id TEXT NOT NULL,
    trace_id TEXT NOT NULL,
    parent_id TEXT,
    session_id TEXT,
    view_id TEXT,
    device TEXT,
    attributes TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS event_kind ON event (kind, started_at);
CREATE INDEX IF NOT EXISTS event_started ON event (started_at);
CREATE INDEX IF NOT EXISTS event_trace ON event (trace_id);
CREATE INDEX IF NOT EXISTS event_view ON event (view_id) WHERE view_id IS NOT NULL;

DROP VIEW IF EXISTS page_views;
CREATE VIEW page_views AS
SELECT {_STARTED} AS started, e.started_at, e.name AS page, e.id,
       u.duration_ms AS usable_ms, u.attributes ->> 'hidden' AS usable_hidden,
       e.duration_ms AS ready_ms,
       e.attributes ->> 'settled' AS settled,
       e.attributes ->> 'hidden' AS hidden,
       e.attributes ->> 'initial' AS initial,
       COALESCE(e.attributes ->> 'resumed', 0) AS resumed,
       e.attributes ->> 'subject' AS subject,
       e.attributes ->> 'resources' AS resources,
       e.attributes ->> 'cached' AS cached,
       e.attributes ->> 'bytes' AS bytes,
       e.attributes ->> 'long_tasks_ms' AS long_tasks_ms,
       e.attributes ->> 'fcp_ms' AS fcp_ms,
       e.attributes ->> 'lcp_ms' AS lcp_ms,
       e.device, e.session_id, e.view_id, l.version, l.app
FROM event e JOIN launch l ON l.id = e.launch_id
LEFT JOIN event u ON u.view_id = e.view_id AND u.kind = 'usable' WHERE e.kind = 'view';

DROP VIEW IF EXISTS resources;
CREATE VIEW resources AS
SELECT {_STARTED} AS started, e.started_at,
       COALESCE((SELECT r.name FROM event r WHERE r.trace_id = e.trace_id AND r.kind = 'request'),
                e.name) AS route,
       e.duration_ms,
       e.attributes ->> 'queued_ms' AS queued_ms,
       e.attributes ->> 'wait_ms' AS wait_ms,
       e.attributes ->> 'server_ms' AS server_ms,
       e.attributes ->> 'download_ms' AS download_ms,
       e.attributes ->> 'bytes' AS bytes,
       e.attributes ->> 'initiator' AS initiator,
       COALESCE(e.started_at > v.started_at + v.duration_ms / 1000, 0) AS after_ready,
       e.device, e.session_id, e.view_id, e.trace_id, l.version, l.app
FROM event e JOIN launch l ON l.id = e.launch_id
LEFT JOIN event v ON v.view_id = e.view_id AND v.kind = 'view' WHERE e.kind = 'resource';

DROP VIEW IF EXISTS requests;
CREATE VIEW requests AS
SELECT {_STARTED} AS started, e.started_at, e.name AS route, e.duration_ms,
       e.attributes ->> 'first_byte_ms' AS first_byte_ms,
       e.attributes ->> 'status' AS status,
       e.attributes ->> 'bytes' AS bytes,
       e.attributes ->> 'concurrent' AS concurrent,
       e.attributes ->> 'subject' AS subject,
       COALESCE(e.attributes ->> 'stream', 0) AS stream,
       e.device,
       COALESCE(e.session_id, (SELECT c.session_id FROM event c WHERE c.trace_id = e.trace_id
                               AND c.kind = 'resource' LIMIT 1)) AS session_id,
       COALESCE(e.view_id, (SELECT c.view_id FROM event c WHERE c.trace_id = e.trace_id
                            AND c.kind = 'resource' LIMIT 1)) AS view_id,
       e.trace_id, e.attributes, l.version, l.app
FROM event e JOIN launch l ON l.id = e.launch_id
WHERE e.kind = 'request';

DROP VIEW IF EXISTS interactions;
CREATE VIEW interactions AS
SELECT {_STARTED} AS started, e.started_at, e.name AS interaction, e.duration_ms,
       e.attributes ->> 'page' AS page,
       e.attributes ->> 'target' AS target,
       e.attributes ->> 'delay_ms' AS delay_ms,
       e.attributes ->> 'processing_ms' AS processing_ms,
       e.device, e.session_id, e.view_id, l.version, l.app
FROM event e JOIN launch l ON l.id = e.launch_id WHERE e.kind = 'interaction';

DROP VIEW IF EXISTS waits;
CREATE VIEW waits AS
SELECT {_STARTED} AS started, e.started_at, e.name AS wait, e.duration_ms,
       e.attributes ->> 'page' AS page,
       e.attributes ->> 'finished' AS finished,
       e.attributes ->> 'hidden' AS hidden,
       e.device, e.session_id, e.view_id, l.version, l.app
FROM event e JOIN launch l ON l.id = e.launch_id WHERE e.kind = 'wait';

DROP VIEW IF EXISTS work;
CREATE VIEW work AS
SELECT {_STARTED} AS started, e.started_at, e.kind, e.name, e.duration_ms,
       e.attributes ->> 'listing' AS listing,
       e.attributes ->> 'error' AS error,
       e.id, e.parent_id, e.trace_id, e.session_id, e.view_id, e.device, e.attributes,
       l.version, l.app
FROM event e JOIN launch l ON l.id = e.launch_id
WHERE e.kind IN ('call', 'stage', 'run', 'job', 'work');
"""
