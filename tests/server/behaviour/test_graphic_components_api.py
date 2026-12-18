"""``/api/graphic-components``: the shop's graphic components, their usages, and deleting one
in use by first saving the layer files the client rewrote (technical design, *API*; spec,
*Graphic components*). Real files in the fixture workspace."""

from __future__ import annotations

from pathlib import Path
from typing import Any

import pytest
import yaml
from fastapi.testclient import TestClient

LISTING = "take-a-hike"
ENTRIES = ("flat-lay-01-black", "flat-lay-01-ivory")
BADGE = {
    "name": "Round badge",
    "size": [520, 520],
    "variables": {"top": {"label": "Top line", "kind": "text", "default": "Made for"}},
    "elements": [{"id": "top", "type": "text", "text": "{var.top}", "x": 260, "y": 120}],
}


def copy_of(component: str, layer_id: str = "inst_1") -> dict[str, Any]:
    return {"id": layer_id, "type": "component", "component": component, "x": 900, "y": 900}


def detached(layer_id: str = "inst_1") -> dict[str, Any]:
    """What ``ops.deleteComponent`` leaves: the copy's parts as a group of plain elements."""
    return {"id": f"{layer_id}_top", "type": "text", "text": "Made for", "groupId": "g_1"}


@pytest.fixture
def components_dir(workspace_root: Path) -> Path:
    path = workspace_root / "graphic-components"
    path.mkdir()
    (path / "round-badge.yaml").write_text(yaml.safe_dump(BADGE, sort_keys=False), "utf-8")
    return path


def _layers_url(entry: str) -> str:
    return f"/api/listings/{LISTING}/layers/{entry}"


def _use(client: TestClient, entry: str, *layers: dict[str, Any]) -> str:
    response = client.put(_layers_url(entry), json={"layers": list(layers), "version": "absent"})
    assert response.status_code == 200, response.text
    version: str = response.json()["version"]
    return version


class TestLibrary:
    def test_lists_each_component_with_its_variable_and_usage_counts(
        self, client: TestClient, components_dir: Path
    ) -> None:
        _use(client, ENTRIES[0], copy_of("round-badge"), copy_of("round-badge", "inst_2"))
        _use(client, ENTRIES[1], copy_of("round-badge"))

        [summary] = client.get("/api/graphic-components").json()

        assert summary["component"]["id"] == "round-badge"
        assert summary["component"]["variables"] == [
            {"name": "top", "label": "Top line", "kind": "text", "default": "Made for"}
        ]
        assert (summary["variable_count"], summary["usage_count"]) == (1, 2)

    def test_usage_can_be_left_out(self, client: TestClient, components_dir: Path) -> None:
        _use(client, ENTRIES[0], copy_of("round-badge"))

        [summary] = client.get("/api/graphic-components", params={"include_usage": "false"}).json()

        assert (summary["component"]["id"], summary["usage_count"]) == ("round-badge", 0)

    def test_no_folder_means_no_components(self, client: TestClient) -> None:
        assert client.get("/api/graphic-components").json() == []

    def test_new_components_are_numbered_800_by_600_and_empty(
        self, client: TestClient, components_dir: Path
    ) -> None:
        first = client.post("/api/graphic-components").json()
        second = client.post("/api/graphic-components").json()

        assert first["component"] == {
            "id": "new-component-1",
            "name": "New component 1",
            "size": [800, 600],
            "variables": [],
            "elements": [],
        }
        assert second["component"]["name"] == "New component 2"
        assert (components_dir / "new-component-2.yaml").is_file()

    def test_a_component_reads_and_saves_with_a_version(
        self, client: TestClient, components_dir: Path
    ) -> None:
        read = client.get("/api/graphic-components/round-badge").json()
        renamed = {**read["component"], "name": "Big badge"}

        saved = client.put(
            "/api/graphic-components/round-badge",
            json={"component": renamed, "version": read["version"]},
        )
        stale = client.put(
            "/api/graphic-components/round-badge",
            json={"component": renamed, "version": read["version"]},
        )

        assert saved.status_code == 200
        assert saved.json()["component"]["name"] == "Big badge"
        assert stale.status_code == 412
        on_disk = yaml.safe_load((components_dir / "round-badge.yaml").read_text("utf-8"))
        assert on_disk["name"] == "Big badge"
        assert on_disk["variables"] == BADGE["variables"]

    def test_a_new_order_of_variables_is_saved(
        self, client: TestClient, components_dir: Path
    ) -> None:
        path = components_dir / "round-badge.yaml"
        path.write_bytes(
            b"name: Badge # ours\nsize: [520, 520]\nvariables:\n"
            b"  top: {label: Top, kind: text, default: A} # first\n"
            b"  icon: {label: Icon, kind: text, default: B}\n"
            b"elements: [] # none yet\n"
        )
        read = client.get("/api/graphic-components/round-badge").json()
        top, icon = read["component"]["variables"]

        def save(variables: list[dict[str, Any]], version: str) -> str:
            response = client.put(
                "/api/graphic-components/round-badge",
                json={"component": {**read["component"], "variables": variables}}
                | {"version": version},
            )
            assert response.status_code == 200, response.text
            return str(response.json()["version"])

        version = save([{**top, "default": "C"}, icon], read["version"])
        assert b"default: C} # first\n" in path.read_bytes()

        save([icon, {**top, "name": "new"}, top], version)

        found = client.get("/api/graphic-components/round-badge").json()["component"]
        assert [v["name"] for v in found["variables"]] == ["icon", "new", "top"]
        text = path.read_text("utf-8")
        assert text.startswith("name: Badge # ours\nsize: [520, 520]\nvariables:\n")
        assert text.endswith("elements: [] # none yet\n")

    def test_an_unknown_component_is_a_404(self, client: TestClient, components_dir: Path) -> None:
        assert client.get("/api/graphic-components/nope").status_code == 404

    def test_usages_name_each_image_once(self, client: TestClient, components_dir: Path) -> None:
        _use(client, ENTRIES[1], copy_of("round-badge"), copy_of("round-badge", "inst_2"))

        usages = client.get("/api/graphic-components/round-badge/usages").json()

        assert usages == [{"listing": LISTING, "entry": ENTRIES[1]}]


class TestDelete:
    def _delete(self, client: TestClient, files: list[dict[str, Any]]) -> Any:
        return client.post("/api/graphic-components/round-badge/delete", json={"files": files})

    def test_an_unused_component_is_deleted(self, client: TestClient, components_dir: Path) -> None:
        response = self._delete(client, [])

        assert response.status_code == 204
        assert not (components_dir / "round-badge.yaml").exists()

    def test_a_component_in_use_is_deleted_after_the_rewritten_files_are_saved(
        self, client: TestClient, components_dir: Path
    ) -> None:
        versions = [_use(client, entry, copy_of("round-badge")) for entry in ENTRIES]

        response = self._delete(
            client,
            [
                {"listing": LISTING, "entry": entry, "layers": [detached()], "version": version}
                for entry, version in zip(ENTRIES, versions, strict=True)
            ],
        )

        assert response.status_code == 204
        assert not (components_dir / "round-badge.yaml").exists()
        for entry in ENTRIES:
            assert client.get(_layers_url(entry)).json()["layers"] == [detached()]

    def test_a_stale_version_refuses_the_whole_delete(
        self, client: TestClient, components_dir: Path
    ) -> None:
        first, second = (_use(client, entry, copy_of("round-badge")) for entry in ENTRIES)
        client.put(
            _layers_url(ENTRIES[1]),
            json={"layers": [copy_of("round-badge", "inst_9")], "version": second},
        )

        response = self._delete(
            client,
            [
                {"listing": LISTING, "entry": ENTRIES[0], "layers": [detached()], "version": first},
                {
                    "listing": LISTING,
                    "entry": ENTRIES[1],
                    "layers": [detached()],
                    "version": second,
                },
            ],
        )

        assert response.status_code == 412
        assert (components_dir / "round-badge.yaml").exists()
        assert client.get(_layers_url(ENTRIES[0])).json()["layers"] == [copy_of("round-badge")]

    def test_an_image_the_client_left_out_refuses_the_delete(
        self, client: TestClient, components_dir: Path
    ) -> None:
        """A copy added since the client asked for the usages would lose its component."""
        _use(client, ENTRIES[0], copy_of("round-badge"))

        response = self._delete(client, [])

        assert response.status_code == 409
        assert (components_dir / "round-badge.yaml").exists()

    def test_a_rewritten_file_still_using_the_component_is_refused(
        self, client: TestClient, components_dir: Path
    ) -> None:
        version = _use(client, ENTRIES[0], copy_of("round-badge"))

        response = self._delete(
            client,
            [
                {
                    "listing": LISTING,
                    "entry": ENTRIES[0],
                    "layers": [copy_of("round-badge")],
                    "version": version,
                }
            ],
        )

        assert response.status_code == 422
        assert (components_dir / "round-badge.yaml").exists()

    def test_an_unreadable_layer_file_that_may_use_it_is_a_422_naming_the_image(
        self, client: TestClient, components_dir: Path
    ) -> None:
        _use(client, ENTRIES[0], copy_of("round-badge"))
        path = components_dir.parent / "listings" / LISTING / "layers" / f"{ENTRIES[0]}.yaml"
        path.write_bytes(b"layers: [{component: round-badge\n")

        response = self._delete(client, [])

        assert response.status_code == 422
        assert f"{LISTING} image {ENTRIES[0]}" in response.json()["detail"]
        assert (components_dir / "round-badge.yaml").exists()
