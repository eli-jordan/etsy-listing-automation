"""Admin → Custom designs → Design agent: Set up the run's own T3 project, then Ready. Real
runs only; run it before the other real journeys that start a design run.

    verify.py journey .claude/skills/verify-etsy-listings/journeys/real_t3_setup.py
"""

from __future__ import annotations

import json
import re
from typing import Any

import real_steps


def run(j: Any) -> None:
    real_steps.require_real(j)
    page = j.page
    j.goto("/admin?section=custom")
    page.get_by_role("tab", name=re.compile("^Design agent")).click()
    status = page.get_by_role("status").filter(has_text=re.compile("Ready|Needs setup"))
    status.wait_for()
    j.note(f"T3 project {j.state.t3_project}: {status.inner_text()}")
    j.check("Needs setup" in status.inner_text(), "launch left the project for Set up")
    j.snap("01-needs-setup")
    j.shot("01-needs-setup")
    page.get_by_role("button", name="Set up").click()
    page.get_by_role("status").filter(has_text="Ready").wait_for(timeout=120_000)
    j.snap("02-ready")
    j.shot("02-ready")
    env = json.loads((j.workspace / ".claude" / "settings.json").read_bytes())["env"]
    j.check("ETSY_LISTINGS_SERVER" not in env, "no server pinned: each brief names the run's app")
    agents = (j.workspace / "AGENTS.md").read_text(encoding="utf-8")
    j.check("Each run's brief names REPO" in agents, "AGENTS.md explains how runs find the repo")
    claude = (j.workspace / "CLAUDE.md").read_text(encoding="utf-8")
    j.check("@AGENTS.md" in claude.splitlines(), "CLAUDE.md imports AGENTS.md")
    j.check(env.get("ETSY_API_WORKSPACE") == str(j.workspace), "the run's Kie key folder kept")
    j.check((j.workspace / ".claude" / "skills").exists(), "the custom-order-design skill linked")
