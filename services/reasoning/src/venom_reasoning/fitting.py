import json
import re
from typing import cast

from pydantic import BaseModel, ValidationError

EXACT = frozenset({"content", "find", "replace", "command", "path", "goal", "at"})
FILLED: dict[str, object] = {"line": 1, "seconds": 120, "fixes": [], "facts": [], "needs": [], "remains": [], "ideas": [], "drop": [], "actions": [], "personal": True}
ROUNDS = 6

type Place = tuple[int | str, ...]


def fit(value: object, shape: type[BaseModel]) -> BaseModel | None:
    for _ in range(ROUNDS):
        try:
            return shape.model_validate_json(json.dumps(value))
        except ValidationError as error:
            faults = error.errors()
        if not all(mended(value, fault["type"], fault["loc"], fault.get("ctx", {})) for fault in faults):
            return None
    return None


def mended(value: object, kind: str, place: Place, limits: dict[str, object]) -> bool:
    found = holder(value, place)
    if found is None:
        return False
    node, name = found
    exact = name in EXACT
    held = node[cast(int, name)] if isinstance(node, list) else node.get(cast(str, name))
    fresh: object
    if kind == "string_too_long" and isinstance(held, str) and not exact:
        fresh = held[: int(cast(int, limits["max_length"])) - 1].rstrip() + "…"
    elif kind == "too_long" and isinstance(held, list):
        fresh = cast(list[object], held)[: int(cast(int, limits["max_length"]))]
        if name == "actions" and isinstance(node, dict):
            node["done"] = None
    elif kind in {"missing", "int_type", "list_type", "bool_type"} and held is None and name in FILLED:
        fresh = FILLED[name]
    elif kind == "less_than_equal" and name == "seconds":
        fresh = limits["le"]
    elif kind == "string_too_short" and name == "done":
        fresh = None
    elif kind == "string_pattern_mismatch" and isinstance(held, str) and name == "page":
        fresh = "https://" + re.sub(r"^[a-z]+://", "", held.strip(), flags=re.IGNORECASE)
    elif kind == "string_pattern_mismatch" and isinstance(held, str) and not exact:
        fresh = re.sub(r"[^A-Z0-9]+", "_", held.upper()).strip("_")
    elif kind == "extra_forbidden" and isinstance(node, dict):
        node.pop(cast(str, name), None)
        return True
    else:
        return False
    if fresh == held:
        return False
    if isinstance(node, list):
        node[cast(int, name)] = fresh
    else:
        node[cast(str, name)] = fresh
    return True


def holder(value: object, place: Place) -> tuple[dict[str, object] | list[object], int | str] | None:
    if not place:
        return None
    here = value
    for step in place[:-1]:
        if isinstance(here, dict) and step in here:
            here = cast(dict[str, object], here)[cast(str, step)]
        elif isinstance(here, list) and isinstance(step, int) and step < len(cast(list[object], here)):
            here = cast(list[object], here)[step]
    last = place[-1]
    if isinstance(here, dict) and isinstance(last, str):
        return cast(dict[str, object], here), last
    if isinstance(here, list) and isinstance(last, int) and last < len(cast(list[object], here)):
        return cast(list[object], here), last
    return None
