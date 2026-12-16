import base64
import logging
from typing import Protocol

import openai

from venom_contracts.models import HearReply, HearRequest, SpeakReply, SpeakRequest, TokenUsage
from venom_reasoning.errors import ReasoningError
from venom_reasoning.openrouter_provider import entry, translate

log = logging.getLogger("venom.voice")

EAR = "elevenlabs/scribe-v2"
MOUTH = "elevenlabs/eleven-v4-turbo"
VOICE = "brian"
MICRO_PER_CHARACTER = 40
HEARD_CHARACTERS = 4000


class Voice(Protocol):
    async def hear(self, asked: HearRequest) -> HearReply: ...

    async def speak(self, asked: SpeakRequest) -> SpeakReply: ...


class OpenRouterVoice:
    def __init__(self, client: openai.AsyncOpenAI) -> None:
        self._client = client

    async def hear(self, asked: HearRequest) -> HearReply:
        body = {"model": EAR, "input_audio": {"data": asked.audio, "format": "wav"}}
        try:
            answer = await self._client.post("/audio/transcriptions", body=body, cast_to=object)
        except openai.APIError as error:
            raise translate(error) from error
        text = entry(answer, "text")
        if not isinstance(text, str):
            raise ReasoningError("invalid_output", "The listening model did not return any words.")
        cost = entry(entry(answer, "usage"), "cost")
        spent = round(cost * 1_000_000) if isinstance(cost, int | float) and cost >= 0 else 0
        log.info("heard %d characters (%d micro-dollars)", len(text), spent, extra={"request_id": str(asked.request_id)})
        return HearReply(text=text.strip()[:HEARD_CHARACTERS], model=EAR, usage=used(spent))

    async def speak(self, asked: SpeakRequest) -> SpeakReply:
        try:
            answer = await self._client.audio.speech.create(model=MOUTH, voice=VOICE, input=asked.text, response_format="mp3")
        except openai.APIError as error:
            raise translate(error) from error
        sound = answer.content
        if not sound:
            raise ReasoningError("invalid_output", "The voice came back empty.")
        spent = len(asked.text) * MICRO_PER_CHARACTER
        log.info("said %d characters (%d micro-dollars)", len(asked.text), spent, extra={"request_id": str(asked.request_id)})
        return SpeakReply(audio=base64.b64encode(sound).decode("ascii"), model=MOUTH, usage=used(spent))


def used(cost_micro_usd: int) -> TokenUsage:
    return TokenUsage(input_tokens=0, output_tokens=0, cost_micro_usd=cost_micro_usd)
