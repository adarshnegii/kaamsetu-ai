import hashlib
import json
from datetime import timedelta
from uuid import UUID

from pydantic import ValidationError

from . import db, voice
from .actions import HANDLERS, action_scope
from .queries import ApiError, business_now, conflict, invalid, missing, owned_job
from .schemas import PAYLOADS, Confirmed, Kind, Proposal, ProposalOutcome, VoiceContext

def validation_error(errors, prefix=()):
    details = []
    for entry in errors:
        location = prefix + tuple(entry["loc"])
        field = ".".join(str(part) for part in location if part != "body") or "body"
        message = "Required" if entry["type"] == "missing" else entry["msg"]
        details.append({"field": field, "message": message})
    return ApiError(422, "validation_error", "Invalid request.", details)

def validate(schema, value, prefix=()):
    try:
        return schema.model_validate(value)
    except ValidationError as exc:
        raise validation_error(exc.errors(), prefix) from None

def unique_object(pairs):
    result = {}
    for key, value in pairs:
        if key in result:
            raise ValueError("Duplicate JSON property")
        result[key] = value
    return result

def reject_number(_):
    raise ValueError("Expected integer JSON numbers")

def decode_request(raw):
    try:
        data = json.loads(raw.decode("utf-8"), object_pairs_hook=unique_object,
                          parse_float=reject_number, parse_constant=reject_number)
        canonical = json.dumps(data, ensure_ascii=False, sort_keys=True, separators=(",", ":")).encode("utf-8")
    except (ValueError, UnicodeError, RecursionError):
        raise invalid("body", "Use valid UTF-8 JSON with unique fields and integer numbers.") from None
    return data, canonical

def key_value(raw):
    if raw is None:
        raise invalid("headers.Idempotency-Key", "Required")
    try:
        value = UUID(raw)
        if str(value) != raw.lower():
            raise ValueError()
    except ValueError:
        raise invalid("headers.Idempotency-Key", "Expected a UUID.") from None
    return str(value)

def idempotent(connection, actor, key, path, canonical, run):
    fingerprint = hashlib.sha256(b"POST\n" + path.encode("utf-8") + b"\n" + canonical).hexdigest()
    owner = dict(actor_role=actor.role, actor_id=actor.id, key=key)
    record = db.one(connection, db.keys, **owner)
    if record is not None:
        if record.fingerprint != fingerprint:
            raise conflict("idempotency_conflict", "Use the original request or a new idempotency key.")
        return record.http_status, record.response_json
    status, response = run()
    db.insert(connection, db.keys, id=db.new_id("key"), **owner,
              fingerprint=fingerprint, http_status=status, response_json=response)
    return status, response

def actor_proposal(connection, actor, identifier):
    proposal = db.one(connection, db.proposals, id=identifier, actor_role=actor.role, actor_id=actor.id)
    if proposal is None:
        raise missing()
    return proposal

def ensure_pending(proposal, now):
    if proposal.state == "executed":
        raise conflict("already_executed", "This proposal has already executed.")
    if proposal.state == "superseded":
        raise conflict("superseded_proposal", "Confirm the replacement proposal instead.")
    if now >= proposal.expires_at:
        raise ApiError(410, "expired_proposal", "Prepare and confirm a fresh proposal.")

def ensure_version(proposal, version):
    if proposal.target_version != version:
        raise conflict("stale_proposal", "The job changed. Refresh and confirm a new proposal.")

def prepare(connection, actor, kind, payload, replaces=None):
    action, version = action_scope(connection, actor, kind, payload)
    if replaces is not None:
        ensure_pending(replaces, action.time)
        ensure_version(replaces, version)
    prepared = HANDLERS[kind](action, payload)
    proposal = Proposal(
        id=db.new_id("proposal"), kind=kind, payload=payload.model_dump(mode="json", exclude_unset=True),
        target_version=version, expires_at=db.stamp(db.instant(action.time) + timedelta(minutes=30)),
        summary=prepared.summary,
    )
    db.insert(connection, db.proposals, actor_role=actor.role, actor_id=actor.id, state="pending",
              **proposal.model_dump(mode="json", exclude={"summary"}))
    if replaces is not None:
        db.update(connection, db.proposals, replaces.id, state="superseded")
    return ProposalOutcome(proposal=proposal).model_dump(mode="json")

def confirm(connection, actor, identifier):
    proposal = actor_proposal(connection, actor, identifier)
    ensure_pending(proposal, business_now(connection))
    kind = Kind(proposal.kind)
    payload = PAYLOADS[kind].model_validate(proposal.payload)
    action, version = action_scope(connection, actor, kind, payload)
    ensure_version(proposal, version)
    result = HANDLERS[kind](action, payload).execute()
    db.update(connection, db.proposals, identifier, state="executed", result=result)
    return Confirmed(proposal_id=identifier, kind=kind, result=result).model_dump(mode="json")

def interpret(connection, actor, request):
    context = request.context or VoiceContext()
    job = owned_job(connection, actor, context.job_id) if context.job_id else None
    pending = actor_proposal(connection, actor, context.pending_proposal_id) if context.pending_proposal_id else None
    if pending is not None:
        pending_job_id = pending.payload.get("job_id")
        if pending_job_id:
            pending_job = owned_job(connection, actor, pending_job_id)
            if job and job.id != pending_job.id:
                raise invalid("context.pending_proposal_id", "Select a proposal for this job.")
    result = voice.interpret(connection, actor, request, context, job, pending, business_now(connection))
    if isinstance(result, dict):
        return result
    kind, raw_payload, replaces = result
    return prepare(connection, actor, kind, validate(PAYLOADS[kind], raw_payload, ("payload",)), replaces)
