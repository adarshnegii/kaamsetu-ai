import logging
import sqlite3
from contextlib import asynccontextmanager
from typing import Annotated

from fastapi import APIRouter, Depends, FastAPI, Query, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from sqlalchemy.exc import OperationalError, SQLAlchemyError
from starlette.concurrency import run_in_threadpool
from starlette.exceptions import HTTPException

from . import db, queries, responses, service
from .queries import ApiError
from .schemas import (
    ActionRequest, Clarification, Confirmation, Confirmed, PAYLOADS, ProposalOutcome, ReadOutcome,
    Role, VoiceRequest,
)

logger = logging.getLogger(__name__)
PREFIX = "/api/v1"

def identity(request, connection, *, optional=False):
    return queries.resolve_actor(connection, request.headers.get("X-Demo-Role"),
                                 request.headers.get("X-Demo-Actor-Id"), optional=optional)

def read_connection(request: Request):
    with db.transaction(request.app.state.engine) as connection:
        yield connection

Connection = Annotated[object, Depends(read_connection)]

def private_actor(request: Request, connection: Connection):
    return identity(request, connection)

Actor = Annotated[queries.Actor, Depends(private_actor)]
Limit = Annotated[int, Query(ge=1, le=100)]
router = APIRouter(prefix=PREFIX)

@router.get("/health", response_model=responses.Health)
def health():
    return {"status": "ok"}

@router.get("/ready", response_model=responses.Ready)
def ready(request: Request):
    try:
        with db.transaction(request.app.state.engine) as connection:
            if db.readiness(connection):
                return {"status": "ready"}
    except SQLAlchemyError:
        pass
    raise ApiError(503, "not_ready", "Demo data is unavailable. Retry after startup.")

@router.get("/time", response_model=responses.Clock)
def server_time(connection: Connection):
    return {"mode": "real", "business_now": queries.business_now(connection), "timezone": "Asia/Kolkata"}

@router.get("/demo/clock", response_model=responses.Clock)
def demo_clock(connection: Connection):
    if connection.get_execution_options().get("business_clock") is not None:
        raise ApiError(410, "demo_clock_retired", "Use the server time endpoint.")
    return queries.clock_view(connection)

@router.get("/demo/identities", response_model=responses.Identities)
def identities():
    return {"items": [dict(id=identifier, role=role, display_name=name)
                      for identifier, role, name in db.IDENTITIES]}

@router.get("/workers/{worker_id}/profile", response_model=responses.Profile)
def profile(worker_id: str, request: Request, connection: Connection):
    return queries.profile(connection, identity(request, connection, optional=True), worker_id)

@router.get("/jobs", response_model=responses.Jobs)
def jobs(connection: Connection, actor: Actor, limit: Limit = 20, cursor: str | None = None):
    items, next_cursor = queries.page(queries.visible_jobs(connection, actor), "jobs", actor, limit, cursor)
    return {"items": [queries.pick(job, "id", "status", "description", "created_at") for job in items],
            "next_cursor": next_cursor}

@router.get("/jobs/{job_id}", response_model=responses.JobDetail)
def job_detail(job_id: str, connection: Connection, actor: Actor):
    return queries.job_detail(connection, actor, queries.owned_job(connection, actor, job_id))

@router.get("/jobs/{job_id}/matches", response_model=responses.Matches)
def matches(job_id: str, connection: Connection, actor: Actor):
    queries.require_role(actor, Role.customer)
    job = queries.owned_job(connection, actor, job_id)
    if job.status != "requested":
        raise queries.conflict()
    return {"items": queries.matching(connection, job, queries.business_now(connection))}

@router.get("/notifications", response_model=responses.Notifications)
def notifications(connection: Connection, actor: Actor):
    queries.require_role(actor, Role.customer)
    table = db.notifications
    rows = connection.execute(table.select().where(table.c.customer_id == actor.id)
                              .order_by(table.c.created_at.desc(), table.c.id.desc()).limit(50)).mappings()
    return {"items": [queries.pick(row, "id", "job_id", "worker_name", "amount_paise", "created_at")
                      for row in rows]}

@router.get("/earnings", response_model=responses.Earnings)
def earnings(connection: Connection, actor: Actor, limit: Limit = 20, cursor: str | None = None):
    return queries.earnings(connection, actor, limit, cursor)

def write_request(request, raw, schema, operation):
    with db.transaction(request.app.state.engine, write=True) as connection:
        actor = identity(request, connection)
        key = service.key_value(request.headers.get("Idempotency-Key"))
        data, canonical = service.decode_request(raw)
        parsed = service.validate(schema, data)
        if isinstance(parsed, ActionRequest):
            payload = service.validate(PAYLOADS[parsed.kind], parsed.payload, ("payload",))
            callback = lambda: (201, service.prepare(connection, actor, parsed.kind, payload))
        else:
            callback = lambda: (200, operation(connection, actor, parsed))
        status, body = service.idempotent(connection, actor, key, request.url.path, canonical, callback)
    return JSONResponse(body, status_code=status)

@router.post("/voice/interpret", response_model=Clarification | ProposalOutcome | ReadOutcome)
async def interpret(request: Request):
    return await run_in_threadpool(write_request, request, await request.body(), VoiceRequest, service.interpret)

@router.post("/action-proposals", status_code=201, response_model=ProposalOutcome)
async def prepare(request: Request):
    return await run_in_threadpool(write_request, request, await request.body(), ActionRequest, None)

@router.post("/action-proposals/{proposal_id}/confirm", response_model=Confirmed)
async def confirm(proposal_id: str, request: Request):
    def execute(connection, actor, _):
        return service.confirm(connection, actor, proposal_id)
    return await run_in_threadpool(write_request, request, await request.body(), Confirmation, execute)

def cache_headers(request, response):
    path = request.url.path
    profile_path = path.startswith(f"{PREFIX}/workers/") and path.endswith("/profile")
    if profile_path:
        response.headers["Vary"] = "X-Demo-Role, X-Demo-Actor-Id"
    if (profile_path or path in (f"{PREFIX}/demo/clock", f"{PREFIX}/time")
        or path.startswith(tuple(f"{PREFIX}/{route}" for route in ("jobs", "notifications", "earnings", "voice", "action-proposals")))
        or "X-Demo-Role" in request.headers or "X-Demo-Actor-Id" in request.headers):
        response.headers["Cache-Control"] = "no-store"
    return response

def create_app(database_path=None, *, clock=db.now):
    @asynccontextmanager
    async def lifespan(app):
        engine = db.make_engine(database_path).execution_options(business_clock=clock)
        app.state.engine = engine
        try:
            try:
                await run_in_threadpool(db.initialize, engine)
            except SQLAlchemyError:
                logger.error("Demo database initialization failed")
            yield
        finally:
            engine.dispose()

    app = FastAPI(title="KaamSetu API", lifespan=lifespan)
    app.include_router(router)

    @app.middleware("http")
    async def apply_cache_policy(request, call_next):
        try:
            response = await call_next(request)
        except Exception as exc:
            logger.error("Unexpected %s failure on method %s", type(exc).__name__, request.method)
            response = JSONResponse({"error": {"code": "internal_error", "message": "An internal error occurred.",
                                               "details": []}}, status_code=500)
        return cache_headers(request, response)

    @app.exception_handler(ApiError)
    async def api_error(request, exc):
        return JSONResponse(exc.body, status_code=exc.status)

    @app.exception_handler(RequestValidationError)
    async def request_error(request, exc):
        return await api_error(request, service.validation_error(exc.errors()))

    @app.exception_handler(HTTPException)
    async def http_error(request, exc):
        return await api_error(request, ApiError(exc.status_code, "not_found", str(exc.detail)))

    @app.exception_handler(OperationalError)
    async def database_error(request, exc):
        code = getattr(exc.orig, "sqlite_errorcode", 0) & 255
        if code in (sqlite3.SQLITE_BUSY, sqlite3.SQLITE_LOCKED):
            return await api_error(request, ApiError(503, "database_busy", "Database is busy. Retry the same request."))
        return await api_error(request, ApiError(500, "internal_error", "An internal error occurred."))

    return app

app = create_app()
