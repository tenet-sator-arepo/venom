import json

import httpx2
import pytest
from pydantic import TypeAdapter

from venom_contracts.models import AvailableEngines, DoctorReply, EmbeddingFailure, Embeddings, GuardDone, GuardReply, HearReply, HearRequest, JudgeDone, JudgeReply, MoveChosen, MoveFailed, MoveReply, SpeakReply, SpeakRequest, TeachDone, TeachReply, TokenUsage, TurnDone, TurnEvent
from venom_orchestrator.embedding import EmbeddingCatalogue, EmbeddingService
from venom_orchestrator.engines import EngineCatalogue
from venom_orchestrator.moves import MoveChooser
from venom_orchestrator.server import Diagnose, create_app
from venom_orchestrator.teach import Teacher
from venom_orchestrator.turns import Orchestrator
from venom_reasoning.errors import ReasoningError
from venom_reasoning.openrouter_provider import ListedModel
from venom_reasoning.reasoner import Reasoner
from venom_reasoning.provider import TextChunk
from venom_reasoning.testing import FixedEmbedder, ScriptedProvider, answer, structured
from venom_reasoning.voice import Voice

pytestmark = pytest.mark.anyio

events_adapter: TypeAdapter[TurnEvent] = TypeAdapter(TurnEvent)
reply_adapter: TypeAdapter[MoveReply] = TypeAdapter(MoveReply)
taught_adapter: TypeAdapter[TeachReply] = TypeAdapter(TeachReply)

TURN: dict[str, object] = {
    "request_id": "0199d2a0-7c1e-7a3b-9f2d-1a2b3c4d5e01",
    "account_id": "0199d2a0-7c1e-7a3b-9f2d-1a2b3c4d5e02",
    "device_id": "0199d2a0-7c1e-7a3b-9f2d-1a2b3c4d5e03",
    "engine": "dove",
    "history": [],
    "memories": [],
    "remembered": None,
    "connectors": [],
    "task_mode": "loop",
    "text": "Explain what a mutex is",
}

DOVE = "google/gemini-2.5-flash-lite"


def client(
    provider: ScriptedProvider,
    catalogue: EngineCatalogue | None = None,
    embedder: FixedEmbedder | None = None,
    embedding_model: str | None = "openai/text-embedding-3-small",
    diagnose: Diagnose | None = None,
    voice: Voice | None = None,
) -> httpx2.AsyncClient:
    embeddings = EmbeddingCatalogue(embedding_model or "openai/text-embedding-3-small")
    if embedding_model is None:
        embeddings.update({})
    engines = catalogue or EngineCatalogue(("quick",))
    reasoner = Reasoner(provider)
    app = create_app(
        Orchestrator(reasoner, engines),
        EmbeddingService(embedder or FixedEmbedder(), embeddings),
        MoveChooser(reasoner, engines),
        Teacher(reasoner, engines),
        None,
        diagnose,
        voice,
    )
    return httpx2.AsyncClient(transport=httpx2.ASGITransport(app=app), base_url="http://brain")


async def test_streams_turn_events_as_lines() -> None:
    provider = ScriptedProvider({"quick": [structured('{"kind": "question"}', "quick")], DOVE: [answer("A mutex is a lock.", DOVE)]})
    async with client(provider) as brain:
        response = await brain.post("/v1/turns", json=TURN)

    assert response.status_code == 200
    assert response.headers["content-type"].startswith("application/x-ndjson")
    events = [events_adapter.validate_json(line) for line in response.text.splitlines()]
    final = events[-1]
    assert isinstance(final, TurnDone)
    assert final.text == "A mutex is a lock."


async def test_refuses_a_turn_with_unknown_fields() -> None:
    async with client(ScriptedProvider({})) as brain:
        response = await brain.post("/v1/turns", json={**TURN, "model": "anything"})

    assert response.status_code == 400
    body = json.loads(response.text)
    assert body["error"] == "invalid_request"


async def test_answers_health_checks() -> None:
    async with client(ScriptedProvider({})) as brain:
        response = await brain.get("/healthz")
    assert response.json() == {"status": "ok"}


async def test_lists_the_engines_that_can_answer_right_now() -> None:
    catalogue = EngineCatalogue(("quick",))
    catalogue.update({DOVE: ListedModel(tools=False, sees=False), "anthropic/claude-opus-5.5": ListedModel(tools=False, sees=False)})
    async with client(ScriptedProvider({}), catalogue) as brain:
        response = await brain.get("/v1/engines")

    assert AvailableEngines.model_validate_json(response.text).available == ["dove", "breeze", "pebble", "stormi", "utopia"]


EMBED = {"request_id": "0199d2a0-7c1e-7a3b-9f2d-1a2b3c4d5e01", "texts": ["I prefer metric units", "What units do I like?"]}


async def test_embeds_texts_with_the_chosen_model() -> None:
    embedder = FixedEmbedder(cost_micro_usd=3)
    async with client(ScriptedProvider({}), embedder=embedder) as brain:
        response = await brain.post("/v1/embeddings", json=EMBED)

    assert response.status_code == 200
    result = Embeddings.model_validate_json(response.text)
    assert result.model == "openai/text-embedding-3-small"
    assert len(result.vectors) == 2
    assert result.usage.cost_micro_usd == 3
    assert embedder.calls == [("openai/text-embedding-3-small", ["I prefer metric units", "What units do I like?"])]


async def test_says_plainly_when_no_embedding_model_is_offered() -> None:
    async with client(ScriptedProvider({}), embedding_model=None) as brain:
        response = await brain.post("/v1/embeddings", json=EMBED)

    assert response.status_code == 503
    assert EmbeddingFailure.model_validate_json(response.text).error == "not_configured"


async def test_refuses_an_empty_embedding_request() -> None:
    async with client(ScriptedProvider({})) as brain:
        response = await brain.post("/v1/embeddings", json={**EMBED, "texts": []})
    assert response.status_code == 400


MOVE: dict[str, object] = {
    "request_id": "0199d2a0-7c1e-7a3b-9f2d-1a2b3c4d5e01",
    "account_id": "0199d2a0-7c1e-7a3b-9f2d-1a2b3c4d5e02",
    "engine": "turbo",
    "goal": "Write hello in Notepad",
    "earlier": None,
    "moves": [],
    "guidance": [],
    "memories": [],
    "observation": {
        "picture": "/9j/4AAQSkZJRg==",
        "width": 1280,
        "height": 720,
        "window": "Untitled - Notepad",
        "app": "Notepad",
        "marks": [{"id": 1, "kind": "box", "name": "Text editor", "editable": True, "password": False, "box": {"x": 0, "y": 80, "width": 1280, "height": 600}}],
        "focused": 1,
    },
}

HAIKU = "anthropic/claude-haiku-5.5"


async def test_chooses_one_move_from_a_look() -> None:
    chosen = '{"seen": "An empty Notepad.", "next": {"kind": "move", "intent": "Type hello", "effects": [], "move": {"name": "type", "text": "hello", "mark": 1, "enter": false}}}'
    async with client(ScriptedProvider({HAIKU: [structured(chosen, HAIKU)]})) as brain:
        response = await brain.post("/v1/moves", json=MOVE)

    assert response.status_code == 200
    reply = reply_adapter.validate_json(response.text)
    assert isinstance(reply, MoveChosen)
    assert reply.next.seen == "An empty Notepad."
    assert reply.model == HAIKU


async def test_sends_the_first_move_on_its_own_line_before_the_whole_answer() -> None:
    first = '{"seen": "An empty Notepad.", "next": {"kind": "move", "intent": "Type hello", "effects": [], "move": {"name": "type", "text": "hello", "mark": 1, "enter": false}'
    whole = first + ', "then": [], "finish": "I wrote hello."}}'
    script = [TextChunk(first), TextChunk(', "then": '), *structured(whole, HAIKU)]
    async with client(ScriptedProvider({HAIKU: [script]})) as brain:
        response = await brain.post("/v1/moves", json=MOVE)

    started, chosen = [json.loads(line) for line in response.text.splitlines()]
    assert (started["type"], started["next"]["next"]["finish"]) == ("started", None)
    assert (chosen["type"], chosen["next"]["next"]["finish"]) == ("chosen", "I wrote hello.")


async def test_says_plainly_when_the_engine_cannot_see() -> None:
    catalogue = EngineCatalogue(("quick",))
    catalogue.update({"deepseek/deepseek-v4-pro": ListedModel(tools=True, sees=False)})
    provider = ScriptedProvider({})
    async with client(provider, catalogue) as brain:
        response = await brain.post("/v1/moves", json={**MOVE, "engine": "falcon"})

    reply = reply_adapter.validate_json(response.text)
    assert isinstance(reply, MoveFailed)
    assert reply.reason == "not_configured"
    assert reply.detail == "Falcon cannot see the screen right now. Choose an engine that can see, for example Turbo, in Models."
    assert provider.calls == []


async def test_refuses_a_move_request_that_names_a_model() -> None:
    async with client(ScriptedProvider({})) as brain:
        response = await brain.post("/v1/moves", json={**MOVE, "model": HAIKU})
    assert response.status_code == 400


async def test_drafts_a_howto_from_the_words_the_user_typed() -> None:
    draft = '{"name": "Sum in Calculator", "app": "Calculator", "steps": [{"kind": "open", "label": "Calculator", "said": "Open Calculator"}], "question": null}'
    provider = ScriptedProvider({DOVE: [structured(draft, DOVE)]})
    async with client(provider) as brain:
        response = await brain.post(
            "/v1/teach",
            json={
                "request_id": TURN["request_id"],
                "account_id": TURN["account_id"],
                "engine": "dove",
                "said": [{"speaker": "user", "text": "open calc"}],
                "draft": None,
            },
        )

    assert response.status_code == 200
    reply = taught_adapter.validate_json(response.text)
    assert isinstance(reply, TeachDone)
    assert reply.draft.name == "Sum in Calculator"


async def test_judges_her_words_during_a_job_over_its_own_route() -> None:
    provider = ScriptedProvider({"quick": [structured('{"kind": "carry_on"}', "quick")]})
    async with client(provider) as brain:
        response = await brain.post("/v1/judge", json={"request_id": "0199d2a0-7c1e-7a3b-9f2d-1a2b3c4d5e09", "text": "you can continue", "question": None})

    assert response.status_code == 200
    reply = TypeAdapter(JudgeReply).validate_json(response.text)
    assert isinstance(reply, JudgeDone) and reply.kind == "carry_on"


async def test_checks_a_move_against_her_own_rules_over_its_own_route() -> None:
    provider = ScriptedProvider({"quick": [structured('{"rule": 2}', "quick"), structured('{"rule": null}', "quick"), structured('{"rule": 9}', "quick"), structured('{"rule": null}', "quick")]})
    asked = {
        "request_id": "0199d2a0-7c1e-7a3b-9f2d-1a2b3c4d5e10",
        "goal": "Type a speech in Word and save it",
        "rules": ["Ask me before sending an email", "ask me before create file"],
        "move": 'Click Save to save the speech\n{"name": "click", "mark": 4, "point": null, "double": false}',
        "window": "Document1 - Word",
    }
    async with client(provider) as brain:
        covered = await brain.post("/v1/guard", json=asked)
        free = await brain.post("/v1/guard", json=asked)
        unknown = await brain.post("/v1/guard", json=asked)
        empty = await brain.post("/v1/guard", json={**asked, "rules": []})
        later = await brain.post("/v1/guard", json={**asked, "done": ["Open Word", "Type the speech"]})

    replies = [TypeAdapter(GuardReply).validate_json(response.text) for response in (covered, free, unknown)]
    assert all(isinstance(reply, GuardDone) for reply in replies)
    assert [reply.rule for reply in replies if isinstance(reply, GuardDone)] == [2, None, None]
    assert empty.status_code == 400
    assert "Her rules:\n1. Ask me before sending an email\n2. ask me before create file" in provider.calls[0].turns[-1].text
    assert "What VENOM has done so far in this job, oldest first:\n- nothing yet" in provider.calls[0].turns[-1].text
    assert later.status_code == 200
    assert "What VENOM has done so far in this job, oldest first:\n- Open Word\n- Type the speech\nThe window in front" in provider.calls[-1].turns[-1].text


async def test_answers_the_doctor_with_what_the_provider_found_and_nothing_without_one() -> None:
    async def credit() -> DoctorReply:
        return DoctorReply(blocker="credit", balance=0.12)

    async with client(ScriptedProvider({})) as plain:
        quiet = await plain.get("/v1/doctor")
    async with client(ScriptedProvider({}), diagnose=credit) as doctored:
        found = await doctored.get("/v1/doctor")

    assert DoctorReply.model_validate_json(quiet.text).blocker is None
    assert DoctorReply.model_validate_json(found.text) == DoctorReply(blocker="credit", balance=0.12)


async def test_hears_and_speaks_or_says_why_not() -> None:
    class Scripted:
        async def hear(self, asked: HearRequest) -> HearReply:
            if asked.audio == "AAAA":
                raise ReasoningError("rate_limited", "Too many at once.")
            return HearReply(text="open chrome", model="ear", usage=TokenUsage(input_tokens=0, output_tokens=0, cost_micro_usd=3))

        async def speak(self, asked: SpeakRequest) -> SpeakReply:
            return SpeakReply(audio="SUQz", model="mouth", usage=TokenUsage(input_tokens=0, output_tokens=0, cost_micro_usd=len(asked.text)))

    request_id = "0199d2a0-7c1e-7a3b-9f2d-1a2b3c4d5e01"
    async with client(ScriptedProvider({}), voice=Scripted()) as brain:
        heard = await brain.post("/v1/voice/hear", json={"request_id": request_id, "audio": "UklGRg=="})
        away = await brain.post("/v1/voice/hear", json={"request_id": request_id, "audio": "AAAA"})
        spoken = await brain.post("/v1/voice/speak", json={"request_id": request_id, "text": "Hello"})
        empty = await brain.post("/v1/voice/speak", json={"request_id": request_id, "text": ""})
    async with client(ScriptedProvider({})) as brain:
        missing = await brain.post("/v1/voice/speak", json={"request_id": request_id, "text": "Hello"})

    assert heard.json()["text"] == "open chrome"
    assert (away.status_code, away.json()["error"]) == (503, "rate_limited")
    assert spoken.json()["usage"]["cost_micro_usd"] == 5
    assert (empty.status_code, missing.status_code) == (400, 503)
