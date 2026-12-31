import asyncio
import json
import logging
import re
import time
from collections.abc import AsyncGenerator, Callable, Mapping, Sequence
from dataclasses import dataclass
from typing import cast

from pydantic import BaseModel, ValidationError

from venom_contracts.models import (
    Blueprint,
    Craft,
    AnswerJudgement,
    AskUser,
    Comprehension,
    ConnectorService,
    ConversationEntry,
    Digest,
    GoalDone,
    GuardVerdict,
    Intent,
    LearnVerdict,
    MakeMove,
    MemoryContext,
    NextMove,
    PlanDraft,
    ReasoningDelta,
    ReasoningDone,
    ReasoningEvent,
    ReasoningFailed,
    ReasoningOutput,
    ReasoningRequest,
    ResolveVerdict,
    ScreenClick,
    Searched,
    Setup,
    StructuredOutput,
    TaughtHowTo,
    TokenUsage,
    Watched,
)
from venom_contracts.prompts import get_prompt
from venom_reasoning.errors import ReasoningError
from venom_reasoning.fitting import fit
from venom_reasoning.opening import Draft
from venom_reasoning.provider import Completion, ModelCall, Provider, ProviderEvent, TextChunk, Thinking, Turn

log = logging.getLogger("venom.reasoning")

STRUCTURED: Mapping[str, type[BaseModel]] = {"Intent": Intent, "PlanDraft": PlanDraft, "NextMove": NextMove, "TaughtHowTo": TaughtHowTo, "AnswerJudgement": AnswerJudgement, "GuardVerdict": GuardVerdict, "ResolveVerdict": ResolveVerdict, "Comprehension": Comprehension, "Digest": Digest, "Watched": Watched, "LearnVerdict": LearnVerdict, "Searched": Searched, "Blueprint": Blueprint, "Craft": Craft, "Setup": Setup}

FITTED: frozenset[type[BaseModel]] = frozenset({Blueprint, Craft, Setup})

SHAPE_TRIES = 2
MOST_STEPS = 6

STRIKES = 2

REST_SECONDS = 600.0

INTENT_WORDS = re.compile(r"\b(question|task)s?\b", re.IGNORECASE)

WORD = re.compile(r"[^\W\d_]+")
SAID_DONE = re.compile(r"^\s*(?:done\b[\W_]*)+", re.IGNORECASE)
TOLD = re.compile(r"[^\W_]")

REAL_WORDS = 2

REAL_LETTERS = 5

LIFTED = ("seen", "steps", "on", "title")
HOISTED = frozenset({"ask", "done", "cannot"})
UNPLACED = frozenset({"less_than_equal", "greater_than_equal", "int_type", "int_parsing", "int_from_float"})
WRITTEN_OUT = frozenset({"list_type", "dict_type", "model_type", "model_attributes_type"})
FILL_ROUNDS = 4

ACTION_KEYS: Mapping[str, frozenset[str]] = {
    "run": frozenset({"command", "seconds"}),
    "write": frozenset({"path", "content"}),
    "edit": frozenset({"path", "find", "replace"}),
    "read": frozenset({"path", "line"}),
    "look": frozenset({"at"}),
    "show": frozenset({"at", "program"}),
    "hands": frozenset({"goal"}),
    "listen": frozenset({"goal", "seconds"}),
    "need": frozenset({"need"}),
    "get": frozenset({"name", "why", "command", "seconds"}),
}
UNSAID = "Going on with this piece"

SERVICE_NAMES: Mapping[ConnectorService, str] = {"mail": "Mail", "calendar": "Calendar"}


@dataclass(frozen=True, slots=True)
class Limits:
    first_output: float = 60.0
    first_words: float = 20.0
    idle: float = 30.0
    total: float = 120.0


WORKSHOP_LIMITS = Limits(first_output=600.0, first_words=600.0, idle=600.0, total=900.0)

WORKSHOP_ROLES = frozenset({"setup", "blueprint", "craft"})

ROLE_LIMITS: Mapping[str, Limits] = {"watch": Limits(first_output=900.0, first_words=900.0, idle=180.0, total=1200.0), "setup": WORKSHOP_LIMITS, "blueprint": WORKSHOP_LIMITS, "craft": WORKSHOP_LIMITS}


class Reasoner:
    def __init__(self, provider: Provider, limits: Limits | None = None, clock: Callable[[], float] = time.monotonic) -> None:
        self._provider = provider
        self._limits = limits or Limits()
        self._clock = clock
        self._strikes: dict[str, int] = {}
        self._resting: dict[str, float] = {}

    async def reason(self, request: ReasoningRequest, models: Sequence[str], draft: Draft | None = None) -> AsyncGenerator[ReasoningEvent]:
        prompt = get_prompt(request.role)
        if prompt.version != request.prompt_version:
            yield failed(ReasoningError("internal", "VENOM asked for a prompt version it does not have."))
            return
        if not models:
            yield failed(ReasoningError("not_configured", "No model is available for this request right now."))
            return

        shape = structured_shape(request.output)
        turns = with_video(with_pictures(to_turns(request.messages), [*([] if request.picture is None else [request.picture]), *request.pictures]), request.video)
        limits = ROLE_LIMITS.get(request.role, self._limits)
        last = ReasoningError("internal", "The model could not answer.")

        awake = self._awake(models, request.role)
        written_apart = request.role in WORKSHOP_ROLES
        for place, model in enumerate(awake, 1):
            hurried = draft is not None and place < len(awake)
            tries = SHAPE_TRIES if shape is not None and not hurried else 1
            call = ModelCall(
                model=model,
                system=instructions(prompt.text, request.memories, request.remembered, request.connectors),
                turns=turns,
                max_output_tokens=request.max_output_tokens,
                schema=None if shape is None else shape.model_json_schema(),
                drafted=draft is not None or written_apart,
                seconds=limits.total if request.role in ROLE_LIMITS else None,
                web=request.web,
            )
            for attempt in range(1, tries + 1):
                emitted = False
                if draft is not None:
                    draft.text = ""
                try:
                    async for event in self._attempt(call, limits, limits.first_words if hurried else None):
                        match event:
                            case TextChunk(text=text):
                                if draft is None:
                                    emitted = not written_apart
                                else:
                                    draft.text += text
                                yield ReasoningDelta(type="delta", text=text)
                                emitted = emitted or (draft is not None and draft.acted)
                            case Thinking():
                                continue
                            case Completion():
                                yield done(event, shape)
                    self._strikes.pop(model, None)
                    self._strikes.pop(shaped(request.role, model), None)
                    return
                except ReasoningError as error:
                    last = error
                except Exception:
                    log.exception("reasoning failed unexpectedly", extra={"request_id": str(request.request_id), "model": model})
                    last = ReasoningError("internal", "Something unexpected went wrong while thinking.")
                if last.retryable:
                    self._strike(shaped(request.role, model) if last.reason == "invalid_output" else model)
                again = last.reason == "invalid_output" and attempt < tries and not emitted
                log.warning(
                    "%s failed: %s (%s)%s",
                    model,
                    last.reason,
                    last.detail,
                    ", asking it once more" if again else "",
                    extra={"request_id": str(request.request_id), "model": model, "emitted": emitted},
                )
                if emitted or not last.retryable:
                    yield failed(last)
                    return
                if not again:
                    break

        yield failed(last)

    def _awake(self, models: Sequence[str], role: str) -> Sequence[str]:
        now = self._clock()
        awake = [model for model in models if max(self._resting.get(model, now), self._resting.get(shaped(role, model), now)) <= now]
        return awake or models

    def _strike(self, key: str) -> None:
        strikes = self._strikes.get(key, 0) + 1
        if strikes < STRIKES:
            self._strikes[key] = strikes
            return
        self._strikes.pop(key, None)
        self._resting[key] = self._clock() + REST_SECONDS
        log.warning("%s failed %d times in a row, so VENOM skips it for %d minutes", key, STRIKES, int(REST_SECONDS // 60))

    async def _attempt(self, call: ModelCall, limits: Limits, patience: float | None = None) -> AsyncGenerator[ProviderEvent]:
        stream = self._provider.stream(call)
        loop = asyncio.get_running_loop()
        deadline = loop.time() + limits.total
        wait = limits.first_output
        begins_by = deadline if patience is None else loop.time() + patience
        try:
            while True:
                remaining = min(deadline, begins_by) - loop.time()
                try:
                    event = await asyncio.wait_for(anext(stream), timeout=max(0.0, min(wait, remaining)))
                except StopAsyncIteration:
                    raise ReasoningError("invalid_output", "The model stopped without finishing its answer.") from None
                except TimeoutError:
                    raise ReasoningError("timeout", "The model took too long to answer.") from None
                wait = limits.idle
                if not isinstance(event, Thinking):
                    begins_by = deadline
                yield event
                if isinstance(event, Completion):
                    return
        finally:
            await stream.aclose()


def structured_shape(output: ReasoningOutput) -> type[BaseModel] | None:
    match output:
        case StructuredOutput(contract=contract):
            return STRUCTURED[contract]
        case _:
            return None


def shaped(role: str, model: str) -> str:
    return f"{model} for {role} answers"


def read_intent(text: str) -> Intent | None:
    named = {word.lower() for word in INTENT_WORDS.findall(text)}
    if len(named) != 1:
        return None
    return Intent(kind="task" if named == {"task"} else "question")


def joined(pairs: list[tuple[str, object]]) -> dict[str, object]:
    found: dict[str, object] = {}
    for key, value in pairs:
        if not (isinstance(found.get(key), dict) and not isinstance(value, dict)):
            found[key] = value
    return found


def lifted(text: str) -> str:
    try:
        value: object = json.loads(text, object_pairs_hook=joined)
    except ValueError:
        return text
    if not isinstance(value, dict):
        return text
    answer = dict(cast(dict[str, object], value))
    inner = answer.get("next")
    if isinstance(inner, str) and (opened := unpacked(inner)) is not None:
        answer = {**{key: kept for key, kept in answer.items() if key != "next"}, **opened}
        inner = answer.get("next")
    if not isinstance(inner, dict):
        return text
    chosen = dict(cast(dict[str, object], inner))
    nested = chosen.get("move")
    if chosen.get("kind") == "move" and isinstance(nested, dict) and "name" not in nested and cast(dict[str, object], nested).get("kind") in HOISTED:
        log.warning("a model wrote its %s inside a move, so VENOM reads it as that", cast(dict[str, object], nested)["kind"])
        chosen = dict(cast(dict[str, object], nested))
    if isinstance(chosen.get("next"), dict):
        whole = {**{key: kept for key, kept in answer.items() if key != "next"}, **chosen}
        return json.dumps({key: kept for key, kept in whole.items() if key in NextMove.model_fields})
    moved = {key: chosen.pop(key) for key in LIFTED if key in chosen}
    return json.dumps({**moved, **{key: kept for key, kept in answer.items() if key != "next"}, "next": chosen})


def unpacked(text: str) -> dict[str, object] | None:
    try:
        alone: object = json.loads(text)
    except ValueError:
        alone = None
    if isinstance(alone, dict):
        return {"next": cast(dict[str, object], alone)}
    for whole in (f'{{"next": {text}}}', f'{{"next": {text}'):
        try:
            value: object = json.loads(whole)
        except ValueError:
            continue
        if isinstance(value, dict):
            return cast(dict[str, object], value)
    return None


def validated(text: str, shape: type[BaseModel]) -> BaseModel:
    try:
        return completed(lifted(text) if shape is NextMove else text, shape)
    except ValidationError as error:
        if shape is Intent and (intent := read_intent(text)) is not None:
            return intent
        log.warning("the answer that did not fit the %s shape began: %s", shape.__name__, " ".join(text.split())[:400])
        log.warning("the %s answer broke at: %s", shape.__name__, "; ".join(broken(error)))
        raise ReasoningError("invalid_output", "The model did not answer in the required shape.") from None


def completed(text: str, shape: type[BaseModel]) -> BaseModel:
    try:
        return shape.model_validate_json(text)
    except ValidationError as error:
        first = error
    value = loose_json(text)
    if value is None:
        raise first
    if shape is Craft:
        value = spoken(value)
    try:
        return shape.model_validate_json(json.dumps(value))
    except ValidationError as error:
        first = error
    if shape in FITTED and (fitted := fit(value, shape)) is not None:
        return fitted
    if shape is NextMove and settled(value):
        try:
            return shape.model_validate_json(json.dumps(value))
        except ValidationError as error:
            first = error
    for _ in range(FILL_ROUNDS):
        faults = [(found["type"], found["loc"]) for found in first.errors()]
        if not faults or not all(repaired(value, kind, place) for kind, place in faults):
            raise first
        try:
            return shape.model_validate_json(json.dumps(value))
        except ValidationError as error:
            first = error
    raise first


def spoken(value: object) -> object:
    if not isinstance(value, dict):
        return value
    answer = cast(dict[str, object], value)
    if answer.get("say"):
        return answer
    if "actions" in answer or "done" in answer or "verdict" in answer:
        return {**answer, "say": UNSAID}
    keys = frozenset(answer) - {"kind"}
    kind = next((name for name, wanted in ACTION_KEYS.items() if keys == wanted), None)
    if kind is None:
        return answer
    log.info("a model gave one %s action by itself, so VENOM takes it as the whole step", kind)
    return {"say": UNSAID, "actions": [{**answer, "kind": kind}]}


def loose_json(text: str) -> object | None:
    stripped = text.strip()
    try:
        return json.loads(stripped, strict=False)
    except ValueError:
        pass
    try:
        value, end = json.JSONDecoder(strict=False).raw_decode(stripped)
    except ValueError:
        return None
    rest = stripped[end:].lstrip()
    if rest.strip(" \t\r\n}]") == "":
        return value
    return loose_json(stripped[: end - 1] + rest) if rest.startswith(",") and stripped[end - 1] == "}" else None


def settled(value: object) -> bool:
    if not isinstance(value, dict):
        return False
    answer = cast(dict[str, object], value)
    chosen = answer.get("next")
    if not isinstance(chosen, dict) or cast(dict[str, object], chosen).get("kind") != "done":
        return False
    finish = cast(dict[str, object], chosen)
    filled = False
    if not str(finish.get("answer") or "").strip():
        finish["answer"] = "Done."
        filled = True
    if not str(answer.get("seen") or "").strip():
        answer["seen"] = "The job is finished."
        filled = True
    return filled


def repaired(value: object, kind: str, place: tuple[int | str, ...]) -> bool:
    if place[0] == "next" and "then" in place[1:3]:
        return unplanned(value)
    *path, last = place
    here = value
    passed: list[dict[str, object]] = []
    for step in path:
        if isinstance(here, dict):
            passed.append(cast(dict[str, object], here))
        if isinstance(here, dict) and isinstance(cast(dict[str, object], here).get(cast(str, step)), (dict, list)):
            here = cast(dict[str, object], here)[cast(str, step)]
        elif isinstance(here, list) and isinstance(step, int) and step < len(cast(list[object], here)):
            here = cast(list[object], here)[step]
    if not isinstance(here, dict):
        return False
    fields = cast(dict[str, object], here)
    name = cast(str, last)
    if kind == "literal_error" and name == "key" and fields.get("name") == "key" and "+" in str(fields.get("key")):
        keys = str(fields["key"])
        fields.clear()
        fields.update(name="shortcut", keys=keys, times=1)
        return True
    if name == "on" and kind in UNPLACED:
        fields[name] = None
        return True
    if name == "steps" and kind == "too_long" and isinstance(fields.get(name), list):
        fields[name] = cast(list[object], fields[name])[:MOST_STEPS]
        return True
    if kind in WRITTEN_OUT and isinstance(fields.get(name), str):
        inner = loose_json(cast(str, fields[name]))
        if isinstance(inner, (list, dict)):
            fields[name] = inner
            return True
        written = " ".join(cast(str, fields[name]).split())
        log.warning("could not read %s, which the model wrote as text: %s ... %s", name, written[:300], written[-160:])
    if kind == "missing" and name not in fields:
        fields[name] = None
        return True
    if kind == "extra_forbidden":
        holder = next((node for node in (fields, *reversed(passed)) if name in node), None)
        if holder is not None:
            del holder[name]
            return True
    return False


def unplanned(value: object) -> bool:
    chosen = cast(dict[str, object], value).get("next") if isinstance(value, dict) else None
    if not isinstance(chosen, dict):
        return False
    cast(dict[str, object], chosen).update(then=[], finish=None)
    return True


def broken(error: ValidationError) -> list[str]:
    return [f"{'.'.join(str(step) for step in found['loc'])} ({found['type']})" for found in error.errors()[:4]]


def done(completion: Completion, shape: type[BaseModel] | None) -> ReasoningDone:
    text = completion.text
    if shape is None:
        if not text.strip():
            raise ReasoningError("invalid_output", "The model returned an empty answer.")
    else:
        value = pointed(validated(text, shape), completion.model)
        if not coherent(value):
            log.warning("the answer of %s that contradicted itself began: %s", completion.model, " ".join(text.split())[:400])
            raise ReasoningError("invalid_output", "The model's answer contradicted itself.")
        if (junk := gibberish(value)) is not None:
            log.warning("%s wrote %r where a real sentence belongs", completion.model, junk)
            raise ReasoningError("invalid_output", "The model's answer was not made of real sentences.")
        text = value.model_dump_json(exclude_unset=True)
    return ReasoningDone(
        type="done",
        text=text,
        model=completion.model,
        stop_reason=completion.stop_reason,
        usage=TokenUsage(
            input_tokens=completion.input_tokens,
            output_tokens=completion.output_tokens,
            cost_micro_usd=completion.cost_micro_usd,
        ),
    )


def pointed(value: BaseModel, model: str) -> BaseModel:
    match value:
        case NextMove(next=MakeMove(move=ScreenClick(mark=mark, point=point) as click) as made) if mark is not None and point is not None:
            log.warning("%s gave a click both a mark and a point, so VENOM clicks the mark", model)
            return value.model_copy(update={"next": made.model_copy(update={"move": click.model_copy(update={"point": None})})})
        case _:
            return value


def coherent(value: BaseModel) -> bool:
    match value:
        case PlanDraft(steps=steps, cannot=cannot):
            return (cannot is None) != (not steps)
        case NextMove(next=MakeMove(move=ScreenClick(mark=mark, point=point))):
            return (mark is None) != (point is None)
        case TaughtHowTo(name=name, steps=steps, question=question):
            return question is not None or (name is not None and bool(steps))
        case _:
            return True


def gibberish(value: BaseModel) -> str | None:
    match value:
        case NextMove(next=GoalDone(answer=answer)):
            return answer if len(TOLD.findall(SAID_DONE.sub("", answer))) < 2 else None
        case NextMove(next=MakeMove(intent=intent, then=then)):
            said = [intent, *(sure.intent for sure in then)]
        case NextMove(next=AskUser(question=question)):
            said = [question]
        case _:
            said = []
    return next((text for text in said if not sentence(text)), None)


def sentence(text: str) -> bool:
    words = WORD.findall(text)
    return len(words) >= REAL_WORDS and sum(len(word) for word in words) >= REAL_LETTERS


def failed(error: ReasoningError) -> ReasoningFailed:
    return ReasoningFailed(type="failed", reason=error.reason, detail=error.detail)


def instructions(
    rules: str,
    memories: Sequence[MemoryContext],
    remembered: MemoryContext | None,
    connectors: Sequence[ConnectorService] | None = None,
) -> str:
    sections = [rules]
    if memories:
        sections.append("Remembered:\n" + "\n".join(listed(memory) for memory in memories))
    if remembered is not None:
        sections.append("Just saved:\n" + listed(remembered))
    if connectors is not None:
        sections.append("Connected services:\n" + ("\n".join(f"- {service} ({SERVICE_NAMES[service]})" for service in connectors) or "none"))
    return "\n\n".join(sections)


def listed(memory: MemoryContext) -> str:
    return f"- ({memory.type}, saved {memory.saved_at.date().isoformat()}) {memory.content}"


def with_pictures(turns: list[Turn], pictures: Sequence[str]) -> list[Turn]:
    if not pictures or not turns or turns[-1].role != "user":
        return turns
    last = turns[-1]
    return [*turns[:-1], Turn(last.role, last.text, (*last.pictures, *pictures))]


def with_video(turns: list[Turn], video: str | None) -> list[Turn]:
    if video is None or not turns or turns[-1].role != "user":
        return turns
    last = turns[-1]
    return [*turns[:-1], Turn(last.role, last.text, last.pictures, video)]


def to_turns(entries: Sequence[ConversationEntry]) -> list[Turn]:
    turns: list[Turn] = []
    for entry in entries:
        role = "user" if entry.speaker == "user" else "assistant"
        if not turns and role == "assistant":
            continue
        if turns and turns[-1].role == role:
            turns[-1] = Turn(role, f"{turns[-1].text}\n\n{entry.text}")
        else:
            turns.append(Turn(role, entry.text))
    return turns
