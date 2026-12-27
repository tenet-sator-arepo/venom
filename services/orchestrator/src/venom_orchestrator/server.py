import asyncio
import json
from collections.abc import AsyncGenerator, Awaitable, Callable, Coroutine
from contextlib import aclosing, asynccontextmanager, suppress

from pydantic import BaseModel, ValidationError
from starlette.applications import Starlette
from starlette.requests import Request
from starlette.responses import JSONResponse, Response, StreamingResponse
from starlette.routing import Route

from venom_contracts.models import AvailableEngines, BlueprintRequest, ComprehendRequest, CraftRequest, DigestRequest, DoctorReply, EmbeddingFailure, EmbeddingRequest, GuardRequest, HearRequest, JudgeRequest, LearnRequest, MoveRequest, MoveStarted, NextMove, ResolveRequest, SearchRequest, SetupRequest, SpeakRequest, TeachRequest, TurnRequest, WatchRequest
from venom_orchestrator.embedding import EmbeddingService
from venom_orchestrator.moves import MoveChooser, MoveReply
from venom_orchestrator.teach import Teacher
from venom_orchestrator.turns import Orchestrator
from venom_reasoning.errors import ReasoningError
from venom_reasoning.voice import Voice

NDJSON = "application/x-ndjson"
HEARTBEAT_SECONDS = 15.0

type Background = Callable[[], Coroutine[object, object, None]]
type Diagnose = Callable[[], Awaitable[DoctorReply]]


def create_app(
    orchestrator: Orchestrator,
    embeddings: EmbeddingService,
    chooser: MoveChooser,
    teacher: Teacher,
    background: Background | None = None,
    diagnose: Diagnose | None = None,
    voice: Voice | None = None,
) -> Starlette:
    async def turns(request: Request) -> Response:
        try:
            turn = TurnRequest.model_validate_json(await request.body())
        except ValidationError as error:
            return invalid(error)
        return StreamingResponse(lines(orchestrator, turn), media_type=NDJSON, headers={"cache-control": "no-store"})

    async def moves(request: Request) -> Response:
        try:
            asked = MoveRequest.model_validate_json(await request.body())
        except ValidationError as error:
            return invalid(error)
        return StreamingResponse(choosing(chooser, asked), media_type=NDJSON, headers={"cache-control": "no-store"})

    async def teach(request: Request) -> Response:
        try:
            asked = TeachRequest.model_validate_json(await request.body())
        except ValidationError as error:
            return invalid(error)
        reply = await teacher.teach(asked)
        return Response(reply.model_dump_json(), media_type="application/json", headers={"cache-control": "no-store"})

    async def judge(request: Request) -> Response:
        try:
            asked = JudgeRequest.model_validate_json(await request.body())
        except ValidationError as error:
            return invalid(error)
        reply = await orchestrator.judge(asked)
        return Response(reply.model_dump_json(), media_type="application/json", headers={"cache-control": "no-store"})

    async def guard(request: Request) -> Response:
        try:
            asked = GuardRequest.model_validate_json(await request.body())
        except ValidationError as error:
            return invalid(error)
        reply = await orchestrator.guard(asked)
        return Response(reply.model_dump_json(), media_type="application/json", headers={"cache-control": "no-store"})

    async def comprehend(request: Request) -> Response:
        try:
            asked = ComprehendRequest.model_validate_json(await request.body())
        except ValidationError as error:
            return invalid(error)
        reply = await orchestrator.comprehend(asked)
        return Response(reply.model_dump_json(), media_type="application/json", headers={"cache-control": "no-store"})

    async def setup(request: Request) -> Response:
        try:
            asked = SetupRequest.model_validate_json(await request.body())
        except ValidationError as error:
            return invalid(error)
        return patient(orchestrator.workshop.setup(asked))

    async def blueprint(request: Request) -> Response:
        try:
            asked = BlueprintRequest.model_validate_json(await request.body())
        except ValidationError as error:
            return invalid(error)
        return patient(orchestrator.workshop.blueprint(asked))

    async def craft(request: Request) -> Response:
        try:
            asked = CraftRequest.model_validate_json(await request.body())
        except ValidationError as error:
            return invalid(error)
        return patient(orchestrator.workshop.craft(asked))

    async def digest(request: Request) -> Response:
        try:
            asked = DigestRequest.model_validate_json(await request.body())
        except ValidationError as error:
            return invalid(error)
        reply = await orchestrator.digest(asked)
        return Response(reply.model_dump_json(), media_type="application/json", headers={"cache-control": "no-store"})

    async def watch(request: Request) -> Response:
        try:
            asked = WatchRequest.model_validate_json(await request.body())
        except ValidationError as error:
            return invalid(error)
        reply = await orchestrator.watch(asked)
        return Response(reply.model_dump_json(), media_type="application/json", headers={"cache-control": "no-store"})

    async def learn(request: Request) -> Response:
        try:
            asked = LearnRequest.model_validate_json(await request.body())
        except ValidationError as error:
            return invalid(error)
        reply = await orchestrator.learn(asked)
        return Response(reply.model_dump_json(), media_type="application/json", headers={"cache-control": "no-store"})

    async def search(request: Request) -> Response:
        try:
            asked = SearchRequest.model_validate_json(await request.body())
        except ValidationError as error:
            return invalid(error)
        reply = await orchestrator.search(asked)
        return Response(reply.model_dump_json(), media_type="application/json", headers={"cache-control": "no-store"})

    async def resolve(request: Request) -> Response:
        try:
            asked = ResolveRequest.model_validate_json(await request.body())
        except ValidationError as error:
            return invalid(error)
        reply = await orchestrator.resolve(asked)
        return Response(reply.model_dump_json(), media_type="application/json", headers={"cache-control": "no-store"})

    async def doctor(_request: Request) -> Response:
        reply = DoctorReply(blocker=None) if diagnose is None else await diagnose()
        return Response(reply.model_dump_json(), media_type="application/json", headers={"cache-control": "no-store"})

    async def embed(request: Request) -> Response:
        try:
            asked = EmbeddingRequest.model_validate_json(await request.body())
        except ValidationError as error:
            return invalid(error)
        try:
            result = await embeddings.embed(asked)
        except ReasoningError as error:
            failure = EmbeddingFailure(error=error.reason, detail=error.detail)
            return Response(failure.model_dump_json(), status_code=503, media_type="application/json")
        return Response(result.model_dump_json(), media_type="application/json", headers={"cache-control": "no-store"})

    async def hear(request: Request) -> Response:
        try:
            asked = HearRequest.model_validate_json(await request.body())
        except ValidationError as error:
            return invalid(error)
        return Response(status_code=503) if voice is None else await told(voice.hear(asked))

    async def speak(request: Request) -> Response:
        try:
            asked = SpeakRequest.model_validate_json(await request.body())
        except ValidationError as error:
            return invalid(error)
        return Response(status_code=503) if voice is None else await told(voice.speak(asked))

    async def engines(_request: Request) -> Response:
        available = AvailableEngines(available=orchestrator.catalogue.available())
        return Response(available.model_dump_json(), media_type="application/json", headers={"cache-control": "no-store"})

    async def health(_request: Request) -> Response:
        return JSONResponse({"status": "ok"})

    @asynccontextmanager
    async def lifespan(_app: Starlette) -> AsyncGenerator[None]:
        task = None if background is None else asyncio.create_task(background())
        try:
            yield
        finally:
            if task is not None:
                task.cancel()
                with suppress(asyncio.CancelledError):
                    await task

    return Starlette(
        routes=[
            Route("/v1/turns", turns, methods=["POST"]),
            Route("/v1/moves", moves, methods=["POST"]),
            Route("/v1/teach", teach, methods=["POST"]),
            Route("/v1/judge", judge, methods=["POST"]),
            Route("/v1/guard", guard, methods=["POST"]),
            Route("/v1/resolve", resolve, methods=["POST"]),
            Route("/v1/comprehend", comprehend, methods=["POST"]),
            Route("/v1/setup", setup, methods=["POST"]),
            Route("/v1/blueprint", blueprint, methods=["POST"]),
            Route("/v1/craft", craft, methods=["POST"]),
            Route("/v1/watch", watch, methods=["POST"]),
            Route("/v1/learn", learn, methods=["POST"]),
            Route("/v1/search", search, methods=["POST"]),
            Route("/v1/digest", digest, methods=["POST"]),
            Route("/v1/doctor", doctor, methods=["GET"]),
            Route("/v1/engines", engines, methods=["GET"]),
            Route("/v1/voice/hear", hear, methods=["POST"]),
            Route("/v1/voice/speak", speak, methods=["POST"]),
            Route("/v1/embeddings", embed, methods=["POST"]),
            Route("/healthz", health, methods=["GET"]),
        ],
        lifespan=lifespan,
    )


async def told(work: Awaitable[BaseModel]) -> Response:
    try:
        reply = await work
    except ReasoningError as error:
        failure = EmbeddingFailure(error=error.reason, detail=error.detail)
        return Response(failure.model_dump_json(), status_code=503, media_type="application/json")
    return Response(reply.model_dump_json(), media_type="application/json", headers={"cache-control": "no-store"})


def invalid(error: ValidationError) -> Response:
    issues = json.loads(error.json(include_url=False, include_input=False, include_context=False))
    return JSONResponse({"error": "invalid_request", "issues": issues}, status_code=400)


async def choosing(chooser: MoveChooser, asked: MoveRequest) -> AsyncGenerator[str]:
    ready: asyncio.Queue[MoveStarted | MoveReply | None] = asyncio.Queue()

    def begun(first: NextMove) -> None:
        ready.put_nowait(MoveStarted(type="started", next=first))

    work = asyncio.create_task(chooser.choose(asked, begun))
    work.add_done_callback(lambda _done: ready.put_nowait(None))
    try:
        while (event := await ready.get()) is not None:
            yield event.model_dump_json() + "\n"
        yield (await work).model_dump_json() + "\n"
    finally:
        work.cancel()


async def lines(orchestrator: Orchestrator, turn: TurnRequest) -> AsyncGenerator[str]:
    async with aclosing(orchestrator.run(turn)) as events:
        async for event in events:
            yield event.model_dump_json() + "\n"


def patient(work: Coroutine[object, object, BaseModel]) -> StreamingResponse:
    return StreamingResponse(heartbeat(work), media_type="application/json", headers={"cache-control": "no-store"})


async def heartbeat(work: Coroutine[object, object, BaseModel], every: float = HEARTBEAT_SECONDS) -> AsyncGenerator[str]:
    thinking = asyncio.ensure_future(work)
    try:
        yield " "
        while not (await asyncio.wait({thinking}, timeout=every))[0]:
            yield " "
        yield (await thinking).model_dump_json()
    finally:
        thinking.cancel()
