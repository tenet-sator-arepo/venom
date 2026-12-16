import json
from collections.abc import Callable
from dataclasses import dataclass
from typing import cast

from pydantic import ValidationError

from venom_contracts.models import MakeMove, NextMove

INSIDE_NEXT = 2


@dataclass(slots=True)
class Draft:
    text: str = ""
    acted: bool = False


class Opening:
    def __init__(self, *, ruled: bool) -> None:
        self._ruled = ruled
        self._at = 0
        self._depth = 0
        self._quoted = False
        self._escaped = False

    def read(self, text: str) -> NextMove | None:
        if len(text) < self._at:
            self.__init__(ruled=self._ruled)
        while self._at < len(text):
            letter = text[self._at]
            self._at += 1
            if self._quoted:
                self._quoted, self._escaped = self._escaped or letter != '"', letter == "\\" and not self._escaped
            elif letter == '"':
                self._quoted = True
            elif letter in "{[":
                self._depth += 1
            elif letter in "}]":
                self._depth -= 1
            elif letter == "," and self._depth == INSIDE_NEXT and (found := self._move(text[: self._at - 1])) is not None:
                return found
        return None

    def _move(self, text: str) -> NextMove | None:
        try:
            answer: object = json.loads(text + "}}")
        except ValueError:
            return None
        chosen = cast(dict[str, object], answer).get("next")
        if not isinstance(chosen, dict):
            return None
        known = cast(dict[str, object], chosen)
        if known.get("kind") != "move" or not {"move", "effects"} <= known.keys() or (self._ruled and "rule" not in known):
            return None
        try:
            found = NextMove.model_validate_json(json.dumps(answer))
        except ValidationError:
            return None
        return found if isinstance(found.next, MakeMove) else None


type Begun = Callable[[NextMove], None]
