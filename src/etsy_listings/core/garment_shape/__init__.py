"""A garment's shape: its Etsy facts for a custom listing (category, variation properties,
attributes, SKU, stock) and its listing cells, written to Etsy as offerings and read back from
a receipt.

Imported module by module: ``facts`` is pure, so ``config`` may read it; ``offerings`` and
``cells`` reach the Etsy and Printify clients and the workspace."""

__all__: list[str] = []
