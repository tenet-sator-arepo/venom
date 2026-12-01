from uuid import UUID

import pytest

from venom_contracts.engines import get_engine
from venom_contracts.models import TaughtHowTo, TaughtLine, TaughtStep, TeachDone, TeachFailed, TeachRequest
from venom_orchestrator.engines import EngineCatalogue
from venom_orchestrator.teach import Teacher
from venom_reasoning.reasoner import Limits, Reasoner
from venom_reasoning.testing import ScriptedProvider, structured

pytestmark = pytest.mark.anyio

PRIMARY, FALLBACK = get_engine("titan").models[:2]

SUM = TaughtHowTo(
    name="Sum in Calculator",
    app="Calculator",
    steps=[
        TaughtStep(kind="open", label="Calculator", said="Open Calculator"),
        TaughtStep(kind="type", label="Type 25*4", said="Type 25*4 and press Enter"),
    ],
    question=None,
)


def asked(*said: tuple[str, str], draft: TaughtHowTo | None = None) -> TeachRequest:
    return TeachRequest(
        request_id=UUID("0199d2a0-7c1e-7a3b-9f2d-1a2b3c4d5e01"),
        account_id=UUID("0199d2a0-7c1e-7a3b-9f2d-1a2b3c4d5e02"),
        engine="titan",
        said=[TaughtLine(speaker="venom" if speaker == "venom" else "user", text=text) for speaker, text in said],
        draft=draft,
    )


def teacher(provider: ScriptedProvider) -> Teacher:
    return Teacher(Reasoner(provider, Limits(first_output=0.5, idle=0.5, total=2.0)), EngineCatalogue(("quick",)))


async def test_turns_free_words_into_a_checked_draft() -> None:
    provider = ScriptedProvider({PRIMARY: [structured(SUM.model_dump_json(), PRIMARY, cost_micro_usd=900)]})
    reply = await teacher(provider).teach(asked(("user", "calc: 25 times 4 pls")))

    assert isinstance(reply, TeachDone)
    assert (reply.draft, reply.model, reply.usage.cost_micro_usd) == (SUM, PRIMARY, 900)
    call = provider.calls[0]
    assert call.schema is not None
    properties = call.schema["properties"]
    assert isinstance(properties, dict) and "steps" in properties
    assert [(turn.role, turn.text) for turn in call.turns] == [("user", "calc: 25 times 4 pls")]


async def test_changes_the_earlier_draft_with_the_newest_words() -> None:
    provider = ScriptedProvider({PRIMARY: [structured(SUM.model_dump_json(), PRIMARY)]})
    await teacher(provider).teach(
        asked(("user", "calc 25 times 4"), ("venom", "Should I press Enter?"), ("user", "yes, and skip nothing"), draft=SUM),
    )

    turns = provider.calls[0].turns
    assert turns[0].role == "user" and turns[0].text.startswith("Your draft so far:\nName: Sum in Calculator\nApp: Calculator\n1. Open Calculator")
    assert [(turn.role, turn.text) for turn in turns[1:]] == [("assistant", "Should I press Enter?"), ("user", "yes, and skip nothing")]


async def test_asks_one_question_when_something_essential_is_missing() -> None:
    unsure = TaughtHowTo(name=None, app=None, steps=[], question="Which app should I use for the sum?")
    provider = ScriptedProvider({PRIMARY: [structured(unsure.model_dump_json(), PRIMARY)]})
    reply = await teacher(provider).teach(asked(("user", "do the sum")))

    assert isinstance(reply, TeachDone)
    assert reply.draft.question == "Which app should I use for the sum?"


async def test_throws_away_a_draft_with_no_steps_and_no_question() -> None:
    empty = TaughtHowTo(name="Nothing", app=None, steps=[], question=None)
    broken = [structured(empty.model_dump_json(), PRIMARY), structured(empty.model_dump_json(), PRIMARY)]
    provider = ScriptedProvider({PRIMARY: broken, FALLBACK: broken})
    reply = await teacher(provider).teach(asked(("user", "hmm")))

    assert isinstance(reply, TeachFailed)
    assert reply.reason == "invalid_output"


async def test_says_plainly_when_the_engine_has_no_model() -> None:
    catalogue = EngineCatalogue(("quick",))
    catalogue.update({})
    reply = await Teacher(Reasoner(ScriptedProvider({})), catalogue).teach(asked(("user", "calc 25 times 4")))

    assert isinstance(reply, TeachFailed)
    assert reply.reason == "not_configured"
