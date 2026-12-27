import asyncio
import logging
import re
import ssl
from collections.abc import AsyncGenerator, Awaitable, Callable, Mapping
from dataclasses import dataclass
from typing import cast

import openai
import truststore
from openai.types import CompletionUsage
from openai.types.chat import (
    ChatCompletionChunk,
    ChatCompletionContentPartParam,
    ChatCompletionContentPartTextParam,
    ChatCompletionMessage,
    ChatCompletionMessageParam,
    ChatCompletionNamedToolChoiceParam,
    ChatCompletionToolChoiceOptionParam,
    ChatCompletionToolParam,
)
from pydantic import BaseModel

from venom_contracts.models import DoctorReply
from venom_reasoning.errors import ReasoningError
from venom_reasoning.provider import Completion, ModelCall, ProviderEvent, TextChunk, Thinking, Turn

log = logging.getLogger("venom.reasoning")

OPENROUTER_URL = "https://openrouter.ai/api/v1"
RESPOND_TOOL = "respond"
FENCED = re.compile(r"(?:```(?:json)?\s*)?(?P<body>\{.*\})(?:\s*```)?", re.DOTALL)
ATTRIBUTION = {"HTTP-Referer": "https://github.com/opera-rota/venom", "X-Title": "VENOM"}
DEFINITIONS = "#/$defs/"
DROPPED = frozenset({"discriminator", "$defs"})
UNCOUNTED_FAMILIES = ("google/",)
COUNTED = frozenset({"minItems", "maxItems", "uniqueItems", "minLength", "maxLength", "pattern", "format", "minimum", "maximum", "exclusiveMinimum", "exclusiveMaximum", "multipleOf"})
YOUR_TURN = "That is everything so far. Answer now, as your instructions say."
CACHED_FAMILIES = ("anthropic/",)
EPHEMERAL = {"type": "ephemeral"}
ENOUGH_CREDIT = 1.0
CREDITS_PAGE = "openrouter.ai/settings/credits"
REACH_SECONDS = 8.0

type Reach = Callable[[str, int], Awaitable[None]]

uncosted: set[str] = set()


@dataclass(frozen=True, slots=True)
class ListedModel:
    tools: bool
    sees: bool
    watches: bool = False


def create_client(api_key: str, base_url: str = OPENROUTER_URL) -> openai.AsyncOpenAI:
    return openai.AsyncOpenAI(
        api_key=api_key,
        base_url=base_url,
        default_headers=ATTRIBUTION,
        max_retries=1,
        timeout=openai.Timeout(120.0, connect=10.0),
        http_client=openai.DefaultAsyncHttpxClient(verify=trusted_context()),
    )


def trusted_context() -> ssl.SSLContext:
    return truststore.SSLContext(ssl.PROTOCOL_TLS_CLIENT)


async def reach_securely(host: str, port: int) -> None:
    _, writer = await asyncio.wait_for(asyncio.open_connection(host, port, ssl=trusted_context(), server_hostname=host), REACH_SECONDS)
    writer.close()


class OpenRouterProvider:
    def __init__(self, client: openai.AsyncOpenAI, reach: Reach = reach_securely) -> None:
        self._client = client
        self._reach = reach
        self._unforced: set[str] = set()

    async def diagnose(self) -> DoctorReply:
        address = self._client.base_url
        try:
            await self._reach(address.host, address.port or 443)
        except ssl.SSLCertVerificationError:
            return DoctorReply(blocker="company")
        except OSError:
            return DoctorReply(blocker="offline")
        try:
            await self._client.get("/key", cast_to=object)
        except openai.AuthenticationError:
            return DoctorReply(blocker="key")
        except openai.APIConnectionError:
            return DoctorReply(blocker="offline")
        except openai.APIError:
            return DoctorReply(blocker="models")
        balance = await self._balance()
        if balance is not None and balance < ENOUGH_CREDIT:
            return DoctorReply(blocker="credit", balance=round(balance, 2))
        return DoctorReply(blocker="models", balance=None if balance is None else round(balance, 2))

    async def stream(self, call: ModelCall) -> AsyncGenerator[ProviderEvent]:
        try:
            if call.schema is None:
                async for event in self._text(call):
                    yield event
            else:
                async for event in self._structured(call, call.schema):
                    yield event
        except openai.APIError as error:
            if isinstance(error, openai.APIStatusError) and error.status_code < 500:
                log.warning("%s turned the request down (%d): %s", call.model, error.status_code, error.message)
            if isinstance(error, openai.APIStatusError) and error.status_code == 402:
                raise await self._unpaid(error) from error
            raise translate(error) from error

    async def _unpaid(self, error: openai.APIStatusError) -> ReasoningError:
        balance = await self._balance()
        if in_flight(error) and (balance is None or balance >= ENOUGH_CREDIT):
            return ReasoningError("rate_limited", "The models are busy with other requests right now.")
        return ReasoningError("refused", out_of_credit(balance))

    async def _balance(self) -> float | None:
        try:
            answer = await self._client.get("/credits", cast_to=object)
        except openai.APIError:
            return None
        data = entry(answer, "data")
        total, used = entry(data, "total_credits"), entry(data, "total_usage")
        if not isinstance(total, int | float) or not isinstance(used, int | float):
            return None
        return max(0.0, float(total) - float(used))

    async def _text(self, call: ModelCall) -> AsyncGenerator[ProviderEvent]:
        stream = await self._client.chat.completions.create(
            model=call.model,
            messages=to_messages(call),
            max_tokens=call.max_output_tokens,
            timeout=patience(call),
            extra_body=searching(call),
            stream=True,
        )
        parts: list[str] = []
        model = call.model
        stop_reason: str | None = None
        usage: CompletionUsage | None = None
        async with stream:
            async for chunk in stream:
                refuse_stream_error(chunk)
                model = chunk.model or model
                usage = chunk.usage or usage
                for choice in chunk.choices:
                    stop_reason = choice.finish_reason or stop_reason
                    text = choice.delta.content
                    if text:
                        parts.append(text)
                        yield TextChunk(text)
                    elif extra(choice.delta).get("reasoning"):
                        yield Thinking()
        input_tokens, output_tokens, cost = measured(usage, model)
        yield Completion(
            text="".join(parts),
            model=model,
            stop_reason=stop_reason,
            input_tokens=input_tokens,
            output_tokens=output_tokens,
            cost_micro_usd=cost,
        )

    async def _structured(self, call: ModelCall, schema: Mapping[str, object]) -> AsyncGenerator[ProviderEvent]:
        tool: ChatCompletionToolParam = {
            "type": "function",
            "function": {
                "name": RESPOND_TOOL,
                "description": "Give the whole answer in exactly the required shape. This is the only tool there is: every action goes inside this answer and is never called by its own name.",
                "parameters": accepted(call.model, portable(schema)),
            },
        }
        forced: ChatCompletionNamedToolChoiceParam = {"type": "function", "function": {"name": RESPOND_TOOL}}
        if call.model not in self._unforced:
            try:
                async for event in self._answering(call, tool, forced):
                    yield event
                return
            except openai.BadRequestError as error:
                if "tool_choice" not in error.message:
                    raise
                self._unforced.add(call.model)
                log.info("%s will not be made to use the answer tool, so VENOM offers it the tool instead", call.model)
        async for event in self._answering(call, tool, "auto"):
            yield event

    async def _answering(self, call: ModelCall, tool: ChatCompletionToolParam, choice: ChatCompletionToolChoiceOptionParam) -> AsyncGenerator[ProviderEvent]:
        if not call.drafted:
            yield await self._answer(call, tool, choice)
            return
        stream = await self._client.chat.completions.create(
            model=call.model,
            messages=to_messages(call),
            max_tokens=call.max_output_tokens,
            timeout=patience(call),
            extra_body=searching(call),
            tools=[tool],
            tool_choice=choice,
            parallel_tool_calls=False,
            stream=True,
        )
        written: list[str] = []
        content: list[str] = []
        model = call.model
        stop_reason: str | None = None
        usage: CompletionUsage | None = None
        async with stream:
            async for chunk in stream:
                refuse_stream_error(chunk)
                model = chunk.model or model
                usage = chunk.usage or usage
                for option in chunk.choices:
                    stop_reason = option.finish_reason or stop_reason
                    pieces = [piece.function.arguments for piece in option.delta.tool_calls or () if piece.index == 0 and piece.function is not None and piece.function.arguments]
                    for piece in pieces:
                        written.append(piece)
                        yield TextChunk(piece)
                    content.append(option.delta.content or "")
                    if not pieces:
                        yield Thinking()
        input_tokens, output_tokens, cost = measured(usage, model)
        text = "".join(written) or unfenced("".join(content))
        if text is None:
            raise unanswered(output_tokens if stop_reason == "length" else None)
        yield Completion(text=text, model=model, stop_reason=stop_reason, input_tokens=input_tokens, output_tokens=output_tokens, cost_micro_usd=cost)

    async def _answer(self, call: ModelCall, tool: ChatCompletionToolParam, choice: ChatCompletionToolChoiceOptionParam) -> Completion:
        response = await self._client.chat.completions.create(
            model=call.model,
            messages=to_messages(call),
            max_tokens=call.max_output_tokens,
            timeout=patience(call),
            extra_body=searching(call),
            tools=[tool],
            tool_choice=choice,
            parallel_tool_calls=False,
        )
        input_tokens, output_tokens, cost = measured(response.usage, response.model or call.model)
        for option in response.choices:
            if (text := answered(option.message)) is not None:
                return Completion(
                    text=text,
                    model=response.model or call.model,
                    stop_reason=option.finish_reason,
                    input_tokens=input_tokens,
                    output_tokens=output_tokens,
                    cost_micro_usd=cost,
                )
        raise unanswered(output_tokens if any(option.finish_reason == "length" for option in response.choices) else None)


def unanswered(ran_out_at: int | None) -> ReasoningError:
    if ran_out_at is not None:
        return ReasoningError("invalid_output", f"The model ran out of room after {ran_out_at} tokens, before it gave its answer.")
    return ReasoningError("invalid_output", "The model gave an empty answer instead of the required shape.")


def answered(message: ChatCompletionMessage) -> str | None:
    for tool_call in message.tool_calls or ():
        if tool_call.type == "function" and tool_call.function.name == RESPOND_TOOL:
            return tool_call.function.arguments
    return unfenced(message.content or "")


def unfenced(text: str) -> str | None:
    content = text.strip()
    written = FENCED.search(content)
    if written is not None:
        return written["body"]
    return content or None


def portable(schema: Mapping[str, object]) -> dict[str, object]:
    definitions = schema.get("$defs")
    named: Mapping[str, object] = cast(Mapping[str, object], definitions) if isinstance(definitions, Mapping) else {}
    return inlined(schema, named)


def accepted(model: str, schema: dict[str, object]) -> dict[str, object]:
    return uncounted(schema) if model.startswith(UNCOUNTED_FAMILIES) else schema


def uncounted(schema: Mapping[str, object]) -> dict[str, object]:
    return {key: lighter(value) for key, value in schema.items() if key not in COUNTED or not isinstance(value, bool | int | float | str)}


def lighter(value: object) -> object:
    match value:
        case Mapping():
            return uncounted(cast(Mapping[str, object], value))
        case list():
            return [lighter(item) for item in cast(list[object], value)]
        case _:
            return value


def inlined(schema: Mapping[str, object], named: Mapping[str, object]) -> dict[str, object]:
    reference = schema.get("$ref")
    if isinstance(reference, str) and reference.startswith(DEFINITIONS):
        target = named.get(reference.removeprefix(DEFINITIONS))
        if isinstance(target, Mapping):
            rest = {key: value for key, value in schema.items() if key != "$ref"}
            return inlined({**cast(Mapping[str, object], target), **rest}, named)
    return {("anyOf" if key == "oneOf" else key): plain(value, named) for key, value in schema.items() if key not in DROPPED and not (key == "title" and isinstance(value, str))}


def plain(value: object, named: Mapping[str, object]) -> object:
    match value:
        case Mapping():
            return inlined(cast(Mapping[str, object], value), named)
        case list():
            return [plain(item, named) for item in cast(list[object], value)]
        case _:
            return value


async def listed_models(client: openai.AsyncOpenAI) -> dict[str, ListedModel]:
    try:
        listed: dict[str, ListedModel] = {}
        async for model in await client.models.list():
            details = extra(model)
            supported = details.get("supported_parameters")
            architecture = details.get("architecture")
            inputs = cast(Mapping[str, object], architecture).get("input_modalities") if isinstance(architecture, Mapping) else None
            listed[model.id] = ListedModel(
                tools=isinstance(supported, list) and "tools" in supported,
                sees=isinstance(inputs, list) and "image" in inputs,
                watches=isinstance(inputs, list) and "video" in inputs,
            )
        return listed
    except openai.APIError as error:
        raise translate(error) from error


def searching(call: ModelCall) -> dict[str, object] | None:
    return None if call.web is None else {"plugins": [{"id": "web", "engine": "exa", "max_results": call.web}]}


def patience(call: ModelCall) -> openai.Timeout | openai.NotGiven:
    return openai.NOT_GIVEN if call.seconds is None else openai.Timeout(call.seconds, connect=10.0)


def to_messages(call: ModelCall) -> list[ChatCompletionMessageParam]:
    messages: list[ChatCompletionMessageParam] = [system_message(call)]
    messages.extend(to_message(turn) for turn in call.turns)
    if messages[-1]["role"] == "assistant":
        messages.append({"role": "user", "content": YOUR_TURN})
    return messages


def system_message(call: ModelCall) -> ChatCompletionMessageParam:
    if not call.model.startswith(CACHED_FAMILIES):
        return {"role": "system", "content": call.system}
    kept = cast(ChatCompletionContentPartTextParam, {"type": "text", "text": call.system, "cache_control": EPHEMERAL})
    return {"role": "system", "content": [kept]}


def to_message(turn: Turn) -> ChatCompletionMessageParam:
    match turn.role:
        case "user" if turn.pictures or turn.video is not None:
            parts: list[ChatCompletionContentPartParam] = [{"type": "text", "text": turn.text}]
            parts.extend({"type": "image_url", "image_url": {"url": f"data:image/jpeg;base64,{picture}", "detail": "high"}} for picture in turn.pictures)
            if turn.video is not None:
                parts.append(cast(ChatCompletionContentPartParam, {"type": "video_url", "video_url": {"url": turn.video}}))
            return {"role": "user", "content": parts}
        case "user":
            return {"role": "user", "content": turn.text}
        case "assistant":
            return {"role": "assistant", "content": turn.text}


def extra(model: BaseModel) -> dict[str, object]:
    return model.model_extra or {}


def refuse_stream_error(chunk: ChatCompletionChunk) -> None:
    failure = extra(chunk).get("error")
    if failure is not None or any(str(choice.finish_reason) == "error" for choice in chunk.choices):
        raise ReasoningError("unavailable", "The model stopped with an error while answering.")


def measured(usage: CompletionUsage | None, model: str) -> tuple[int, int, int]:
    if usage is None:
        return 0, 0, priced(None, model)
    return usage.prompt_tokens, usage.completion_tokens, priced(extra(usage).get("cost"), model)


def priced(cost: object, model: str) -> int:
    if isinstance(cost, int | float) and cost >= 0:
        return round(cost * 1_000_000)
    if model not in uncosted:
        uncosted.add(model)
        log.warning("%s does not say what its answers cost, so they count as free", model)
    return 0


def entry(value: object, key: str) -> object:
    return cast(dict[str, object], value).get(key) if isinstance(value, dict) else None


def in_flight(error: openai.APIStatusError) -> bool:
    told = entry(error.body, "error") or error.body
    return entry(entry(told, "metadata"), "reason") == "in_flight_budget_exhausted"


def out_of_credit(balance: float | None) -> str:
    if balance is None:
        return f"Ooh, I am out of thinking power for now, buddy: VENOM's model account has run out of credit. Add credit at {CREDITS_PAGE}, then say carry on."
    return f"Ooh, I am out of thinking power for now, buddy: your OpenRouter balance is ${balance:.2f}, too little for my next move. Add credit at {CREDITS_PAGE}, then say carry on."


def translate(error: openai.APIError) -> ReasoningError:
    match error:
        case openai.APITimeoutError():
            return ReasoningError("timeout", "The model took too long to answer.")
        case openai.APIConnectionError():
            return ReasoningError("unavailable", "The model service could not be reached.")
        case openai.AuthenticationError():
            return ReasoningError("refused", "Ooh, the model service did not accept VENOM's key, buddy, so I cannot think right now. The OpenRouter key needs checking.")
        case openai.APIStatusError(status_code=402):
            return ReasoningError("refused", "Ooh, I am out of thinking power for now, buddy: VENOM's model account has run out of credit and needs more before I can carry on.")
        case openai.RateLimitError():
            return ReasoningError("rate_limited", "The model service is busy right now.")
        case openai.NotFoundError():
            return ReasoningError("unavailable", "This model is not available right now.")
        case openai.APIStatusError(status_code=status) if status >= 500:
            return ReasoningError("unavailable", "The model service is having a problem right now.")
        case openai.APIStatusError():
            return ReasoningError("refused", "The model service could not accept this request.", other_model=True)
        case _:
            return ReasoningError("unavailable", "The model stopped with an error while answering.")
