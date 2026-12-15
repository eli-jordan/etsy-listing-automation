"""A scene's hash, and the stage's input hash over a gallery, built by hand rather than through a
workspace and the render stage's `desired()`. Every lockfile records them."""

from __future__ import annotations

from dataclasses import replace
from pathlib import Path
from typing import Any

from etsy_listings.core.engine.stages.render import (
    PhotoWarpRender,
    PreparedRender,
    RenderDesired,
    RenderStage,
    ResolvedLayer,
    SceneWork,
)
from etsy_listings.core.render.config import MarigoldAppearance, Point, RenderConfig

from tests.support.marigold import preparation_inputs

SQUARE_BOX = (
    Point(x=0.0, y=0.0),
    Point(x=100.0, y=0.0),
    Point(x=100.0, y=100.0),
    Point(x=0.0, y=100.0),
)

CFG = RenderConfig(bounding_box=SQUARE_BOX)


def _work(
    *,
    template: str,
    colour: str | None,
    design_hash: str = "sha256:aaa",
    template_hash: str = "sha256:ttt",
    base_hash: str = "sha256:bbb",
    cfg: RenderConfig = CFG,
) -> SceneWork:
    key = f"{template}/{colour}" if colour is not None else template
    layer = ResolvedLayer(
        colour=colour,
        design=Path("designs/design.png"),
        design_hash=design_hash,
        bounding_box=SQUARE_BOX,
    )
    return SceneWork(
        key=key,
        template=template,
        colour=colour,
        kind="colour-matrix" if colour is not None else "single",
        config_file=Path(f"mockup-templates/{template}/template.yaml"),
        base_image=Path(f"mockup-templates/{template}/{colour or 'scene'}.png"),
        map_key=colour or template,
        layers=(layer,),
        output=Path(f".cache/renders/listing/{template}/{colour or 'scene'}.png"),
        render=PhotoWarpRender(configs=(cfg,)),
        template_hash=template_hash,
        base_hash=base_hash,
    )


def _desired(*works: SceneWork) -> RenderDesired:
    return RenderDesired(listing="listing", root=Path("/workspace"), works=works)


def test_a_scene_hash_covers_each_of_its_own_inputs() -> None:
    def black(**inputs: Any) -> str:
        return _work(template="flat-lay-01", colour="black", **inputs).current_hash

    faded = RenderConfig(
        bounding_box=SQUARE_BOX, shade=CFG.shade.model_copy(update={"opacity": 0.9})
    )

    hashes = [
        black(),
        black(design_hash="sha256:new"),
        black(template_hash="sha256:new"),
        black(base_hash="sha256:new"),
        black(cfg=faded),
    ]

    assert black() == hashes[0]
    assert len(set(hashes)) == len(hashes)


def test_photo_warp_recipe_and_hashes_are_pinned() -> None:
    """Values ``main`` produced before the scene renderer became a tagged
    variant. ``recipe()`` is every lockfile's ``scene_config``: drift here
    makes every listing plan a re-render, so these are never recomputed."""
    work = _work(template="flat-lay-01", colour="black")

    assert work.recipe() == {
        "template": "flat-lay-01",
        "kind": "colour-matrix",
        "layers": [
            {
                "colour": "black",
                "design_hash": "sha256:aaa",
                "render_config": (
                    '{"bounding_box":[{"x":0.0,"y":0.0},{"x":100.0,"y":0.0},'
                    '{"x":100.0,"y":100.0},{"x":0.0,"y":100.0}],'
                    '"displace":{"enabled":false,"strength":0.0},'
                    '"shade":{"blend":"soft-light","enabled":true,"opacity":0.6}}'
                ),
            }
        ],
    }
    assert work.current_hash == (
        "sha256:3a463d2467d2bb6046218d0948607692d62ce6b9a64831c86d6890d8b39c8c33"
    )
    assert RenderStage().review_hash(_desired(work)) == (
        "sha256:b71a417e128495b972cf4aa6d745c2f5665da7fdfa32891e9cb22aeb3947409b"
    )


def _prepared() -> SceneWork:
    work = _work(
        template="shirt",
        colour=None,
        design_hash="sha256:ccc",
        template_hash="sha256:sss",
        base_hash="sha256:base",
    )
    return replace(
        work,
        layers=(replace(work.layers[0], placement_id="left"),),
        render=PreparedRender(
            inputs=preparation_inputs(),
            appearance=MarigoldAppearance(print_shine=0.5),
            identity="sha256:prepared",
            map_content="m" * 64,
        ),
    )


def test_prepared_recipe_and_mixed_gallery_hashes_are_pinned() -> None:
    """A prepared scene hashes as its pixel identity, and one prepared scene
    switches the whole gallery's input hash to per-scene identities -- values
    pinned from ``main`` before the scene renderer became a tagged variant."""
    photo_warp = _work(template="flat-lay-01", colour="black")
    prepared = _prepared()

    assert prepared.recipe() == {
        "template": "shirt",
        "kind": "single",
        "renderer": "marigold",
        "map_content": "m" * 64,
        "appearance": {
            "lighting_source": "estimated",
            "lighting_strength": 1.0,
            "fabric_texture": 0.25,
            "print_shine": 0.5,
        },
        "layers": [{"placement_id": "left", "design_hash": "sha256:ccc", "colour": None}],
    }
    assert prepared.current_hash == "sha256:prepared"
    assert photo_warp.current_hash == (
        "sha256:3a463d2467d2bb6046218d0948607692d62ce6b9a64831c86d6890d8b39c8c33"
    )
    assert RenderStage().review_hash(_desired(photo_warp, prepared)) == (
        "sha256:333858fd0b66b639b1865ee516b659f51594514446ed1c103420d10937edfc74"
    )
