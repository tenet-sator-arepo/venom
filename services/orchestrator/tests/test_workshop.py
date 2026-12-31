import asyncio
import json
from uuid import UUID

import pytest

from venom_contracts.models import BlueprintDone, BlueprintRequest, BuildAdding, BuildPiece, BuildSource, CraftDone, CraftKey, CraftRequest, CraftStep, ReasoningFailed, SetupDone, SetupRequest
from venom_orchestrator.engines import EngineCatalogue
from venom_orchestrator.server import heartbeat
from venom_orchestrator.workshop import Workshop
from venom_reasoning.openrouter_provider import ListedModel
from venom_reasoning.reasoner import Limits, Reasoner
from venom_reasoning.testing import ScriptedProvider, answer, structured

pytestmark = pytest.mark.anyio

REQUEST = UUID("0199d2a0-7c1e-7a3b-9f2d-1a2b3c4d5e0a")
PLAN = json.dumps(
    {
        "kind": "build",
        "name": "Wallet",
        "stack": "TypeScript",
        "run": "pnpm start",
        "facts": [{"says": "Fees are 1 percent.", "source": "wallet.pdf", "quote": "1 percent"}],
        "parts": [{"name": "Core", "result": "Works", "pieces": [{"name": "Setup", "task": "Set up", "proof": "Tests pass", "needs": []}]}],
        "needs": [],
        "remains": [],
    }
)
CRAFT = json.dumps({"say": "Writing the ledger", "actions": [{"kind": "write", "path": "a.ts", "content": "x"}], "done": None, "verdict": None})


def workshop(provider: ScriptedProvider, catalogue: EngineCatalogue | None = None) -> Workshop:
    return Workshop(Reasoner(provider, Limits(first_output=0.5, idle=0.5, total=2.0)), catalogue or EngineCatalogue(("quick",), build=("maker",), check=("checker",)))


def craft_request(role: str, **more: object) -> CraftRequest:
    return CraftRequest.model_validate(
        {
            "request_id": REQUEST,
            "role": role,
            "job": "Build the wallet.",
            "stack": "TypeScript",
            "run": "pnpm start",
            "facts": ["Fees are 1 percent."],
            "part": "Core",
            "piece": BuildPiece(name="Ledger", task="Count fees", proof="Tests pass", needs=[]),
            "finished": ["Core / Setup: works"],
            "tree": "a.ts (1 bytes)",
            "keys": [CraftKey(key="STRIPE_SECRET_KEY", name="Stripe test key", ready=False)],
            "feedback": None,
            "history": [],
            **more,
        }
    )


async def test_plans_from_the_job_and_every_source_with_the_careful_model() -> None:
    provider = ScriptedProvider({"checker": [structured(PLAN, "checker")]})
    sources = [BuildSource(name=f"wallet.pdf (part {number} of 30)", text="x" * 15_000) for number in range(1, 31)]
    reply = await workshop(provider).blueprint(BlueprintRequest(request_id=REQUEST, job="Build the wallet.", notes="Kinyarwanda first", sources=sources))
    assert isinstance(reply, BlueprintDone)
    assert reply.blueprint.parts[0].pieces[0].name == "Setup"
    sent = provider.calls[0]
    text = "\n".join(turn.text for turn in sent.turns)
    assert "planning stage of VENOM's workshop" in sent.system
    assert sent.max_output_tokens == 24_000
    assert all(source.name in text for source in sources)
    assert "Kinyarwanda first" in text


async def test_builds_with_one_model_and_checks_with_another() -> None:
    provider = ScriptedProvider({"maker": [structured(CRAFT, "maker")], "checker": [structured(CRAFT, "checker")]})
    shop = workshop(provider)
    built = await shop.craft(craft_request("builder", notes="- Use the novemba account", feedback="The fee is a stub.", history=[CraftStep(say="Looked", results="a.ts")]))
    await shop.craft(craft_request("checker"))
    assert isinstance(built, CraftDone)
    assert built.craft.actions[0].kind == "write"
    assert [call.model for call in provider.calls] == ["maker", "checker"]
    said = "\n".join(turn.text for turn in provider.calls[0].turns)
    order = [said.index(part) for part in ("Use the novemba account", "Fees are 1 percent.", "Core / Setup: works", "a.ts (1 bytes)", "STRIPE_SECRET_KEY (Stripe test key): still empty", "You are the builder", "The fee is a stub.", "Your step 1: Looked")]
    assert order == sorted(order)
    assert "Her notes" not in "\n".join(turn.text for turn in provider.calls[1].turns)
    assert "You are the checker" in provider.calls[1].turns[-1].text


async def test_changes_a_plan_under_way_from_what_she_added() -> None:
    provider = ScriptedProvider({"checker": [structured(json.dumps({**json.loads(PLAN), "drop": ["1.2"], "ideas": [{"what": "Receipts", "why": "People ask for them."}]}), "checker")]})
    asked = BlueprintRequest(request_id=REQUEST, job="Build the wallet.", notes="", sources=[], adding=BuildAdding(words="Add a dark theme", plan="p" * 30_000))
    reply = await workshop(provider).blueprint(asked)
    assert isinstance(reply, BlueprintDone)
    assert (list(reply.blueprint.drop), reply.blueprint.ideas[0].what) == (["1.2"], "Receipts")
    turns = [turn.text for turn in provider.calls[0].turns]
    assert sum(turn.count("p" * 100) for turn in turns) == 300
    assert "Add a dark theme" in turns[-1]


async def test_looks_with_a_model_that_sees_and_says_so_when_none_can() -> None:
    catalogue = EngineCatalogue(("quick",), build=("maker", "seer"), check=("checker",))
    catalogue.update({"maker": ListedModel(tools=True, sees=False, watches=False), "seer": ListedModel(tools=True, sees=True, watches=False), "checker": ListedModel(tools=True, sees=False, watches=False)})
    provider = ScriptedProvider({"seer": [structured(CRAFT, "seer")], "checker": [structured(CRAFT, "checker")]})
    shop = workshop(provider, catalogue)
    await shop.craft(craft_request("builder", pictures=["AAAA", "BBBB"]))
    await shop.craft(craft_request("checker", pictures=["AAAA"]))
    assert [(call.model, sum(len(turn.pictures) for turn in call.turns)) for call in provider.calls] == [("seer", 2), ("checker", 0)]
    assert "cannot look at pictures right now" in provider.calls[1].turns[-1].text


async def test_gives_the_builder_its_own_list_and_notebook_back() -> None:
    provider = ScriptedProvider({"maker": [structured(CRAFT, "maker")]})
    await workshop(provider).craft(craft_request("builder", todo=[{"what": "Make the beat", "done": True}, {"what": "Bring it in", "done": False}], keep="The project is at https://studio.test/p/1"))
    told = "\n".join(turn.text for turn in provider.calls[0].turns)
    assert "Your notebook for this job:\nThe project is at https://studio.test/p/1" in told
    assert "1. [done] Make the beat\n2. [open] Bring it in" in told


async def test_fits_the_fullest_step_in_what_one_thought_may_hold() -> None:
    provider = ScriptedProvider({"maker": [structured(CRAFT, "maker")]})
    full = craft_request("builder", facts=["f" * 300] * 60, finished=["d" * 300] * 160, tree="t" * 12_000, feedback="b" * 6000, history=[CraftStep(say="s" * 300, results="r" * 12_000)] * 24)
    assert isinstance(await workshop(provider).craft(full), CraftDone)


async def test_prepares_the_choices_from_what_is_on_her_computer_and_tells_it_to_every_later_thought() -> None:
    choices = json.dumps({"have": ["Blender"], "ways": [{"name": "In Blender", "why": "You can turn it around.", "program": "Blender"}]})
    provider = ScriptedProvider({"maker": [structured(choices, "maker"), structured(CRAFT, "maker")], "checker": [structured(PLAN, "checker")]})
    shop = workshop(provider)
    ready = await shop.setup(SetupRequest(request_id=REQUEST, job="Model a chair", notes="", computer="Programs: Blender."))
    assert isinstance(ready, SetupDone)
    assert ready.setup.ways[0].missing is None and ready.setup.gets == []
    await shop.blueprint(BlueprintRequest(request_id=REQUEST, job="Model a chair", notes="", sources=[], computer="Programs: Blender."))
    await shop.craft(craft_request("builder", computer="Programs: Blender."))
    assert len(provider.calls) == 3
    assert all("Programs: Blender." in "\n".join(turn.text for turn in call.turns) for call in provider.calls)


async def test_tells_how_far_a_long_plan_is_while_it_is_written(monkeypatch: pytest.MonkeyPatch, caplog: pytest.LogCaptureFixture) -> None:
    caplog.set_level("INFO", logger="venom.workshop")
    monkeypatch.setattr("venom_orchestrator.workshop.TELL_SECONDS", 0.0)
    provider = ScriptedProvider({"checker": [answer(PLAN, "checker")]})
    done = await workshop(provider).blueprint(BlueprintRequest(request_id=REQUEST, job="Build a shop", notes="", sources=[]))
    assert isinstance(done, BlueprintDone)
    assert f"still writing the plan: {len(PLAN)} letters so far" in caplog.text


async def test_says_plainly_when_it_could_not_think() -> None:
    provider = ScriptedProvider({"maker": [structured("no", "maker"), structured("still no", "maker")]})
    assert isinstance(await workshop(provider).craft(craft_request("builder")), ReasoningFailed)


async def test_falls_back_to_the_understanding_models_when_no_strong_one_is_offered() -> None:
    catalogue = EngineCatalogue(("quick",), build=("maker",), check=("checker",))
    assert catalogue.build_models() == ("maker",)
    catalogue.update({"quick": ListedModel(tools=True, sees=False, watches=False), "checker": ListedModel(tools=True, sees=False, watches=False)})
    assert catalogue.build_models() == ("quick",)
    assert catalogue.check_models() == ("checker",)


async def test_keeps_the_line_alive_and_stops_when_nobody_listens() -> None:
    stopped = asyncio.Event()

    async def slow() -> BuildSource:
        try:
            await asyncio.sleep(0.05)
        except asyncio.CancelledError:
            stopped.set()
            raise
        return BuildSource(name="a", text="b")

    said = [part async for part in heartbeat(slow(), 0.01)]
    assert len(said) > 3
    assert json.loads("".join(said)) == {"name": "a", "text": "b"}

    leaving = heartbeat(slow(), 0.01)
    await anext(leaving)
    await anext(leaving)
    await leaving.aclose()
    await asyncio.wait_for(stopped.wait(), 1)
