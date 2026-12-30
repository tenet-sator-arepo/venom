import json

import pytest
from pydantic import BaseModel, ValidationError

from venom_contracts.models import Blueprint, Craft, NextMove
from venom_reasoning.reasoner import completed

STEP: dict[str, object] = {"say": "Working", "actions": []}
KEY = {"key": "stripe secret-key", "name": "Stripe", "why": "To pay", "page": "dashboard.stripe.com/apikeys", "steps": [{"say": "Sign in"}]}
PLAN: dict[str, object] = {"kind": "build", "name": "n" * 150, "stack": "TypeScript", "run": "pnpm start", "facts": [{"says": "s" * 400, "source": "job", "quote": "q"}] * 80, "parts": [{"name": "Core", "result": "Works", "pieces": [{"name": "Setup", "task": "t" * 1500, "proof": "Tests", "needs": ["stripe secret-key"]}]}], "needs": [KEY]}


def craft(**more: object) -> Craft:
    return kept(Craft, {**STEP, **more})


def kept[Shape: BaseModel](shape: type[Shape], value: object) -> Shape:
    read = completed(json.dumps(value), shape)
    assert isinstance(read, shape)
    return read


def test_keeps_a_whole_file_when_only_a_sentence_ran_long() -> None:
    read = craft(say="s" * 500, actions=[{"kind": "write", "path": "a.ts", "content": "x" * 50_000}, {"kind": "read", "path": "a.ts"}, {"kind": "run", "command": "pnpm test"}, {"kind": "run", "command": "pnpm build", "seconds": 4000}], done="", thought="hm")
    assert len(read.say) == 300
    assert read.done is None
    dumped = [action.model_dump() for action in read.actions]
    assert len(str(dumped[0]["content"])) == 50_000
    assert [dumped[1]["line"], dumped[2]["seconds"], dumped[3]["seconds"]] == [1, 120, 900]


def test_does_not_call_a_piece_done_when_actions_were_left_out() -> None:
    read = craft(actions=[{"kind": "read", "path": "a", "line": 1}] * 20, done="All works")
    assert len(read.actions) == 12
    assert read.done is None


def test_never_shortens_code_or_a_command() -> None:
    for action in ({"kind": "write", "path": "a", "content": "x" * 60_001}, {"kind": "run", "command": "x" * 6001, "seconds": 5}):
        with pytest.raises(ValidationError):
            craft(actions=[action])


def test_reads_a_verdict_and_a_plan_with_small_slips() -> None:
    verdict = craft(verdict={"passed": False, "found": "f" * 3000}).verdict
    assert verdict is not None and verdict.fixes == [] and not verdict.passed
    plan = kept(Blueprint, PLAN)
    assert len(plan.facts) == 60
    assert plan.remains == []
    assert plan.needs[0].page == "https://dashboard.stripe.com/apikeys"
    assert plan.model_dump()["needs"][0]["key"] == "STRIPE_SECRET_KEY"
    assert plan.model_dump()["parts"][0]["pieces"][0]["needs"] == ["STRIPE_SECRET_KEY"]
    assert plan.needs[0].steps[0].personal


def test_reads_an_answer_that_was_closed_too_early_in_the_middle() -> None:
    text = '{"seen": "The studio.", "next": {"kind": "move", "intent": "Close it", "effects": [], "move": {"name": "key", "key": "escape"}, "finish": null}}, "on": 2, "steps": ["Close it", "Go on"]}'
    read = completed(text, NextMove)
    assert isinstance(read, NextMove)
    chosen = read.model_dump()
    assert [chosen["on"], chosen["steps"], chosen["next"]["move"]["key"]] == [2, ["Close it", "Go on"], "escape"]


def test_reads_a_shortcut_that_was_written_as_a_single_key() -> None:
    chosen = kept(NextMove, {"seen": "The studio.", "next": {"kind": "move", "intent": "Save", "effects": [], "move": {"name": "key", "key": "ctrl+s"}}}).next.model_dump()
    assert chosen["move"] == {"name": "shortcut", "keys": "ctrl+s", "times": 1}


def test_reads_a_click_that_holds_the_look_ahead_in_the_wrong_place() -> None:
    click: dict[str, object] = {"name": "click", "mark": 48, "point": None, "double": False, "then": []}
    chosen = kept(NextMove, {"seen": "The project list.", "next": {"kind": "move", "intent": "Open the project", "effects": [], "move": click, "finish": None}}).next.model_dump()
    assert chosen["move"]["mark"] == 48
    assert chosen["then"] == []


def test_reads_a_move_with_a_step_too_many_or_a_broken_look_ahead() -> None:
    press: dict[str, object] = {"kind": "move", "intent": "Press Enter", "effects": [], "move": {"name": "key", "key": "enter"}, "finish": "All done", "then": []}
    read = kept(NextMove, {"seen": "A studio.", "steps": ["One", "Two", "Three", "Four", "Five", "Six", "Seven"], "on": 1, "next": press})
    assert read.steps is not None and len(read.steps) == 6
    loose: dict[str, object] = {"intent": "Type"}
    unknown: dict[str, object] = {"intent": "Press", "effects": [], "name": "key", "key": "ctrl+shift+q"}
    ahead: list[object] = [loose, [unknown]]
    for plan in ahead:
        chosen = kept(NextMove, {"seen": "A studio.", "next": {**press, "then": plan}}).next.model_dump()
        assert [chosen["then"], chosen["finish"]] == [[], None]
        assert chosen["move"]["key"] == "enter"
