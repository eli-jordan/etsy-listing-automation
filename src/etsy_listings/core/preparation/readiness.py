from dataclasses import dataclass

from etsy_listings.core.errors import UserFacingError
from etsy_listings.core.preparation.artifacts import (
    ArtifactError,
    Artifacts,
    IncompatibleDimensionsError,
    PreparationInputs,
    Readiness,
    ReadinessReason,
)
from etsy_listings.core.render.config import (
    AnyTemplate,
    ColourMatrixTemplate,
    MultipleTemplate,
    PhotoWarpRenderer,
)
from etsy_listings.core.workspace.calibration import CalibrationStore, MaskPhotoMismatchError
from etsy_listings.core.workspace.file_version import image_size
from etsy_listings.core.workspace.template_state import template_state
from etsy_listings.core.workspace.workspace import Workspace

__all__ = [
    "NOT_REQUIRED",
    "Readiness",
    "ReadinessReason",
    "SavedPreparationFacts",
    "maps_required",
    "saved_preparation_facts",
    "template_readiness",
]

NOT_REQUIRED = Readiness("not_required")


@dataclass(frozen=True)
class SavedPreparationFacts:
    maps: Readiness
    prepared_engine: str | None = None


def maps_required(config: AnyTemplate) -> bool:
    return not isinstance(config.renderer, PhotoWarpRenderer)


def template_readiness(workspace: Workspace, name: str, config: AnyTemplate) -> Readiness:
    return saved_preparation_facts(workspace, name).maps if maps_required(config) else NOT_REQUIRED


def saved_preparation_facts(workspace: Workspace, name: str) -> SavedPreparationFacts:
    with CalibrationStore(workspace).lock(name):
        try:
            return _saved_facts(workspace, name)
        except (UserFacingError, ValueError, OSError) as exc:
            return SavedPreparationFacts(Readiness("out_of_date", _failure_reason(exc), str(exc)))


def _saved_facts(workspace: Workspace, name: str) -> SavedPreparationFacts:
    config = template_state(workspace, name).require()
    if not maps_required(config):
        return SavedPreparationFacts(NOT_REQUIRED)
    if isinstance(config, MultipleTemplate) and not config.placements:
        return SavedPreparationFacts(
            Readiness(
                "needs_preparation",
                "missing_placements",
                "Add a placement before preparing the template",
            )
        )
    artifacts = Artifacts(workspace)
    inputs = artifacts.saved_inputs(name)
    maps, prepared_engine = _map_readiness(artifacts, name, inputs)
    # Every colour shares the main photo's maps, so every colour photo must match its size.
    if isinstance(config, ColourMatrixTemplate) and _any_photo_differs(workspace, name, inputs):
        return SavedPreparationFacts(
            Readiness(
                "out_of_date",
                IncompatibleDimensionsError.reason,
                "Shared colour photo dimensions differ from the main photo. "
                "Use matching photos or separate templates.",
            )
        )
    return SavedPreparationFacts(maps, prepared_engine)


def _map_readiness(
    artifacts: Artifacts, name: str, inputs: PreparationInputs
) -> tuple[Readiness, str | None]:
    try:
        manifest = artifacts.inspect(name, inputs)
    except ArtifactError:
        return artifacts.readiness(name, inputs), None
    return (
        Readiness("ready", content_digest=manifest.content_digest),
        manifest.provenance.engine_version,
    )


def check_colour_photo_sizes(
    workspace: Workspace, name: str, config: AnyTemplate, inputs: PreparationInputs
) -> None:
    """Raises :class:`IncompatibleDimensionsError` when a colour photo's size differs from the
    main photo's."""
    if isinstance(config, ColourMatrixTemplate) and _any_photo_differs(workspace, name, inputs):
        raise IncompatibleDimensionsError(
            "Shared colour photo dimensions differ from the main photo. "
            "Use matching photos or separate templates."
        )


def _any_photo_differs(workspace: Workspace, name: str, inputs: PreparationInputs) -> bool:
    expected = (inputs.photo.width, inputs.photo.height)
    return any(image_size(photo) != expected for photo in workspace.template_photos(name))


def _failure_reason(exc: Exception) -> ReadinessReason:
    if isinstance(exc, ArtifactError):
        return exc.reason
    if isinstance(exc, MaskPhotoMismatchError):
        return "photo_changed"
    return ArtifactError.reason
