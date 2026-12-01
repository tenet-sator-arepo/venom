import logging
from contextlib import aclosing
from time import perf_counter

from venom_contracts.engines import get_engine
from venom_contracts.models import (
    ConversationEntry,
    ReasoningDelta,
    ReasoningDone,
    ReasoningFailed,
    ReasoningRequest,
    StructuredOutput,
    TaughtHowTo,
    TeachDone,
    TeachFailed,
    TeachRequest,
)
from venom_contracts.prompts import get_prompt
from venom_orchestrator.engines import EngineCatalogue
from venom_reasoning.reasoner import Reasoner

log = logging.getLogger("venom.teach")

TEACH_TOKENS = 3000

type TeachReply = TeachDone | TeachFailed


class Teacher:
    def __init__(self, reasoner: Reasoner, catalogue: EngineCatalogue) -> None:
        self._reasoner = reasoner
        self._catalogue = catalogue

    async def teach(self, asked: TeachRequest) -> TeachReply:
        started = perf_counter()
        context = {"request_id": str(asked.request_id)}
        models = self._catalogue.models(asked.engine)
        if not models:
            log.warning("engine %s has no model available for teaching", asked.engine, extra=context)
            return TeachFailed(type="failed", reason="not_configured", detail=f"{get_engine(asked.engine).name} is not available right now. Choose another engine.")

        request = ReasoningRequest(
            request_id=asked.request_id,
            role="teach",
            prompt_version=get_prompt("teach").version,
            messages=lesson(asked),
            memories=[],
            remembered=None,
            connectors=None,
            picture=None,
            output=StructuredOutput(kind="structured", contract="TaughtHowTo"),
            max_output_tokens=TEACH_TOKENS,
        )
        async with aclosing(self._reasoner.reason(request, models)) as events:
            async for event in events:
                match event:
                    case ReasoningDone(text=text, model=model, usage=usage):
                        draft = TaughtHowTo.model_validate_json(text)
                        log.info(
                            "%s drafted a how-to of %d steps%s in %.1fs (%d tokens in, %d out, %d micro-dollars)",
                            model,
                            len(draft.steps),
                            " and asked a question" if draft.question is not None else "",
                            perf_counter() - started,
                            usage.input_tokens,
                            usage.output_tokens,
                            usage.cost_micro_usd,
                            extra=context,
                        )
                        return TeachDone(type="taught", draft=draft, model=model, usage=usage)
                    case ReasoningFailed(reason=reason, detail=detail):
                        log.warning("could not draft the how-to: %s", reason, extra=context)
                        return TeachFailed(type="failed", reason=reason, detail=detail)
                    case ReasoningDelta():
                        continue
        return TeachFailed(type="failed", reason="internal", detail="Drafting the how-to ended without a result.")


def lesson(asked: TeachRequest) -> list[ConversationEntry]:
    entries: list[ConversationEntry] = []
    if asked.draft is not None:
        entries.append(ConversationEntry(speaker="user", text="Your draft so far:\n" + drafted(asked.draft)))
    entries.extend(ConversationEntry(speaker=line.speaker, text=line.text) for line in asked.said)
    return entries


def drafted(draft: TaughtHowTo) -> str:
    lines = [f"Name: {draft.name or '(none yet)'}", f"App: {draft.app or '(none)'}"]
    lines.extend(f"{number}. {step.said}" for number, step in enumerate(draft.steps, start=1))
    return "\n".join(lines)
