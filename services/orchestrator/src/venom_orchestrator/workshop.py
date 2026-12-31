import logging
import time
from collections.abc import Sequence
from contextlib import aclosing

from venom_contracts.models import Blueprint, BlueprintDone, BlueprintRequest, ConversationEntry, Craft, CraftDone, CraftRequest, ReasoningDelta, ReasoningDone, ReasoningFailed, ReasoningRequest, Setup, SetupDone, SetupRequest, StructuredOutput, TokenUsage
from venom_contracts.prompts import get_prompt
from venom_reasoning.reasoner import Reasoner

from venom_orchestrator.engines import EngineCatalogue

log = logging.getLogger("venom.workshop")

ENTRY_ROOM = 16_000
BLUEPRINT_TOKENS = 24_000
CRAFT_TOKENS = 32_000
SETUP_TOKENS = 6000
TELL_SECONDS = 30.0
WRITTEN = {"blueprint": "plan", "setup": "choices"}
FACTS_IN_ONE = 40
PLAN_PART = 15_000
PICTURES = "The pictures attached are what your last look showed, in the order its results name them."
UNSEEN = "VENOM cannot look at pictures right now, so what you looked at is not attached. Never say how it looks; prove what can be measured."


def said(text: str) -> ConversationEntry:
    return ConversationEntry(speaker="user", text=text[:ENTRY_ROOM])


def cost(usage: TokenUsage) -> str:
    return f"{usage.cost_micro_usd / 1_000_000:.4f} USD"


def on_computer(computer: str) -> list[ConversationEntry]:
    return [said(f"Her computer:\n{computer}")] if computer else []


def setup_messages(asked: SetupRequest) -> list[ConversationEntry]:
    return [said(f"The job she wrote:\n{asked.job}\n\nHer notes and what VENOM already understood:\n{asked.notes or 'None.'}"), *on_computer(asked.computer)]


def blueprint_messages(asked: BlueprintRequest) -> list[ConversationEntry]:
    entries = [said(f"The job she wrote:\n{asked.job}\n\nHer notes and what VENOM already understood:\n{asked.notes or 'None.'}")]
    entries.extend(on_computer(asked.computer))
    entries.extend(said(f"Source: {source.name}\n\n{source.text}") for source in asked.sources)
    if asked.adding is not None:
        plan = asked.adding.plan
        entries.extend(said(f"The plan already under way:\n{plan[first : first + PLAN_PART]}") for first in range(0, len(plan), PLAN_PART))
        entries.append(said(f"What she added now:\n{asked.adding.words}\n\nAnswer only with what changes."))
    return entries


def craft_messages(asked: CraftRequest, *, seeing: bool = True) -> list[ConversationEntry]:
    entries = [said(f"The job she wrote:\n{asked.job}\n\nThe stack: {asked.stack}\n\nHow it is started: {asked.run}")]
    if asked.notes:
        entries.append(said(f"Her notes, her answers and what she said while VENOM worked, oldest first. They stay true for the whole job, and the newest words win:\n{asked.notes}"))
    for first in range(0, len(asked.facts), FACTS_IN_ONE):
        lines = [f"{first + number}. {fact}" for number, fact in enumerate(asked.facts[first : first + FACTS_IN_ONE], 1)]
        entries.append(said("Facts the product must answer:\n" + "\n".join(lines)))
    entries.extend(on_computer(asked.computer))
    if asked.finished:
        entries.append(said("Already finished and checked:\n" + newest([f"- {line}" for line in asked.finished], ENTRY_ROOM - 100)))
    entries.append(said(f"The files in the project folder:\n{asked.tree or 'The folder is empty.'}"))
    if asked.keys:
        entries.append(said("Keys in .env, by name only:\n" + "\n".join(f"- {key.key} ({key.name}): {'filled in' if key.ready else 'still empty'}" for key in asked.keys)))
    you = "You are the builder of this piece." if asked.role == "builder" else "You are the checker of this piece. Change nothing."
    entries.append(said(f"{you}\nPart: {asked.part}\nPiece: {asked.piece.name}\n\nTask: {asked.piece.task}\n\nProof: {asked.piece.proof}"))
    if asked.keep:
        entries.append(said(f"Your notebook for this job:\n{asked.keep}"))
    if asked.todo:
        entries.append(said("Your list for this piece:\n" + "\n".join(f"{number}. [{'done' if item.done else 'open'}] {item.what}" for number, item in enumerate(asked.todo, 1))))
    if asked.feedback:
        entries.append(said(f"The checker did not accept your last work on this piece. Fix every point, then prove it again:\n{asked.feedback}"))
    for number, step in enumerate(asked.history, 1):
        entries.append(said(f"Your step {number}: {step.say}\nResults:\n{step.results}"))
    if asked.pictures:
        entries.append(said(PICTURES if seeing else UNSEEN))
    return entries


def newest(lines: Sequence[str], room: int) -> str:
    kept: list[str] = []
    used = 0
    for line in reversed(lines):
        used += len(line) + 1
        if used > room:
            break
        kept.append(line)
    return "\n".join(reversed(kept))


class Workshop:
    def __init__(self, reasoner: Reasoner, catalogue: EngineCatalogue) -> None:
        self._reasoner = reasoner
        self._catalogue = catalogue

    async def setup(self, asked: SetupRequest) -> SetupDone | ReasoningFailed:
        context = {"request_id": str(asked.request_id)}
        request = ReasoningRequest(
            request_id=asked.request_id,
            role="setup",
            prompt_version=get_prompt("setup").version,
            messages=setup_messages(asked),
            memories=[],
            remembered=None,
            connectors=None,
            picture=None,
            output=StructuredOutput(kind="structured", contract="Setup"),
            max_output_tokens=SETUP_TOKENS,
        )
        ended = await self._ask(request, self._catalogue.build_models())
        if isinstance(ended, ReasoningFailed):
            log.warning("could not prepare the choices for the job: %s", ended.reason, extra=context)
            return ended
        setup = Setup.model_validate_json(ended.text)
        log.info("%s found %d ways to make the job and %d things to download, cost %s", ended.model, len(setup.ways), len(setup.gets), cost(ended.usage), extra=context)
        return SetupDone(type="ready", setup=setup, model=ended.model, usage=ended.usage)

    async def blueprint(self, asked: BlueprintRequest) -> BlueprintDone | ReasoningFailed:
        context = {"request_id": str(asked.request_id)}
        request = ReasoningRequest(
            request_id=asked.request_id,
            role="blueprint",
            prompt_version=get_prompt("blueprint").version,
            messages=blueprint_messages(asked),
            memories=[],
            remembered=None,
            connectors=None,
            picture=None,
            output=StructuredOutput(kind="structured", contract="Blueprint"),
            max_output_tokens=BLUEPRINT_TOKENS,
        )
        ended = await self._ask(request, self._catalogue.check_models())
        if isinstance(ended, ReasoningFailed):
            log.warning("could not plan the job: %s", ended.reason, extra=context)
            return ended
        blueprint = Blueprint.model_validate_json(ended.text)
        pieces = sum(len(part.pieces) for part in blueprint.parts)
        log.info("%s planned the job as a %s: %d facts, %d parts, %d pieces, %d keys, %d things left for the user, %d proposals, cost %s", ended.model, blueprint.kind, len(blueprint.facts), len(blueprint.parts), pieces, len(blueprint.needs), len(blueprint.remains), len(blueprint.ideas), cost(ended.usage), extra=context)
        return BlueprintDone(type="planned", blueprint=blueprint, model=ended.model, usage=ended.usage)

    async def craft(self, asked: CraftRequest) -> CraftDone | ReasoningFailed:
        context = {"request_id": str(asked.request_id)}
        wanted = self._catalogue.build_models if asked.role == "builder" else self._catalogue.check_models
        seers = wanted(seeing=True) if asked.pictures else ()
        request = ReasoningRequest(
            request_id=asked.request_id,
            role="craft",
            prompt_version=get_prompt("craft").version,
            messages=craft_messages(asked, seeing=bool(seers)),
            memories=[],
            remembered=None,
            connectors=None,
            picture=None,
            pictures=asked.pictures if seers else [],
            output=StructuredOutput(kind="structured", contract="Craft"),
            max_output_tokens=CRAFT_TOKENS,
        )
        ended = await self._ask(request, seers or wanted())
        if isinstance(ended, ReasoningFailed):
            log.warning("the %s could not think: %s", asked.role, ended.reason, extra=context)
            return ended
        craft = Craft.model_validate_json(ended.text)
        verdict = "" if craft.verdict is None else ", passed" if craft.verdict.passed else f", {len(craft.verdict.fixes)} things to fix"
        log.info('%s as the %s of "%s": %s (%d actions%s%s), cost %s', ended.model, asked.role, asked.piece.name, craft.say, len(craft.actions), ", says done" if craft.done else "", verdict, cost(ended.usage), extra=context)
        return CraftDone(type="crafted", craft=craft, model=ended.model, usage=ended.usage)

    async def _ask(self, request: ReasoningRequest, models: Sequence[str]) -> ReasoningDone | ReasoningFailed:
        async with aclosing(self._reasoner.reason(request, models)) as events:
            written, told = 0, time.monotonic()
            async for event in events:
                match event:
                    case ReasoningDone() | ReasoningFailed():
                        return event
                    case ReasoningDelta(text=text):
                        written += len(text)
                        if time.monotonic() - told >= TELL_SECONDS:
                            told = time.monotonic()
                            log.info("still writing the %s: %d letters so far", WRITTEN.get(request.role, "next step"), written, extra={"request_id": str(request.request_id)})
        return ReasoningFailed(type="failed", reason="internal", detail="The workshop's thought ended without a result.")
