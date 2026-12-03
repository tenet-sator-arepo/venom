from venom_contracts.models import ReasoningFailure

RETRYABLE: frozenset[ReasoningFailure] = frozenset({"rate_limited", "unavailable", "timeout", "invalid_output"})


class ReasoningError(Exception):
    def __init__(self, reason: ReasoningFailure, detail: str, *, other_model: bool = False) -> None:
        super().__init__(detail)
        self.reason: ReasoningFailure = reason
        self.detail = detail
        self.other_model = other_model

    @property
    def retryable(self) -> bool:
        return self.other_model or self.reason in RETRYABLE
