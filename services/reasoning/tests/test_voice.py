import base64
import json
from collections.abc import Callable
from uuid import UUID

import httpx2
import openai
import pytest

from venom_contracts.models import HearRequest, SpeakRequest
from venom_reasoning.errors import ReasoningError
from venom_reasoning.voice import EAR, MOUTH, VOICE, OpenRouterVoice

pytestmark = pytest.mark.anyio

type Handler = Callable[[httpx2.Request], httpx2.Response]

REQUEST_ID = UUID("0199d2a0-7c1e-7a3b-9f2d-1a2b3c4d5e01")


def voice(handler: Handler, seen: list[httpx2.Request]) -> OpenRouterVoice:
    def record(request: httpx2.Request) -> httpx2.Response:
        seen.append(request)
        return handler(request)

    return OpenRouterVoice(
        openai.AsyncOpenAI(
            api_key="sk-or-test",
            base_url="https://openrouter.test/api/v1",
            max_retries=0,
            http_client=httpx2.AsyncClient(transport=httpx2.MockTransport(record)),
        )
    )


async def test_hears_the_words_and_reads_the_cost() -> None:
    seen: list[httpx2.Request] = []
    body = {"text": " Muraho, open my mail. ", "usage": {"seconds": 4, "cost": 0.000244}}
    reply = await voice(lambda _request: httpx2.Response(200, json=body), seen).hear(HearRequest(request_id=REQUEST_ID, audio="UklGRg=="))

    assert (reply.text, reply.model, reply.usage.cost_micro_usd) == ("Muraho, open my mail.", EAR, 244)
    assert seen[0].url.path == "/api/v1/audio/transcriptions"
    assert json.loads(seen[0].content) == {"model": EAR, "input_audio": {"data": "UklGRg==", "format": "wav"}}


async def test_speaks_and_counts_every_character() -> None:
    seen: list[httpx2.Request] = []
    sound = httpx2.Response(200, content=b"ID3 sound", headers={"content-type": "audio/mpeg"})
    reply = await voice(lambda _request: sound, seen).speak(SpeakRequest(request_id=REQUEST_ID, text="Done, buddy."))

    assert base64.b64decode(reply.audio) == b"ID3 sound"
    assert (reply.model, reply.usage.cost_micro_usd) == (MOUTH, 480)
    assert seen[0].url.path == "/api/v1/audio/speech"
    assert json.loads(seen[0].content) == {"model": MOUTH, "voice": VOICE, "input": "Done, buddy.", "response_format": "mp3"}


async def test_says_so_when_the_voice_is_away() -> None:
    away = voice(lambda _request: httpx2.Response(402, json={"error": {"message": "no credits"}}), [])
    with pytest.raises(ReasoningError):
        await away.hear(HearRequest(request_id=REQUEST_ID, audio="UklGRg=="))
    with pytest.raises(ReasoningError):
        await away.speak(SpeakRequest(request_id=REQUEST_ID, text="Hello"))


async def test_refuses_an_answer_without_words_or_sound() -> None:
    with pytest.raises(ReasoningError):
        await voice(lambda _request: httpx2.Response(200, json={}), []).hear(HearRequest(request_id=REQUEST_ID, audio="UklGRg=="))
    with pytest.raises(ReasoningError):
        await voice(lambda _request: httpx2.Response(200, content=b""), []).speak(SpeakRequest(request_id=REQUEST_ID, text="Hello"))
