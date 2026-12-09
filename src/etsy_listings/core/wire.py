"""The config a core model takes when the HTTP API serves it as it is."""

from __future__ import annotations

from pydantic import ConfigDict

WIRE = ConfigDict(use_attribute_docstrings=True, json_schema_serialization_defaults_required=True)
"""Attribute docstrings become OpenAPI descriptions, and a field with a default is still
always sent, so the generated TypeScript type marks it required."""
