import json
from collections.abc import Sequence
from datetime import UTC, datetime
from uuid import UUID

import pytest

from venom_contracts.models import (
    ConnectorService,
    ConversationEntry,
    DraftStep,
    MakeMove,
    MemoryContext,
    NextMove,
    OpenAppAction,
    PlanDraft,
    PromptRole,
    ReasoningDelta,
    ReasoningDone,
    ReasoningEvent,
    ReasoningFailed,
    ReasoningOutput,
    ReasoningRequest,
    StructuredOutput,
    TextOutput,
)
from venom_contracts.prompts import get_prompt
from venom_reasoning.errors import ReasoningError
from venom_reasoning.provider import TextChunk, Thinking, Turn
from venom_reasoning.reasoner import ROLE_LIMITS, Limits, Reasoner, to_turns, with_pictures
from venom_reasoning.testing import Pause, ScriptedProvider, Step, answer, structured

pytestmark = pytest.mark.anyio

REQUEST_ID = UUID("0199d2a0-7c1e-7a3b-9f2d-1a2b3c4d5e01")
FAST = Limits(first_output=0.2, idle=0.2, total=2.0)
MODELS: dict[PromptRole, tuple[str, ...]] = {"reply": ("primary", "fallback"), "understand": ("quick",)}
PLANNERS = ("primary", "fallback")
PLAN_OUTPUT = StructuredOutput(kind="structured", contract="PlanDraft")


def plan_json(cannot: str | None = None) -> str:
    step = DraftStep(summary="Open Notepad", spec=OpenAppAction(name="open_app", app="Notepad", open=None), effects=[], reversible=True)
    return PlanDraft(title="Open Notepad", steps=[step], cannot=cannot).model_dump_json()


def request(
    text: str,
    *,
    role: PromptRole = "reply",
    output: ReasoningOutput | None = None,
    version: int | None = None,
    memories: list[MemoryContext] | None = None,
    remembered: MemoryContext | None = None,
    connectors: list[ConnectorService] | None = None,
    picture: str | None = None,
) -> ReasoningRequest:
    return ReasoningRequest(
        request_id=REQUEST_ID,
        role=role,
        prompt_version=version or get_prompt(role).version,
        messages=[ConversationEntry(speaker="user", text=text)],
        memories=memories or [],
        remembered=remembered,
        connectors=connectors,
        picture=picture,
        output=output or TextOutput(kind="text"),
        max_output_tokens=512,
    )


async def run(provider: ScriptedProvider, ask: ReasoningRequest, models: Sequence[str] | None = None) -> list[ReasoningEvent]:
    reasoner = Reasoner(provider, FAST)
    return [event async for event in reasoner.reason(ask, MODELS.get(ask.role, ()) if models is None else models)]


def deltas(events: Sequence[ReasoningEvent]) -> str:
    return "".join(event.text for event in events if isinstance(event, ReasoningDelta))


async def test_streams_the_answer_then_finishes() -> None:
    provider = ScriptedProvider({"primary": [answer("A mutex lets one thread in at a time.", "primary")]})
    events = await run(provider, request("Explain what a mutex is"))

    assert deltas(events) == "A mutex lets one thread in at a time."
    final = events[-1]
    assert isinstance(final, ReasoningDone)
    assert (final.model, final.text) == ("primary", "A mutex lets one thread in at a time.")
    assert provider.calls[0].system == get_prompt("reply").text
    assert provider.closed == 1


async def test_falls_back_when_the_first_model_is_silent_too_long() -> None:
    stuck: list[Step] = [Pause(5.0)]
    provider = ScriptedProvider({"primary": [stuck], "fallback": [answer("Fallback answer.", "fallback")]})
    events = await run(provider, request("Hello"))

    final = events[-1]
    assert isinstance(final, ReasoningDone)
    assert final.model == "fallback"
    assert [call.model for call in provider.calls] == ["primary", "fallback"]
    assert provider.closed == 2


async def test_falls_back_when_the_first_model_is_unavailable() -> None:
    down: list[Step] = [ReasoningError("unavailable", "down")]
    provider = ScriptedProvider({"primary": [down], "fallback": [answer("Still here.", "fallback")]})
    final = (await run(provider, request("Hello")))[-1]

    assert isinstance(final, ReasoningDone)
    assert final.text == "Still here."


async def test_skips_a_model_that_failed_twice_for_ten_minutes() -> None:
    now = [0.0]
    down: list[Step] = [ReasoningError("unavailable", "down")]
    provider = ScriptedProvider({"primary": [down, down, answer("Back.", "primary")], "fallback": [answer(f"Here {number}.", "fallback") for number in range(4)]})
    reasoner = Reasoner(provider, FAST, clock=lambda: now[0])

    async def ask() -> list[str]:
        start = len(provider.calls)
        events = [event async for event in reasoner.reason(request("Hello"), PLANNERS)]
        assert isinstance(events[-1], ReasoningDone)
        return [call.model for call in provider.calls[start:]]

    assert await ask() == ["primary", "fallback"]
    assert await ask() == ["primary", "fallback"]
    assert await ask() == ["fallback"]
    now[0] = 599.0
    assert await ask() == ["fallback"]
    now[0] = 600.0
    assert await ask() == ["primary"]


async def test_rests_a_model_only_after_two_slow_answers_in_a_row_so_one_long_think_is_forgiven() -> None:
    now = [0.0]
    stuck: list[Step] = [Pause(5.0)]
    provider = ScriptedProvider({"primary": [stuck, stuck, answer("Back.", "primary")], "fallback": [answer(f"Here {number}.", "fallback") for number in range(3)]})
    reasoner = Reasoner(provider, FAST, clock=lambda: now[0])

    async def ask() -> list[str]:
        start = len(provider.calls)
        events = [event async for event in reasoner.reason(request("Hello"), PLANNERS)]
        assert isinstance(events[-1], ReasoningDone)
        return [call.model for call in provider.calls[start:]]

    assert await ask() == ["primary", "fallback"]
    assert await ask() == ["primary", "fallback"]
    assert await ask() == ["fallback"]
    now[0] = 600.0
    assert await ask() == ["primary"]


def test_waits_a_full_minute_for_a_thinking_model_to_start_writing_a_whole_script() -> None:
    assert Limits().first_output == 60.0


async def test_a_resting_model_is_still_asked_when_no_other_model_is_left() -> None:
    down: list[Step] = [ReasoningError("unavailable", "down")]
    provider = ScriptedProvider({"quick": [down, down, answer("Still here.", "quick")]})
    reasoner = Reasoner(provider, FAST, clock=lambda: 0.0)
    for _ in range(2):
        assert isinstance([event async for event in reasoner.reason(request("Hello"), ["quick"])][-1], ReasoningFailed)
    final = [event async for event in reasoner.reason(request("Hello"), ["quick"])][-1]

    assert isinstance(final, ReasoningDone)
    assert final.text == "Still here."


async def test_a_refused_request_does_not_count_against_the_model() -> None:
    refused: list[Step] = [ReasoningError("refused", "out of credit")]
    provider = ScriptedProvider({"primary": [refused, refused, answer("Paid again.", "primary")], "fallback": []})
    reasoner = Reasoner(provider, FAST, clock=lambda: 0.0)
    for _ in range(2):
        [event async for event in reasoner.reason(request("Hello"), PLANNERS)]
    final = [event async for event in reasoner.reason(request("Hello"), PLANNERS)][-1]

    assert isinstance(final, ReasoningDone)
    assert [call.model for call in provider.calls] == ["primary", "primary", "primary"]


async def test_never_falls_back_after_text_was_shown() -> None:
    stalls: list[Step] = [*answer("Half an answer", "primary")[:-1], Pause(5.0)]
    provider = ScriptedProvider({"primary": [stalls], "fallback": [answer("Other answer.", "fallback")]})
    events = await run(provider, request("Hello"))

    assert deltas(events) == "Half an answer"
    final = events[-1]
    assert isinstance(final, ReasoningFailed)
    assert final.reason == "timeout"
    assert [call.model for call in provider.calls] == ["primary"]


async def test_does_not_retry_a_refused_request() -> None:
    refused: list[Step] = [ReasoningError("refused", "The model service refused VENOM's API key.")]
    provider = ScriptedProvider({"primary": [refused], "fallback": [answer("Never used.", "fallback")]})
    final = (await run(provider, request("Hello")))[-1]

    assert isinstance(final, ReasoningFailed)
    assert (final.reason, final.detail) == ("refused", "The model service refused VENOM's API key.")
    assert len(provider.calls) == 1


async def test_asks_the_next_model_when_one_model_turns_the_request_down() -> None:
    turned: list[Step] = [ReasoningError("refused", "The model service could not accept this request.", other_model=True)]
    provider = ScriptedProvider({"primary": [turned], "fallback": [answer("Here you go.", "fallback")]})
    final = (await run(provider, request("Hello")))[-1]

    assert isinstance(final, ReasoningDone)
    assert final.text == "Here you go."
    assert [call.model for call in provider.calls] == ["primary", "fallback"]


async def test_gives_up_cleanly_when_every_model_fails() -> None:
    down: list[Step] = [ReasoningError("unavailable", "The model service could not be reached.")]
    provider = ScriptedProvider({"primary": [down], "fallback": [down]})
    final = (await run(provider, request("Hello")))[-1]

    assert isinstance(final, ReasoningFailed)
    assert final.reason == "unavailable"


async def test_the_total_limit_stops_a_slow_stream() -> None:
    trickle: list[Step] = [step for chunk in answer("one two three four", "primary", chunk=4)[:-1] for step in (chunk, Pause(0.15))]
    provider = ScriptedProvider({"primary": [trickle]})
    reasoner = Reasoner(provider, Limits(first_output=1.0, idle=1.0, total=0.4))
    final = [event async for event in reasoner.reason(request("Hello"), ("primary",))][-1]

    assert isinstance(final, ReasoningFailed)
    assert final.reason == "timeout"


async def test_returns_validated_structured_output() -> None:
    provider = ScriptedProvider({"quick": [structured('{"kind": "task"}', "quick")]})
    events = await run(provider, request("Open my notes", role="understand", output=StructuredOutput(kind="structured", contract="Intent")))

    final = events[-1]
    assert isinstance(final, ReasoningDone)
    assert final.text == '{"kind":"task"}'
    schema = provider.calls[0].schema
    assert schema is not None and schema["additionalProperties"] is False


async def test_refuses_structured_output_of_the_wrong_shape() -> None:
    provider = ScriptedProvider({"quick": [structured('{"kind": "chat"}', "quick"), structured('{"kind": "chat"}', "quick")]})
    final = (await run(provider, request("Hi", role="understand", output=StructuredOutput(kind="structured", contract="Intent"))))[-1]

    assert isinstance(final, ReasoningFailed)
    assert final.reason == "invalid_output"
    assert [call.model for call in provider.calls] == ["quick", "quick"]


async def test_reads_an_answer_that_ends_with_an_extra_closing_brace_without_asking_again() -> None:
    provider = ScriptedProvider({"primary": [structured(plan_json() + "}", "primary")]})
    final = (await run(provider, request("Open Notepad", role="plan", output=PLAN_OUTPUT), PLANNERS))[-1]

    assert isinstance(final, ReasoningDone)
    assert final.model == "primary"
    assert [call.model for call in provider.calls] == ["primary"]


async def test_still_refuses_an_answer_with_words_after_it() -> None:
    noisy = structured(plan_json() + " and more", "primary")
    provider = ScriptedProvider({"primary": [noisy, noisy], "fallback": [noisy, noisy]})
    final = (await run(provider, request("Open Notepad", role="plan", output=PLAN_OUTPUT), PLANNERS))[-1]

    assert isinstance(final, ReasoningFailed)
    assert final.reason == "invalid_output"


async def test_asks_a_model_once_more_when_its_answer_had_the_wrong_shape() -> None:
    provider = ScriptedProvider({"quick": [structured('{"respond": "placeholder"}', "quick"), structured('{"kind": "task"}', "quick")]})
    final = (await run(provider, request("Open my notes", role="understand", output=StructuredOutput(kind="structured", contract="Intent"))))[-1]

    assert isinstance(final, ReasoningDone)
    assert (final.text, final.model) == ('{"kind":"task"}', "quick")
    assert [call.model for call in provider.calls] == ["quick", "quick"]


@pytest.mark.parametrize(
    ("written", "kind"),
    [("task", "task"), ("It is a task.", "task"), ('{"intent": "question"}', "question"), ("Classification: Question", "question")],
)
async def test_reads_a_plain_classification_from_a_model_that_ignores_the_shape(written: str, kind: str) -> None:
    provider = ScriptedProvider({"quick": [structured(written, "quick")]})
    final = (await run(provider, request("Open my notes", role="understand", output=StructuredOutput(kind="structured", contract="Intent"))))[-1]

    assert isinstance(final, ReasoningDone)
    assert final.text == f'{{"kind":"{kind}"}}'


@pytest.mark.parametrize("written", ["It could be a question or a task.", "Here is how to open Notepad."])
async def test_refuses_a_classification_that_names_both_or_neither(written: str) -> None:
    provider = ScriptedProvider({"quick": [structured(written, "quick"), structured(written, "quick")]})
    final = (await run(provider, request("Hi", role="understand", output=StructuredOutput(kind="structured", contract="Intent"))))[-1]

    assert isinstance(final, ReasoningFailed)
    assert final.reason == "invalid_output"


async def test_never_reads_a_plan_from_words() -> None:
    provider = ScriptedProvider({"primary": [structured("Open Notepad, then type the list. This is a task.", "primary")] * 2})
    final = (await run(provider, request("Open Notepad", role="plan", output=PLAN_OUTPUT, connectors=[]), ("primary",)))[-1]

    assert isinstance(final, ReasoningFailed)
    assert final.reason == "invalid_output"


async def test_refuses_a_plan_that_contradicts_itself_and_asks_the_next_model() -> None:
    provider = ScriptedProvider({"primary": [structured(plan_json(cannot="I cannot do this."), "primary")] * 2, "fallback": [structured(plan_json(), "fallback")]})
    final = (await run(provider, request("Open Notepad", role="plan", output=PLAN_OUTPUT, connectors=[]), PLANNERS))[-1]

    assert isinstance(final, ReasoningDone)
    assert final.model == "fallback"
    assert [call.model for call in provider.calls] == ["primary", "primary", "fallback"]


async def test_tells_the_planner_which_services_are_connected() -> None:
    provider = ScriptedProvider({"primary": [structured(plan_json(), "primary")], "fallback": [structured(plan_json(), "fallback")]})
    await run(provider, request("Open Notepad", role="plan", output=PLAN_OUTPUT, connectors=[]), PLANNERS)
    await run(provider, request("Email Alex", role="plan", output=PLAN_OUTPUT, connectors=["mail"]), PLANNERS)

    assert provider.calls[0].system.endswith("Connected services:\nnone")
    assert provider.calls[1].system.endswith("Connected services:\n- mail (Mail)")


async def test_refuses_an_unknown_prompt_version() -> None:
    provider = ScriptedProvider({})
    final = (await run(provider, request("Hello", version=99)))[-1]

    assert isinstance(final, ReasoningFailed)
    assert final.reason == "internal"
    assert provider.calls == []


async def test_thinking_keeps_a_slow_model_alive_without_showing_anything() -> None:
    thinking: list[Step] = [Thinking(), Pause(0.15), Thinking(), Pause(0.15), *answer("Done thinking.", "primary", cost_micro_usd=9100)]
    provider = ScriptedProvider({"primary": [thinking]})
    events = await run(provider, request("Prove it"))

    assert deltas(events) == "Done thinking."
    final = events[-1]
    assert isinstance(final, ReasoningDone)
    assert final.usage.cost_micro_usd == 9100
    assert [call.model for call in provider.calls] == ["primary"]


async def test_reports_when_no_model_is_available() -> None:
    final = (await run(ScriptedProvider({}), request("Hello", role="plan")))[-1]

    assert isinstance(final, ReasoningFailed)
    assert final.reason == "not_configured"


def test_turns_start_with_the_user_and_alternate() -> None:
    entries = [
        ConversationEntry(speaker="venom", text="Welcome"),
        ConversationEntry(speaker="user", text="One"),
        ConversationEntry(speaker="user", text="Two"),
        ConversationEntry(speaker="venom", text="Answer"),
    ]
    assert [(turn.role, turn.text) for turn in to_turns(entries)] == [("user", "One\n\nTwo"), ("assistant", "Answer")]


SAVED = datetime(2026, 10, 31, 8, 15, tzinfo=UTC)


async def test_lists_what_venom_remembers_after_the_rules() -> None:
    provider = ScriptedProvider({"primary": [answer("Berlin is about 880 km from Paris.", "primary")]})
    metric = MemoryContext(type="preference", content="I prefer metric units", saved_at=SAVED)
    await run(provider, request("How far is Berlin from Paris?", memories=[metric]))

    system = provider.calls[0].system
    assert system.startswith(get_prompt("reply").text)
    assert system.endswith("Remembered:\n- (preference, saved 2026-10-31) I prefer metric units")
    assert "Just saved:\n" not in system


async def test_marks_what_was_just_saved() -> None:
    provider = ScriptedProvider({"primary": [answer("I will remember that.", "primary")]})
    sister = MemoryContext(type="event", content="My sister Ana's birthday is on 12 March", saved_at=SAVED)
    await run(provider, request("Remember that my sister Ana's birthday is on 12 March", remembered=sister))

    assert provider.calls[0].system.endswith("Just saved:\n- (event, saved 2026-10-31) My sister Ana's birthday is on 12 March")


async def test_sends_only_the_rules_when_nothing_is_remembered() -> None:
    provider = ScriptedProvider({"primary": [answer("Hello!", "primary")]})
    await run(provider, request("Hello"))
    assert provider.calls[0].system == get_prompt("reply").text


def test_a_picture_goes_with_the_last_words_of_the_user() -> None:
    turns = [Turn("user", "Goal"), Turn("assistant", "Okay"), Turn("user", "The screen now")]
    assert with_pictures(turns, ["QUJD"])[-1] == Turn("user", "The screen now", ("QUJD",))
    assert with_pictures(turns, ["QUJD", "REVG"])[-1] == Turn("user", "The screen now", ("QUJD", "REVG"))
    assert with_pictures(turns, []) == turns
    assert with_pictures([Turn("assistant", "Hi")], ["QUJD"]) == [Turn("assistant", "Hi")]


async def test_passes_the_picture_of_the_request_to_the_model() -> None:
    chosen = '{"seen": "Notepad.", "next": {"kind": "cannot", "reason": "Nothing to do."}}'
    provider = ScriptedProvider({"primary": [structured(chosen, "primary")]})
    ask = request("Look", role="act", output=StructuredOutput(kind="structured", contract="NextMove"), picture="QUJD")
    events = await run(provider, ask, ["primary"])

    assert isinstance(events[-1], ReasoningDone)
    assert provider.calls[0].turns[-1].pictures == ("QUJD",)


async def test_logs_how_an_answer_in_the_wrong_shape_began(caplog: pytest.LogCaptureFixture) -> None:
    provider = ScriptedProvider({"primary": [structured('{"seen": "Notepad.", "next": {"kind": "wave"}}', "primary")]})
    ask = request("Look", role="act", output=StructuredOutput(kind="structured", contract="NextMove"), picture="QUJD")
    events = await run(provider, ask, ["primary"])

    assert isinstance(events[-1], ReasoningFailed)
    assert 'the answer that did not fit the NextMove shape began: {"seen": "Notepad.", "next": {"kind": "wave"}}' in caplog.text


async def test_clicks_the_mark_when_a_click_names_both_a_mark_and_a_point(caplog: pytest.LogCaptureFixture) -> None:
    both = '{"seen": "The Git page is open.", "next": {"kind": "move", "intent": "Open the Windows download page", "effects": [], "move": {"name": "click", "mark": 32, "point": {"x": 640, "y": 410}, "double": false}}}'
    provider = ScriptedProvider({"primary": [structured(both, "primary")]})
    ask = request("Look", role="act", output=StructuredOutput(kind="structured", contract="NextMove"), picture="QUJD")
    events = await run(provider, ask, ["primary"])

    assert isinstance(events[-1], ReasoningDone)
    assert json.loads(events[-1].text)["next"]["move"] == {"name": "click", "mark": 32, "point": None, "double": False}
    assert "primary gave a click both a mark and a point, so VENOM clicks the mark" in caplog.text
    assert len(provider.calls) == 1


async def test_keeps_the_real_answer_when_it_is_repeated_later_as_an_empty_one() -> None:
    twice = '{"next": {"kind": "done", "answer": "The Git installer finished downloading.", "brief": "Git 2.56.1 installer is in Downloads"}, "seen": "Git is in Downloads.", "on": 4, "steps": null, "title": null, "next": "null"}'
    provider = ScriptedProvider({"primary": [structured(twice, "primary")]})
    ask = request("Look", role="act", output=StructuredOutput(kind="structured", contract="NextMove"), picture="QUJD")
    events = await run(provider, ask, ["primary"])

    assert isinstance(events[-1], ReasoningDone)
    assert json.loads(events[-1].text)["next"] == {"kind": "done", "answer": "The Git installer finished downloading.", "brief": "Git 2.56.1 installer is in Downloads"}
    assert len(provider.calls) == 1


async def test_logs_a_click_that_names_neither_a_mark_nor_a_point(caplog: pytest.LogCaptureFixture) -> None:
    neither = '{"seen": "The Git page is open.", "next": {"kind": "move", "intent": "Open the Windows download page", "effects": [], "move": {"name": "click", "mark": null, "point": null, "double": false}}}'
    provider = ScriptedProvider({"primary": [structured(neither, "primary")] * 2})
    ask = request("Look", role="act", output=StructuredOutput(kind="structured", contract="NextMove"), picture="QUJD")
    events = await run(provider, ask, ["primary"])

    assert isinstance(events[-1], ReasoningFailed)
    assert 'the answer of primary that contradicted itself began: {"seen": "The Git page is open."' in caplog.text


async def test_takes_a_move_that_leaves_out_a_field_that_may_be_empty() -> None:
    wrapped = '{"next": {"seen": "Claude is in front.", "kind": "move", "intent": "Open Chrome with Slasher", "effects": [], "move": {"name": "open", "app": "Google Chrome", "profile": "Slasher"}}}'
    provider = ScriptedProvider({"primary": [structured(wrapped, "primary")]})
    ask = request("Look", role="act", output=StructuredOutput(kind="structured", contract="NextMove"), picture="QUJD")
    events = await run(provider, ask, ["primary"])

    assert isinstance(events[-1], ReasoningDone)
    assert json.loads(events[-1].text)["next"]["move"]["open"] is None


async def test_takes_a_whole_answer_wrapped_once_more_in_next() -> None:
    wrapped = '{"next": {"seen": "The download page is open.", "next": {"kind": "move", "intent": "Wait for the download", "effects": [], "move": {"name": "pause", "seconds": 30, "download": true}}, "on": 3, "steps": null, "title": null}}'
    provider = ScriptedProvider({"primary": [structured(wrapped, "primary")]})
    ask = request("Look", role="act", output=StructuredOutput(kind="structured", contract="NextMove"), picture="QUJD")
    events = await run(provider, ask, ["primary"])

    assert isinstance(events[-1], ReasoningDone)
    answer = json.loads(events[-1].text)
    assert (answer["seen"], answer["on"], answer["next"]["move"]) == ("The download page is open.", 3, {"name": "pause", "seconds": 30, "download": True})


@pytest.mark.parametrize(
    ("nested", "kind"),
    [
        ('{"kind": "ask", "question": "I checked port 36000 and no program showed up on it. Which program should I check?", "choices": null}', "ask"),
        ('{"kind": "done", "answer": "Nothing is listening on port 36000.", "brief": "Nothing on port 36000"}', "done"),
        ('{"kind": "cannot", "reason": "The router page does not open on ports 80 or 443.", "brief": "Router page unreachable"}', "cannot"),
    ],
)
async def test_reads_a_question_or_an_ending_written_inside_a_move_as_that(nested: str, kind: str, caplog: pytest.LogCaptureFixture) -> None:
    wrapped = f'{{"next": {{"kind": "move", "intent": "Tell the user what the port check found", "effects": [], "move": {nested}}}, "seen": "PowerShell found nothing on port 36000.", "on": 2, "steps": null, "title": null}}'
    provider = ScriptedProvider({"primary": [structured(wrapped, "primary")]})
    ask = request("Look", role="act", output=StructuredOutput(kind="structured", contract="NextMove"), picture="QUJD")
    events = await run(provider, ask, ["primary"])

    assert isinstance(events[-1], ReasoningDone)
    answer = json.loads(events[-1].text)
    assert (answer["next"]["kind"], answer["seen"], answer["on"]) == (kind, "PowerShell found nothing on port 36000.", 2)
    assert f"a model wrote its {kind} inside a move, so VENOM reads it as that" in caplog.text


async def test_lifts_the_notes_that_slipped_inside_the_move() -> None:
    slipped = '{"next": {"kind": "move", "intent": "Open Chrome with the work profile", "effects": ["reaches_outside"], "move": {"name": "open", "app": "Chrome", "open": null, "profile": "work", "window": null}, "on": 1}, "seen": "VS Code is in front.", "steps": ["Open Chrome", "Find Node.js", "Download Node.js"], "title": "Node.js download"}'
    provider = ScriptedProvider({"primary": [structured(slipped, "primary")]})
    ask = request("Look", role="act", output=StructuredOutput(kind="structured", contract="NextMove"), picture="QUJD")
    events = await run(provider, ask, ["primary"])

    assert isinstance(events[-1], ReasoningDone)
    answer = json.loads(events[-1].text)
    assert (answer["on"], answer["title"], answer["next"]["move"]["profile"]) == (1, "Node.js download", "work")


@pytest.mark.parametrize("ending", ['"title": "Node.js download"', '"title": "Node.js download"}'])
async def test_reads_a_move_written_as_text_with_the_rest_of_the_answer_inside_it(ending: str) -> None:
    inner = '{"kind": "move", "intent": "Open Chrome with the work profile", "effects": ["reaches_outside"], "move": {"name": "open", "app": "Chrome", "open": null, "profile": "work", "window": null}, "then": []}, "on": 1, "seen": "VS Code is in front.", "steps": ["Open Chrome", "Go to Node.js"], ' + ending
    provider = ScriptedProvider({"primary": [structured(json.dumps({"next": inner}), "primary")]})
    ask = request("Look", role="act", output=StructuredOutput(kind="structured", contract="NextMove"), picture="QUJD")
    events = await run(provider, ask, ["primary"])

    assert isinstance(events[-1], ReasoningDone)
    answer = json.loads(events[-1].text)
    assert (answer["seen"], answer["on"], answer["next"]["intent"]) == ("VS Code is in front.", 1, "Open Chrome with the work profile")


async def test_reads_a_whole_move_written_as_text() -> None:
    inner = '{"kind": "done", "answer": "The Node.js installer is in your Downloads folder."}'
    provider = ScriptedProvider({"primary": [structured(json.dumps({"seen": "The download is done.", "next": inner}), "primary")]})
    ask = request("Look", role="act", output=StructuredOutput(kind="structured", contract="NextMove"), picture="QUJD")
    events = await run(provider, ask, ["primary"])

    assert isinstance(events[-1], ReasoningDone)
    assert json.loads(events[-1].text)["next"]["kind"] == "done"


async def test_drops_empty_extra_fields_from_an_answer_wrapped_once_more_in_next() -> None:
    wrapped = '{"next": {"seen": "The VS Code download page is open.", "steps": null, "title": null, "on": 2, "kind": null, "next": {"kind": "move", "intent": "Click the Download for Windows button.", "effects": ["reaches_outside"], "move": {"name": "click", "mark": 24, "point": null, "double": false}}}}'
    provider = ScriptedProvider({"primary": [structured(wrapped, "primary")]})
    ask = request("Look", role="act", output=StructuredOutput(kind="structured", contract="NextMove"), picture="QUJD")
    events = await run(provider, ask, ["primary"])

    assert isinstance(events[-1], ReasoningDone)
    answer = json.loads(events[-1].text)
    assert (answer["on"], answer["next"]["move"]["mark"]) == (2, 24)


async def test_drops_fields_the_move_shape_does_not_have() -> None:
    extra = '{"next": {"kind": "move", "intent": "Wait for the Node.js download to start", "effects": [], "move": {"name": "pause", "seconds": 5, "download": true}}, "seen": "Node.js homepage is open in Chrome.", "on": 3, "steps": null, "title": null, "then": [], "choices": null, "answer": null, "on_": null}'
    provider = ScriptedProvider({"primary": [structured(extra, "primary")]})
    events = await run(provider, request("Look", role="act", output=MOVE_OUTPUT, picture="QUJD"), ["primary"])

    assert isinstance(events[-1], ReasoningDone)
    chosen = NextMove.model_validate_json(events[-1].text)
    assert isinstance(chosen.next, MakeMove)
    assert (chosen.on, chosen.next.move.name) == (3, "pause")
    assert [call.model for call in provider.calls] == ["primary"]


async def test_forgets_a_checklist_place_beyond_the_checklist_and_keeps_the_move() -> None:
    beyond = '{"next": {"kind": "move", "intent": "Open the first repository in the Top repositories list", "effects": [], "move": {"name": "click", "mark": 58, "point": null, "double": false}}, "seen": "The GitHub dashboard lists Slasher-42/investment_ready first.", "on": 9, "steps": null, "title": null}'
    provider = ScriptedProvider({"primary": [structured(beyond, "primary")]})
    events = await run(provider, request("Look", role="act", output=MOVE_OUTPUT, picture="QUJD"), ["primary"])

    assert isinstance(events[-1], ReasoningDone)
    chosen = NextMove.model_validate_json(events[-1].text)
    assert isinstance(chosen.next, MakeMove)
    assert (chosen.on, chosen.next.move.model_dump()["mark"]) == (None, 58)
    assert [call.model for call in provider.calls] == ["primary"]


async def test_drops_an_extra_field_from_a_key_move_even_though_key_is_also_the_move_name() -> None:
    extra = '{"next": {"kind": "move", "intent": "Confirm the Git page is in front", "effects": [], "move": {"name": "key", "key": "escape", "mark": null}, "then": []}, "seen": "The Git for Windows page is open.", "on": 2, "steps": null, "title": null, "answer": null}'
    provider = ScriptedProvider({"primary": [structured(extra, "primary")]})
    events = await run(provider, request("Look", role="act", output=MOVE_OUTPUT, picture="QUJD"), ["primary"])

    assert isinstance(events[-1], ReasoningDone)
    chosen = NextMove.model_validate_json(events[-1].text)
    assert isinstance(chosen.next, MakeMove)
    assert chosen.next.move.model_dump() == {"name": "key", "key": "escape"}
    assert [call.model for call in provider.calls] == ["primary"]


async def test_reads_lists_a_model_sent_written_out_as_text() -> None:
    written = '{"goal": "Make a lo-fi beat in BandLab", "steps": ["Open BandLab", "Export as WAV"], "deliverable": "A WAV file", "sure": 60, "files": "[]", "open": "[{\\"question\\": \\"Which BandLab do you use?\\", \\"choices\\": [\\"Web\\", \\"App\\"]}]", "reply": null}'
    provider = ScriptedProvider({"primary": [structured(written, "primary")]})
    ask = request("Understand", role="comprehend", output=StructuredOutput(kind="structured", contract="Comprehension"))
    events = await run(provider, ask, ["primary"])

    assert isinstance(events[-1], ReasoningDone)
    answer = json.loads(events[-1].text)
    assert (answer["files"], answer["open"][0]["question"]) == ([], "Which BandLab do you use?")
    assert [call.model for call in provider.calls] == ["primary"]


async def test_reads_a_written_out_list_with_line_breaks_inside_its_words() -> None:
    files = '[{"name": "beat.txt", "about": "Drums first.\nThen piano.", "points": [], "sections": []}]'
    written = json.dumps({"goal": "Make a lo-fi beat in BandLab", "steps": ["Open BandLab"], "deliverable": "A WAV file", "sure": 60, "files": files, "open": [], "reply": None})
    provider = ScriptedProvider({"primary": [structured(written, "primary")]})
    ask = request("Understand", role="comprehend", output=StructuredOutput(kind="structured", contract="Comprehension"))
    events = await run(provider, ask, ["primary"])

    assert isinstance(events[-1], ReasoningDone)
    assert json.loads(events[-1].text)["files"][0]["about"] == "Drums first.\nThen piano."
    assert len(provider.calls) == 1


async def test_says_which_fields_broke_the_shape(caplog: pytest.LogCaptureFixture) -> None:
    provider = ScriptedProvider({"primary": [structured('{"seen": "Notepad.", "next": {"kind": "move", "intent": "Click it", "effects": [], "move": {"name": "click"}}}', "primary")]})
    ask = request("Look", role="act", output=StructuredOutput(kind="structured", contract="NextMove"), picture="QUJD")
    events = await run(provider, ask, ["primary"])

    assert isinstance(events[-1], ReasoningFailed)
    assert "the NextMove answer broke at: next.move.move.click" in caplog.text


MOVE_OUTPUT = StructuredOutput(kind="structured", contract="NextMove")
CLICK = '{"kind": "move", "intent": "Click the Slasher profile", "effects": [], "move": {"name": "click", "mark": 4, "point": null, "double": false}}'


def move_json(seen: str = '"Chrome shows its profiles."', choice: str = CLICK) -> str:
    return f'{{"seen": {seen}, "next": {choice}}}'


async def test_lifts_the_notes_a_model_put_inside_its_move() -> None:
    nested = '{"next": {"seen": "Chrome shows its profiles.", "title": "Slasher download", "kind": "move", "intent": "Click the Slasher profile", "effects": [], "move": {"name": "click", "mark": 4, "point": null, "double": false}}}'
    provider = ScriptedProvider({"primary": [structured(nested, "primary")]})
    final = (await run(provider, request("Look", role="act", output=MOVE_OUTPUT), ("primary",)))[-1]

    assert isinstance(final, ReasoningDone)
    chosen = NextMove.model_validate_json(final.text)
    assert (chosen.seen, chosen.title) == ("Chrome shows its profiles.", "Slasher download")
    assert isinstance(chosen.next, MakeMove)
    assert [call.model for call in provider.calls] == ["primary"]


@pytest.mark.parametrize(
    "choice",
    [
        CLICK.replace("Click the Slasher profile", "x"),
        CLICK.replace("Click the Slasher profile", "I"),
        '{"kind": "ask", "question": "I", "choices": null}',
        '{"kind": "ask", "question": "? ?", "choices": null}',
    ],
)
async def test_asks_again_when_a_move_or_question_is_not_a_real_sentence(choice: str) -> None:
    provider = ScriptedProvider({"primary": [structured(move_json(choice=choice), "primary")] * 2, "fallback": [structured(move_json(), "fallback")]})
    final = (await run(provider, request("Look", role="act", output=MOVE_OUTPUT), PLANNERS))[-1]

    assert isinstance(final, ReasoningDone)
    assert final.model == "fallback"
    assert [call.model for call in provider.calls] == ["primary", "primary", "fallback"]


@pytest.mark.parametrize("question", ["Which profile?", "Slasher or Ngabonziza?", "Quelle adresse e-mail ?"])
async def test_a_short_real_question_is_kept(question: str) -> None:
    provider = ScriptedProvider({"primary": [structured(move_json(choice=f'{{"kind": "ask", "question": "{question}", "choices": null}}'), "primary")]})
    final = (await run(provider, request("Look", role="act", output=MOVE_OUTPUT), ("primary",)))[-1]

    assert isinstance(final, ReasoningDone)
    assert [call.model for call in provider.calls] == ["primary"]


@pytest.mark.parametrize("empty", ["", "Done.", "done!!"])
async def test_asks_again_when_a_done_tells_the_user_nothing(empty: str) -> None:
    told = '{"next": {"kind": "done", "answer": "Your C drive has 41.2 GB free."}}'
    provider = ScriptedProvider({"primary": [structured(f'{{"next": {{"kind": "done", "answer": "{empty}"}}}}', "primary"), structured(told, "primary")]})
    ask = request("Look", role="act", output=StructuredOutput(kind="structured", contract="NextMove"), picture="QUJD")
    events = await run(provider, ask, ["primary"])

    assert isinstance(events[-1], ReasoningDone)
    answer = json.loads(events[-1].text)
    assert (answer["seen"], answer["next"]["answer"]) == ("The job is finished.", "Your C drive has 41.2 GB free.")
    assert [call.model for call in provider.calls] == ["primary", "primary"]


@pytest.mark.parametrize("short", ["3306", "Done: 3306", "41 GB"])
async def test_keeps_a_short_done_answer_that_tells_something(short: str) -> None:
    provider = ScriptedProvider({"primary": [structured(f'{{"next": {{"kind": "done", "answer": "{short}"}}}}', "primary")]})
    ask = request("Look", role="act", output=StructuredOutput(kind="structured", contract="NextMove"), picture="QUJD")
    events = await run(provider, ask, ["primary"])

    assert isinstance(events[-1], ReasoningDone)
    assert json.loads(events[-1].text)["next"]["answer"] == short


async def test_drops_fields_written_beside_the_move_instead_of_inside_it() -> None:
    beside = '{"next": {"kind": "move", "intent": "Open the Node.js download page", "effects": ["reaches_outside"], "move": {"name": "open", "app": "Chrome", "open": "https://nodejs.org/en/download"}, "profile": null, "window": null}, "seen": "VS Code is in front."}'
    provider = ScriptedProvider({"primary": [structured(beside, "primary")]})
    ask = request("Look", role="act", output=StructuredOutput(kind="structured", contract="NextMove"), picture="QUJD")
    events = await run(provider, ask, ["primary"])

    assert isinstance(events[-1], ReasoningDone)
    assert json.loads(events[-1].text)["next"]["move"]["open"] == "https://nodejs.org/en/download"


async def test_a_model_that_breaks_one_kind_of_answer_still_answers_the_others() -> None:
    broken = structured('{"next": {"kind": "wave"}}', "primary")
    provider = ScriptedProvider({"primary": [broken, broken, answer("Understood.", "primary")], "fallback": [structured('{"seen": "A page.", "next": {"kind": "done", "answer": "All done here."}}', "fallback")]})
    reasoner = Reasoner(provider, FAST, clock=lambda: 0.0)
    move = request("Look", role="act", output=StructuredOutput(kind="structured", contract="NextMove"), picture="QUJD")
    assert isinstance([event async for event in reasoner.reason(move, ["primary", "fallback"])][-1], ReasoningDone)
    final = [event async for event in reasoner.reason(request("Hello"), ["primary", "fallback"])][-1]

    assert isinstance(final, ReasoningDone)
    assert [call.model for call in provider.calls] == ["primary", "primary", "fallback", "primary"]


async def test_watches_a_video_with_more_patience_than_any_other_role() -> None:
    link = "https://youtu.be/aBc123"
    watched = '{"about": "A short demo.", "length": "0:42", "moments": [{"at": "0:05", "seen": "The Start menu", "said": ""}], "words": [], "heard": false}'
    slow: list[Step] = [Pause(0.5), *structured(watched, "watcher")]
    provider = ScriptedProvider({"watcher": [slow]})
    ask = request("The job: learn it", role="watch", output=StructuredOutput(kind="structured", contract="Watched")).model_copy(update={"video": link})
    events = await run(provider, ask, ("watcher",))

    final = events[-1]
    assert isinstance(final, ReasoningDone)
    assert provider.calls[0].turns[-1].video == link
    assert provider.calls[0].seconds == 1200.0


async def test_gives_up_on_the_same_slow_model_for_any_other_role() -> None:
    slow: list[Step] = [Pause(0.5), *answer("Too late.", "primary")]
    provider = ScriptedProvider({"primary": [slow]})
    events = await run(provider, request("Hello"), ("primary",))

    final = events[-1]
    assert isinstance(final, ReasoningFailed)
    assert final.reason == "timeout"
    assert provider.calls[0].seconds is None


@pytest.mark.parametrize("role", ["blueprint", "craft"])
async def test_lets_a_long_workshop_answer_be_written_for_as_long_as_it_keeps_growing(role: PromptRole, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setitem(ROLE_LIMITS, role, Limits(first_output=0.1, first_words=0.1, idle=0.1, total=2.0))
    pieces: list[Step] = [step for _ in range(6) for step in (Pause(0.05), TextChunk("x"))]
    provider = ScriptedProvider({"primary": [[*pieces, *structured(plan_json(), "primary")]], "fallback": [structured(plan_json(), "fallback")]})

    events = await run(provider, request("Plan it", role=role, output=PLAN_OUTPUT), PLANNERS)

    assert provider.calls[0].drafted
    assert deltas(events) == "xxxxxx"
    assert isinstance(events[-1], ReasoningDone) and events[-1].model == "primary"


async def test_asks_the_spare_when_a_long_workshop_answer_breaks_in_the_middle() -> None:
    provider = ScriptedProvider({"primary": [[TextChunk("half"), ReasoningError("unavailable", "It broke.")]], "fallback": [structured(plan_json(), "fallback")]})

    events = await run(provider, request("Plan it", role="blueprint", output=PLAN_OUTPUT), PLANNERS)

    assert isinstance(events[-1], ReasoningDone) and events[-1].model == "fallback"


@pytest.mark.parametrize(
    ("alone", "kind"),
    [({"command": "node -v", "seconds": 20}, "run"), ({"kind": "look", "at": "a.png"}, "look"), ({"name": "Krita", "why": "To draw", "command": "winget install KDE.Krita", "seconds": 60}, "get")],
)
async def test_takes_one_action_given_by_itself_as_the_whole_step(alone: dict[str, object], kind: str) -> None:
    provider = ScriptedProvider({"primary": [structured(json.dumps(alone), "primary")]})

    events = await run(provider, request("Go on", role="craft", output=StructuredOutput(kind="structured", contract="Craft")), ("primary",))

    assert isinstance(events[-1], ReasoningDone)
    craft = json.loads(events[-1].text)
    assert [action["kind"] for action in craft["actions"]] == [kind]
    assert craft["say"]
