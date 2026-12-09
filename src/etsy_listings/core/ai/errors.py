from __future__ import annotations

from collections.abc import Sequence


class SeoGenerationError(RuntimeError): ...


class ProviderUnavailableError(SeoGenerationError):
    """A fallback entry's T3 turn did not answer: the next entry is tried."""

    def __init__(self, provider: str, reason: str) -> None:
        self.provider = provider
        self.reason = reason
        super().__init__(f"{provider}: {reason}")


class ProviderCancelledError(SeoGenerationError):
    def __init__(self, provider: str) -> None:
        self.provider = provider
        super().__init__(f"{provider}: request was cancelled")


class SeoTryAgainError(SeoGenerationError): ...


class OutputValidationError(ValueError):
    """A provider's output could not become its task's result. Carries every
    reason, because the one repair call resends them all."""

    def __init__(self, *reasons: str) -> None:
        self.reasons: tuple[str, ...] = reasons
        super().__init__("; ".join(reasons))


class SeoDeadlineExceededError(SeoTryAgainError):
    """A step or run limit (ADR-0057) ran out before a validated result
    was produced. The message names the configured limit."""


class SeoAllProvidersUnavailableError(SeoTryAgainError):
    def __init__(self, reasons: Sequence[str]) -> None:
        self.reasons = tuple(reasons)
        detail = "; ".join(self.reasons) if self.reasons else "no provider was configured"
        super().__init__(f"no provider is available: {detail}")


class ProviderTimeoutError(SeoTryAgainError):
    """A provider's turn did not finish before its step deadline expired -- distinct
    from :class:`SeoDeadlineExceededError`, which is the orchestrator refusing to
    start another call once time is already up."""

    def __init__(self, provider: str) -> None:
        self.provider = provider
        super().__init__(f"{provider}: timed out before its step deadline")
