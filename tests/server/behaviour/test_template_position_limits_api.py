"""Admin > Settings > Template rendering over HTTP (template positions PR 5).

The limits save through the settings PATCH like every other key: validated as
a whole ``Settings``, revision-checked, and written as splices that keep the
seller's source (ADR-0055). The impact read answers the confirmation's
question before anything is written: which saved positions the candidate
limits would block, and which Marigold templates would need inference.
"""

from fastapi.testclient import TestClient

from etsy_listings.core.render.positions import Pose, compose
from etsy_listings.core.workspace.template_state import template_state
from etsy_listings.core.workspace.workspace import Workspace

from tests.support.builders import FIXTURE_LISTING, edit_listing

TEMPLATE = "flat-lay-01"
SETTINGS = "/api/admin/settings"
IMPACT = "/api/admin/settings/template-positions/impact"
DEFAULTS = {"scale": {"min": 0.8, "max": 1.1}, "offset": 0.1, "rotation": 15}


def limits(*, smallest=0.8, largest=1.1, offset=0.1, rotation=15) -> dict[str, object]:
    return {"scale": {"min": smallest, "max": largest}, "offset": offset, "rotation": rotation}


def position_listing(workspace: Workspace, pose: Pose) -> None:
    box = compose(template_state(workspace, TEMPLATE).require().bounding_box, pose)
    edit_listing(
        workspace.root,
        template_positions={TEMPLATE: {"bounding_box": [point.model_dump() for point in box]}},
    )


def save(client: TestClient, positions: dict[str, object]):
    revision = client.get(SETTINGS).json()["revision"]
    return client.patch(
        SETTINGS, json={"template_positions": positions}, headers={"If-Match": revision}
    )


def test_an_unknown_limit_is_refused_naming_its_key(
    client: TestClient, workspace: Workspace
) -> None:
    """The ranges themselves are `Settings`' (core ``test_position_limits.py``)."""
    refused = save(client, {**DEFAULTS, "skew": 2})

    assert refused.status_code == 422
    assert "template_positions.skew" in refused.json()["field_errors"]
    assert not workspace.settings_file().exists()


def test_impact_names_listings_the_candidate_limits_would_block(
    client: TestClient, workspace: Workspace
) -> None:
    position_listing(workspace, Pose(scale=1.08, rotation=12))

    assert client.post(IMPACT, json={"limits": DEFAULTS}).json() == {
        "outside": [],
        "templates_needing_inference": [],
    }
    narrowed = client.post(IMPACT, json={"limits": limits(largest=1.05, rotation=10)})

    assert narrowed.status_code == 200
    assert narrowed.json() == {
        "outside": [{"listing": FIXTURE_LISTING, "positions": [f"template_positions.{TEMPLATE}"]}],
        "templates_needing_inference": [],
    }
    assert not workspace.settings_file().exists()


def test_impact_ignores_problems_the_limits_do_not_cause(
    client: TestClient, workspace: Workspace
) -> None:
    """A position the listing must fix anyway (here: a template no longer in
    ``media``) is not something new limits would block."""
    position_listing(workspace, Pose(scale=1.08))
    edit_listing(workspace.root, media=[])

    impact = client.post(IMPACT, json={"limits": limits(largest=1.0)})

    assert impact.json()["outside"] == []


def test_impact_refuses_limits_the_save_would_refuse(client: TestClient) -> None:
    refused = client.post(IMPACT, json={"limits": limits(smallest=1.2)})

    assert refused.status_code == 422


def test_impact_names_the_placement_of_a_multiple_template(
    client: TestClient, workspace: Workspace
) -> None:
    chart = template_state(workspace, "colour-chart-01").require()
    boxes = {placement.id: placement.bounding_box for placement in chart.placements}
    edit_listing(
        workspace.root,
        media=[{"template": "colour-chart-01"}],
        template_positions={
            "colour-chart-01": {
                "placements": {
                    pid: {
                        "bounding_box": [
                            point.model_dump() for point in compose(box, Pose(rotation=rotation))
                        ]
                    }
                    for (pid, box), rotation in zip(boxes.items(), (5, 14), strict=True)
                }
            }
        },
    )

    impact = client.post(IMPACT, json={"limits": limits(rotation=10)})

    assert impact.json()["outside"] == [
        {
            "listing": FIXTURE_LISTING,
            "positions": ["template_positions.colour-chart-01.placements.fixture-placement-2"],
        }
    ]
