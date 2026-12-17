from __future__ import annotations

from collections.abc import Callable
from pathlib import Path
from typing import Any

import yaml
from pydantic import BaseModel, ValidationError

from etsy_listings.core.bounded_cache import BoundedCache
from etsy_listings.core.errors import UserFacingError
from etsy_listings.core.telemetry import tallied

_YAML_LOADER: type[Any] = getattr(yaml, "CSafeLoader", yaml.SafeLoader)
_MAX_CACHED_BYTES = 64 * 1024
_MODEL_CACHE: BoundedCache[
    tuple[type[BaseModel], tuple[tuple[str, Any], ...], bytes], BaseModel
] = BoundedCache(512)


def safe_load_yaml(stream: str | bytes) -> Any:
    return yaml.load(stream, Loader=_YAML_LOADER)


def compose_yaml(stream: str | bytes) -> yaml.Node | None:
    node: yaml.Node | None = yaml.compose(stream, Loader=_YAML_LOADER)
    return node


class ConfigLoadError(UserFacingError, ValueError):
    def __init__(self, path: Path, detail: str) -> None:
        self.path = path
        super().__init__(f"{path}: {detail}")


def _hashable_context(context: dict[str, Any]) -> tuple[tuple[str, Any], ...] | None:
    items = tuple(sorted(context.items()))
    try:
        hash(items)
    except TypeError:
        return None
    return items


def _parse_model[Model: BaseModel](
    model: type[Model], path: Path, data: bytes, context: dict[str, Any]
) -> Model:
    raw = parse_yaml(path, data.decode("utf-8")) or {}
    try:
        return model.model_validate(raw, context=context)
    except ValidationError as exc:
        raise format_validation_error(path, exc) from exc


def load_model[Model: BaseModel](
    model: type[Model],
    path: Path,
    *,
    context: dict[str, Any],
    read: Callable[[Path], bytes],
    missing: str,
) -> Model:
    if not path.is_file():
        raise ConfigLoadError(path, missing)
    data = read(path)
    context_key = _hashable_context(context) if len(data) <= _MAX_CACHED_BYTES else None
    if context_key is None:
        return _parse_model(model, path, data, context)
    cached = _MODEL_CACHE.get_or_compute(
        (model, context_key, data),
        lambda: _parse_model(model, path, data, context),
    )
    # Deep copy: validated models can hold mutable lists or dicts.
    return cached.model_copy(deep=True)  # type: ignore[return-value]  # -- cache key includes the exact model type


@tallied("yaml")
def parse_yaml(path: Path, text: str) -> Any:
    try:
        return safe_load_yaml(text)
    except yaml.YAMLError as exc:
        raise ConfigLoadError(path, f"not valid YAML: {exc}") from exc


def format_validation_error(path: Path, exc: ValidationError) -> ConfigLoadError:
    lines = []
    for error in exc.errors():
        loc = ".".join(str(part) for part in error["loc"])
        lines.append(f"  {loc}: {error['msg']}")
    return ConfigLoadError(path, "invalid configuration:\n" + "\n".join(lines))
