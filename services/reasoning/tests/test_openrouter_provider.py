import json
from dataclasses import replace
import ssl
from collections.abc import Callable, Mapping
from typing import cast

import httpx2
import openai
import pytest
import truststore

from venom_contracts.models import NextMove, PlanDraft
from venom_reasoning import openrouter_provider
from venom_reasoning.errors import ReasoningError
from venom_reasoning.openrouter_provider import ATTRIBUTION, ListedModel, OpenRouterProvider, create_client, listed_models, portable, trusted_context, uncosted
from venom_reasoning.provider import Completion, ModelCall, ProviderEvent, TextChunk, Thinking, Turn

pytestmark = pytest.mark.anyio

type Handler = Callable[[httpx2.Request], httpx2.Response]

MODEL = "anthropic/claude-sonnet-5.5"
USAGE = {"prompt_tokens": 1840, "completion_tokens": 96, "total_tokens": 1936, "cost": 0.00464}


def chunk(delta: Mapping[str, object] | None = None, *, finish: str | None = None, usage: Mapping[str, object] | None = None) -> dict[str, object]:
    choices = [] if delta is None else [{"index": 0, "delta": dict(delta), "finish_reason": finish}]
    body: dict[str, object] = {"id": "gen-1", "object": "chat.completion.chunk", "created": 1, "model": MODEL, "choices": choices}
    if usage is not None:
        body["usage"] = dict(usage)
    return body


def sse(*chunks: Mapping[str, object]) -> bytes:
    lines = [f"data: {json.dumps(item)}\n\n" for item in chunks]
    return ("".join(lines) + "data: [DONE]\n\n").encode()


def streamed(*chunks: Mapping[str, object]) -> Handler:
    return lambda _request: httpx2.Response(200, content=sse(*chunks), headers={"content-type": "text/event-stream"})


def provider(handler: Handler, seen: list[httpx2.Request]) -> OpenRouterProvider:
    def record(request: httpx2.Request) -> httpx2.Response:
        seen.append(request)
        return handler(request)

    client = openai.AsyncOpenAI(
        api_key="sk-or-test",
        base_url="https://openrouter.test/api/v1",
        default_headers=ATTRIBUTION,
        max_retries=0,
        http_client=httpx2.AsyncClient(transport=httpx2.MockTransport(record)),
    )
    return OpenRouterProvider(client)


def call(schema: dict[str, object] | None = None, *, drafted: bool = False) -> ModelCall:
    return ModelCall(
        model=MODEL,
        system="You are VENOM.",
        turns=[Turn("user", "Explain what a mutex is")],
        max_output_tokens=256,
        schema=schema,
        drafted=drafted,
    )


async def collect(subject: OpenRouterProvider, request: ModelCall) -> list[ProviderEvent]:
    return [event async for event in subject.stream(request)]


async def test_streams_text_and_reports_real_cost() -> None:
    seen: list[httpx2.Request] = []
    handler = streamed(
        chunk({"role": "assistant", "content": "A mutex "}),
        chunk({"content": "is a lock."}),
        chunk({}, finish="stop"),
        chunk(usage=USAGE),
    )
    events = await collect(provider(handler, seen), call())

    assert [event.text for event in events if isinstance(event, TextChunk)] == ["A mutex ", "is a lock."]
    final = events[-1]
    assert final == Completion(
        text="A mutex is a lock.",
        model=MODEL,
        stop_reason="stop",
        input_tokens=1840,
        output_tokens=96,
        cost_micro_usd=4640,
    )
    body = json.loads(seen[0].content)
    assert body["model"] == MODEL
    assert body["stream"] is True
    assert body["messages"][0] == {"role": "system", "content": [{"type": "text", "text": "You are VENOM.", "cache_control": {"type": "ephemeral"}}]}
    assert seen[0].headers["x-title"] == "VENOM"
    assert seen[0].headers["authorization"] == "Bearer sk-or-test"


async def test_reports_thinking_without_showing_it() -> None:
    handler = streamed(
        chunk({"role": "assistant", "content": "", "reasoning": "Let me think."}),
        chunk({"content": "Done."}, finish="stop"),
        chunk(usage=USAGE),
    )
    events = await collect(provider(handler, []), call())

    assert isinstance(events[0], Thinking)
    assert isinstance(events[1], TextChunk)


async def test_structured_output_uses_a_forced_function() -> None:
    seen: list[httpx2.Request] = []
    response = {
        "id": "gen-2",
        "object": "chat.completion",
        "created": 1,
        "model": "anthropic/claude-haiku-5.5",
        "choices": [
            {
                "index": 0,
                "finish_reason": "tool_calls",
                "message": {
                    "role": "assistant",
                    "content": None,
                    "tool_calls": [
                        {"id": "call_1", "type": "function", "function": {"name": "respond", "arguments": '{"kind": "task"}'}}
                    ],
                },
            }
        ],
        "usage": {"prompt_tokens": 240, "completion_tokens": 8, "total_tokens": 248, "cost": 0.000028},
    }
    subject = provider(lambda _request: httpx2.Response(200, json=response), seen)
    events = await collect(subject, call({"type": "object", "properties": {"kind": {"type": "string"}}}))

    final = events[-1]
    assert isinstance(final, Completion)
    assert (final.text, final.cost_micro_usd, final.model) == ('{"kind": "task"}', 28, "anthropic/claude-haiku-5.5")
    body = json.loads(seen[0].content)
    assert body["tool_choice"] == {"type": "function", "function": {"name": "respond"}}
    assert body["tools"][0]["function"]["parameters"]["properties"]["kind"] == {"type": "string"}


@pytest.mark.parametrize(
    ("model", "system"),
    [
        ("anthropic/claude-haiku-5.5", [{"type": "text", "text": "You are VENOM.", "cache_control": {"type": "ephemeral"}}]),
        ("openai/gpt-6-luna", "You are VENOM."),
        ("google/gemini-2.5-flash-lite", "You are VENOM."),
    ],
)
async def test_marks_the_fixed_instructions_for_caching_only_where_the_model_needs_it(model: str, system: object) -> None:
    seen: list[httpx2.Request] = []
    subject = provider(streamed(chunk({"content": "ok"}, finish="stop", usage=USAGE)), seen)
    await collect(subject, ModelCall(model=model, system="You are VENOM.", turns=[Turn("user", "Hi")], max_output_tokens=64, schema=None))

    assert json.loads(seen[0].content)["messages"][0] == {"role": "system", "content": system}


async def test_sends_the_picture_with_the_last_words_of_the_user() -> None:
    seen: list[httpx2.Request] = []
    subject = provider(streamed(chunk({"content": "ok"}, finish="stop", usage=USAGE)), seen)
    looked = ModelCall(model=MODEL, system="You are VENOM.", turns=[Turn("user", "What do you see?", ("QUJD",))], max_output_tokens=64, schema=None)
    await collect(subject, looked)

    content = json.loads(seen[0].content)["messages"][1]["content"]
    assert content == [
        {"type": "text", "text": "What do you see?"},
        {"type": "image_url", "image_url": {"url": "data:image/jpeg;base64,QUJD", "detail": "high"}},
    ]


async def test_sends_a_video_with_the_words_and_waits_as_long_as_the_call_allows() -> None:
    seen: list[httpx2.Request] = []
    subject = provider(streamed(chunk({"content": "ok"}, finish="stop", usage=USAGE)), seen)
    link = "https://www.youtube.com/watch?v=aBc123"
    watching = ModelCall(model=MODEL, system="You are VENOM.", turns=[Turn("user", "Watch this", (), link)], max_output_tokens=64, schema=None, seconds=1200.0)
    await collect(subject, watching)

    content = json.loads(seen[0].content)["messages"][1]["content"]
    assert content == [{"type": "text", "text": "Watch this"}, {"type": "video_url", "video_url": {"url": link}}]
    assert cast(Mapping[str, float], seen[0].extensions["timeout"])["read"] == 1200.0


async def test_searches_the_web_only_when_the_call_asks_and_with_a_fixed_number_of_results() -> None:
    seen: list[httpx2.Request] = []
    subject = provider(streamed(chunk({"content": "ok"}, finish="stop", usage=USAGE)), seen)
    searching = ModelCall(model=MODEL, system="You are VENOM.", turns=[Turn("user", "Find a BandLab guide")], max_output_tokens=64, schema=None, web=5)
    await collect(subject, searching)
    await collect(subject, call())

    assert json.loads(seen[0].content)["plugins"] == [{"id": "web", "engine": "exa", "max_results": 5}]
    assert "plugins" not in json.loads(seen[1].content)


async def test_keeps_the_usual_wait_for_a_call_that_sets_none() -> None:
    seen: list[httpx2.Request] = []
    subject = provider(streamed(chunk({"content": "ok"}, finish="stop", usage=USAGE)), seen)
    await collect(subject, call())

    assert cast(Mapping[str, float], seen[0].extensions["timeout"])["read"] != 1200.0


def written(content: str | None, finish: str = "stop") -> Handler:
    response = {
        "id": "gen-3",
        "object": "chat.completion",
        "created": 1,
        "model": "cohere/north-mini-code:free",
        "choices": [{"index": 0, "finish_reason": finish, "message": {"role": "assistant", "content": content}}],
        "usage": {"prompt_tokens": 240, "completion_tokens": 8, "total_tokens": 248, "cost": 0},
    }
    return lambda _request: httpx2.Response(200, json=response)


@pytest.mark.parametrize("content", ['{"kind": "task"}', '```json\n{"kind": "task"}\n```', ' ```\n{"kind": "task"}```\n'])
async def test_accepts_the_shape_written_as_text_by_a_model_that_ignores_the_function(content: str) -> None:
    events = await collect(provider(written(content), []), call({"type": "object"}))

    final = events[-1]
    assert isinstance(final, Completion)
    assert final.text == '{"kind": "task"}'


@pytest.mark.parametrize("content", [None, "", "   "])
async def test_refuses_an_empty_answer(content: str | None) -> None:
    with pytest.raises(ReasoningError) as raised:
        await collect(provider(written(content), []), call({"type": "object"}))
    assert raised.value.reason == "invalid_output"
    assert "empty answer" in raised.value.detail


async def test_says_when_the_model_ran_out_of_room_before_answering() -> None:
    with pytest.raises(ReasoningError) as raised:
        await collect(provider(written(None, "length"), []), call({"type": "object"}))
    assert raised.value.reason == "invalid_output"
    assert raised.value.detail == "The model ran out of room after 8 tokens, before it gave its answer."


@pytest.mark.parametrize(
    ("content", "passed"),
    [("Sure! {\"kind\": \"task\"}", '{"kind": "task"}'), ("It is a task.", "It is a task.")],
)
async def test_passes_a_written_answer_on_for_the_reasoner_to_judge(content: str, passed: str) -> None:
    events = await collect(provider(written(content), []), call({"type": "object"}))

    final = events[-1]
    assert isinstance(final, Completion)
    assert final.text == passed


def test_sends_a_schema_without_references_for_models_to_follow() -> None:
    schema = NextMove.model_json_schema()
    sent = portable(schema)
    text = json.dumps(sent)
    assert "$defs" in json.dumps(schema) and "$ref" in json.dumps(schema)
    assert "$defs" not in text and "$ref" not in text
    assert set(cast(dict[str, object], sent["properties"])) == {"seen", "approach", "steps", "on", "title", "advisor", "next"}
    assert sent["required"] == ["seen", "next"]
    assert '"enter"' in text and '"ctrl+l"' in text


def nesting(value: object) -> int:
    if isinstance(value, dict):
        return 1 + max((nesting(item) for item in cast(dict[str, object], value).values()), default=0)
    if isinstance(value, list):
        return 1 + max((nesting(item) for item in cast(list[object], value)), default=0)
    return 0


def test_keeps_the_move_schema_as_flat_as_every_model_accepts() -> None:
    sent = portable(NextMove.model_json_schema())
    assert nesting(sent) <= 15
    assert len(json.dumps(sent)) < 9000


def test_sends_a_schema_every_provider_reads() -> None:
    schema = PlanDraft.model_json_schema()
    sent = json.dumps(portable(schema))
    assert "oneOf" in json.dumps(schema) and "discriminator" in json.dumps(schema)
    assert "oneOf" not in sent and "discriminator" not in sent
    assert '"anyOf"' in sent


async def test_an_error_in_the_middle_of_a_stream_is_not_hidden() -> None:
    handler = streamed(
        chunk({"role": "assistant", "content": "Half an"}),
        {**chunk({}, finish="error"), "error": {"code": 502, "message": "upstream died"}},
    )
    with pytest.raises(ReasoningError) as raised:
        await collect(provider(handler, []), call())
    assert raised.value.reason == "unavailable"


async def test_an_answer_without_a_cost_counts_as_free(caplog: pytest.LogCaptureFixture) -> None:
    uncosted.discard(MODEL)
    unpriced = {"prompt_tokens": 1840, "completion_tokens": 96, "total_tokens": 1936}
    handler = streamed(chunk({"role": "assistant", "content": "Hi"}, finish="stop"), chunk(usage=unpriced))
    first = await collect(provider(handler, []), call())
    second = await collect(provider(handler, []), call())
    assert first[-1] == second[-1] == Completion(text="Hi", model=MODEL, stop_reason="stop", input_tokens=1840, output_tokens=96, cost_micro_usd=0)
    assert [record.getMessage() for record in caplog.records] == [f"{MODEL} does not say what its answers cost, so they count as free"]


async def test_an_answer_without_any_usage_counts_as_free() -> None:
    handler = streamed(chunk({"role": "assistant", "content": "Hi"}, finish="stop"))
    final = (await collect(provider(handler, []), call()))[-1]
    assert isinstance(final, Completion)
    assert (final.input_tokens, final.output_tokens, final.cost_micro_usd) == (0, 0, 0)


@pytest.mark.parametrize(
    ("status", "reason", "words", "other_model"),
    [
        (401, "refused", "OpenRouter key", False),
        (404, "unavailable", "not available", False),
        (429, "rate_limited", "busy", False),
        (503, "unavailable", "having a problem", False),
        (400, "refused", "could not accept", True),
        (422, "refused", "could not accept", True),
    ],
)
async def test_translates_service_errors(status: int, reason: str, words: str, other_model: bool) -> None:
    handler: Handler = lambda _request: httpx2.Response(status, json={"error": {"code": status, "message": "no"}})
    with pytest.raises(ReasoningError) as raised:
        await collect(provider(handler, []), call())
    assert raised.value.reason == reason
    assert words in raised.value.detail
    assert raised.value.other_model is other_model


def unpaid(reason: str, credits: Mapping[str, object] | None) -> Handler:
    def answer(request: httpx2.Request) -> httpx2.Response:
        if request.url.path.endswith("/credits"):
            return httpx2.Response(200, json={"data": credits}) if credits is not None else httpx2.Response(500, json={"error": {"code": 500, "message": "down"}})
        return httpx2.Response(402, json={"error": {"code": 402, "message": "no credit in flight", "metadata": {"reason": reason}}})

    return answer


@pytest.mark.parametrize(
    ("reason", "credits", "outcome", "words"),
    [
        ("in_flight_budget_exhausted", {"total_credits": 5.12, "total_usage": 0.4}, "rate_limited", "busy"),
        ("in_flight_budget_exhausted", {"total_credits": 5.0, "total_usage": 4.88}, "refused", "your OpenRouter balance is $0.12, too little for my next move. Add credit at openrouter.ai/settings/credits"),
        ("insufficient_credits", {"total_credits": 5.0, "total_usage": 4.88}, "refused", "your OpenRouter balance is $0.12"),
        ("in_flight_budget_exhausted", None, "rate_limited", "busy"),
        ("insufficient_credits", None, "refused", "has run out of credit. Add credit at openrouter.ai/settings/credits"),
    ],
)
async def test_checks_the_real_balance_before_saying_credit_ran_out(reason: str, credits: Mapping[str, object] | None, outcome: str, words: str) -> None:
    seen: list[httpx2.Request] = []
    with pytest.raises(ReasoningError) as raised:
        await collect(provider(unpaid(reason, credits), seen), call())
    assert raised.value.reason == outcome
    assert words in raised.value.detail
    assert [request.url.path for request in seen] == ["/api/v1/chat/completions", "/api/v1/credits"]


async def test_logs_why_a_model_turned_the_request_down(caplog: pytest.LogCaptureFixture) -> None:
    handler: Handler = lambda _request: httpx2.Response(400, json={"error": {"code": 400, "message": "Schema nesting is too deep for this model."}})
    with pytest.raises(ReasoningError):
        await collect(provider(handler, []), call())
    assert any(record.getMessage().startswith(f"{MODEL} turned the request down (400): ") and "Schema nesting is too deep" in record.getMessage() for record in caplog.records)


async def test_translates_a_connection_failure() -> None:
    def broken(request: httpx2.Request) -> httpx2.Response:
        raise httpx2.ConnectError("offline", request=request)

    with pytest.raises(ReasoningError) as raised:
        await collect(provider(broken, []), call())
    assert raised.value.reason == "unavailable"


async def test_offers_the_answer_tool_to_a_model_that_refuses_to_be_forced_and_remembers_it() -> None:
    seen: list[httpx2.Request] = []
    refusal = {"error": {"message": 'Provider returned error: tool_choice: type "tool" and "any" are not supported for this model.', "code": 400}}
    response = {
        "id": "gen-3",
        "object": "chat.completion",
        "created": 1,
        "model": MODEL,
        "choices": [
            {
                "index": 0,
                "finish_reason": "tool_calls",
                "message": {
                    "role": "assistant",
                    "content": None,
                    "tool_calls": [{"id": "call_1", "type": "function", "function": {"name": "respond", "arguments": '{"kind": "task"}'}}],
                },
            }
        ],
        "usage": {"prompt_tokens": 240, "completion_tokens": 8, "total_tokens": 248, "cost": 0.000028},
    }

    def answer(request: httpx2.Request) -> httpx2.Response:
        forced = json.loads(request.content)["tool_choice"] != "auto"
        return httpx2.Response(400, json=refusal) if forced else httpx2.Response(200, json=response)

    subject = provider(answer, seen)
    shape = call({"type": "object", "properties": {"kind": {"type": "string"}}})
    first = await collect(subject, shape)
    second = await collect(subject, shape)

    assert [event.text for event in (first[-1], second[-1]) if isinstance(event, Completion)] == ['{"kind": "task"}', '{"kind": "task"}']
    assert [json.loads(request.content)["tool_choice"] for request in seen] == [{"type": "function", "function": {"name": "respond"}}, "auto", "auto"]


async def test_never_ends_with_its_own_words_because_newer_models_refuse_that() -> None:
    seen: list[httpx2.Request] = []
    talk = (Turn(role="user", text="Build it"), Turn(role="assistant", text="Which colour?"))
    await collect(provider(written('{"kind": "task"}'), seen), replace(call({"type": "object"}), turns=talk))
    sent = json.loads(seen[0].content)["messages"]
    assert [message["role"] for message in sent] == ["system", "user", "assistant", "user"]


async def test_leaves_out_the_limits_google_cannot_count_and_keeps_them_for_others() -> None:
    shape: dict[str, object] = {"type": "object", "properties": {"pattern": {"type": "string", "maxLength": 9, "pattern": "^a"}, "all": {"type": "array", "maxItems": 40, "items": {"type": "integer", "minimum": 1}}}}
    for model, kept in (("google/gemini-2.5-flash-lite", False), (MODEL, True)):
        seen: list[httpx2.Request] = []
        await collect(provider(written('{"kind": "task"}'), seen), replace(call(shape), model=model))
        sent = json.loads(seen[0].content)["tools"][0]["function"]["parameters"]
        assert (sent == shape) is kept
        assert sent["properties"]["pattern"]["type"] == "string"
        assert ("maxItems" in sent["properties"]["all"]) is kept


async def test_still_turns_down_a_request_refused_for_another_reason() -> None:
    refusal = {"error": {"message": "Provider returned error: the image is too large.", "code": 400}}
    subject = provider(lambda _request: httpx2.Response(400, json=refusal), [])

    with pytest.raises(ReasoningError) as raised:
        await collect(subject, call({"type": "object", "properties": {"kind": {"type": "string"}}}))

    assert raised.value.reason == "refused"


async def test_lists_models_and_which_can_use_tools_and_see() -> None:
    listing = {
        "data": [
            {
                "id": "anthropic/claude-haiku-5.5",
                "object": "model",
                "created": 1,
                "owned_by": "anthropic",
                "supported_parameters": ["tools", "max_tokens"],
                "architecture": {"input_modalities": ["text", "image"], "output_modalities": ["text"]},
            },
            {
                "id": "google/gemini-3.1-flash-lite",
                "object": "model",
                "created": 1,
                "owned_by": "google",
                "supported_parameters": ["tools"],
                "architecture": {"input_modalities": ["text", "image", "video", "file", "audio"], "output_modalities": ["text"]},
            },
            {"id": "meta-llama/llama-4-scout", "object": "model", "created": 1, "owned_by": "meta", "supported_parameters": ["max_tokens"]},
        ]
    }
    seen: list[httpx2.Request] = []
    subject = provider(lambda _request: httpx2.Response(200, json=listing), seen)
    listed = await listed_models(subject._client)  # pyright: ignore[reportPrivateUsage]

    assert listed == {
        "anthropic/claude-haiku-5.5": ListedModel(tools=True, sees=True),
        "google/gemini-3.1-flash-lite": ListedModel(tools=True, sees=True, watches=True),
        "meta-llama/llama-4-scout": ListedModel(tools=False, sees=False),
    }
    assert seen[0].url.path == "/api/v1/models"


def test_trusts_the_certificates_the_computer_trusts_and_never_switches_checking_off(monkeypatch: pytest.MonkeyPatch) -> None:
    made: list[ssl.SSLContext] = []

    def remembered() -> ssl.SSLContext:
        context = trusted_context()
        made.append(context)
        return context

    monkeypatch.setattr(openrouter_provider, "trusted_context", remembered)
    create_client("key")
    assert len(made) == 1
    assert isinstance(made[0], truststore.SSLContext)
    assert made[0].verify_mode == ssl.CERT_REQUIRED
    assert made[0].check_hostname is True


def doctored(handler: Handler, seen: list[httpx2.Request], problem: BaseException | None, reached: list[tuple[str, int]]) -> OpenRouterProvider:
    async def reach(host: str, port: int) -> None:
        reached.append((host, port))
        if problem is not None:
            raise problem

    client = openai.AsyncOpenAI(
        api_key="sk-or-test",
        base_url="https://openrouter.test/api/v1",
        max_retries=0,
        http_client=httpx2.AsyncClient(transport=httpx2.MockTransport(lambda request: seen.append(request) or handler(request))),
    )
    return OpenRouterProvider(client, reach)


def account(key: int, credits: Mapping[str, object] | None) -> Handler:
    def answer(request: httpx2.Request) -> httpx2.Response:
        if request.url.path.endswith("/key"):
            return httpx2.Response(key, json={"data": {"label": "venom"}} if key == 200 else {"error": {"code": key, "message": "No auth credentials found"}})
        return httpx2.Response(200, json={"data": credits}) if credits is not None else httpx2.Response(500, json={"error": {"code": 500, "message": "down"}})

    return answer


@pytest.mark.parametrize(
    ("problem", "key", "credits", "blocker", "balance", "asked"),
    [
        (ssl.SSLCertVerificationError("self-signed certificate in certificate chain"), 200, None, "company", None, []),
        (ConnectionRefusedError("no route"), 200, None, "offline", None, []),
        (TimeoutError(), 200, None, "offline", None, []),
        (None, 401, None, "key", None, ["/api/v1/key"]),
        (None, 200, {"total_credits": 5.0, "total_usage": 4.88}, "credit", 0.12, ["/api/v1/key", "/api/v1/credits"]),
        (None, 200, {"total_credits": 5.12, "total_usage": 0.4}, "models", 4.72, ["/api/v1/key", "/api/v1/credits"]),
        (None, 503, None, "models", None, ["/api/v1/key"]),
    ],
)
async def test_the_doctor_finds_where_the_connection_breaks(problem: BaseException | None, key: int, credits: Mapping[str, object] | None, blocker: str, balance: float | None, asked: list[str]) -> None:
    seen: list[httpx2.Request] = []
    reached: list[tuple[str, int]] = []
    reply = await doctored(account(key, credits), seen, problem, reached).diagnose()

    assert (reply.blocker, reply.balance) == (blocker, balance)
    assert reached == [("openrouter.test", 443)]
    assert [request.url.path for request in seen] == asked


def arguing(text: str) -> dict[str, object]:
    return chunk({"tool_calls": [{"index": 0, "function": {"arguments": text}}]})


async def test_hands_over_a_shaped_answer_while_it_is_being_written() -> None:
    seen: list[httpx2.Request] = []
    handler = streamed(
        chunk({"role": "assistant", "content": None, "reasoning": "Hmm."}),
        chunk({"tool_calls": [{"index": 0, "id": "call-1", "type": "function", "function": {"name": "respond", "arguments": ""}}]}),
        arguing('{"kind": '),
        arguing('"task"}'),
        chunk({}, finish="tool_calls"),
        chunk(usage=USAGE),
    )
    events = await collect(provider(handler, seen), call({"type": "object"}, drafted=True))

    assert [event.text for event in events if isinstance(event, TextChunk)] == ['{"kind": ', '"task"}']
    assert events[-1] == Completion(text='{"kind": "task"}', model=MODEL, stop_reason="tool_calls", input_tokens=1840, output_tokens=96, cost_micro_usd=4640)
    assert json.loads(seen[0].content)["stream"] is True


async def test_a_shaped_answer_that_runs_out_of_room_says_so_while_it_is_being_written() -> None:
    with pytest.raises(ReasoningError, match="ran out of room after 96 tokens"):
        await collect(provider(streamed(chunk({"role": "assistant", "content": ""}, finish="length"), chunk(usage=USAGE)), []), call({"type": "object"}, drafted=True))
