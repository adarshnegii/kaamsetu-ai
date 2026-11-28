import base64
import json
from dataclasses import dataclass
from datetime import timedelta

from sqlalchemy import select

from . import db
from .schemas import Role

class ApiError(Exception):
    def __init__(self, status, code, message, details=()):
        self.status = status
        self.body = {"error": {"code": code, "message": message, "details": list(details)}}

def missing():
    return ApiError(404, "not_found", "The requested record was not found.")

def forbidden():
    return ApiError(403, "forbidden", "This role cannot perform the requested operation.")

def conflict(code="invalid_transition", message="This action is unavailable in the current state."):
    return ApiError(409, code, message)

def invalid(field, message):
    return ApiError(422, "validation_error", "Invalid request.", [{"field": field, "message": message}])

@dataclass(frozen=True)
class Actor:
    role: Role
    id: str

def resolve_actor(connection, role, identifier, *, optional=False):
    if optional and role is None and identifier is None:
        return None
    for seed_id, seed_role, _ in db.IDENTITIES:
        if identifier == seed_id and role == seed_role:
            table = db.workers if seed_role == Role.worker else db.customers
            if db.one(connection, table, id=seed_id):
                return Actor(seed_role, seed_id)
    raise ApiError(401, "invalid_identity", "Select a valid demo identity.")

def require_role(actor, role):
    if actor.role != role:
        raise forbidden()

def scope(actor):
    if actor.role == Role.customer:
        return db.jobs.c.customer_id == actor.id
    return (db.jobs.c.worker_id == actor.id) & db.jobs.c.status.in_(db.JOB_STATES[1:])

def owned_job(connection, actor, identifier):
    job = connection.execute(
        db.jobs.select().where(db.jobs.c.id == identifier, scope(actor))
    ).mappings().first()
    if job is None:
        raise missing()
    return job

def related(connection, table, job, identifier):
    entry = db.one(connection, table, id=identifier, job_id=job.id)
    if entry is None:
        raise missing()
    return entry

def clock_view(connection):
    return {"mode": "simulated", "business_now": business_now(connection), "timezone": "Asia/Kolkata"}

def business_now(connection):
    provider = connection.get_execution_options().get("business_clock")
    if provider is not None:
        return provider()
    return db.one(connection, db.clock, id=db.CLOCK_ID).business_now

def pick(row, *fields):
    return {field: row[field] for field in fields}

def windows(connection, worker_id):
    table = db.availability
    return connection.execute(table.select().filter_by(worker_id=worker_id)
                              .order_by(table.c.starts_at, table.c.ends_at)).mappings().all()

def profile(connection, actor, identifier):
    worker = db.one(connection, db.workers, id=identifier)
    if worker is None or (worker.status == "draft" and actor != Actor(Role.worker, identifier)):
        raise missing()
    areas = connection.execute(
        select(db.areas.c.area).filter_by(worker_id=identifier).order_by(db.areas.c.area.desc())
    ).scalars().all()
    return {
        **pick(worker, "id", "display_name", "status", "profession", "experience_years", "base_area", "visit_fee_paise"),
        "service_areas": areas,
        "availability": [pick(w, "starts_at", "ends_at") for w in windows(connection, identifier)],
    }

def occupation(connection, worker_id):
    table = db.jobs
    return connection.execute(
        select(table.c.slot_start_at, table.c.slot_end_at)
        .where(table.c.worker_id == worker_id, table.c.status.in_(("booked", "completed")))
        .order_by(table.c.slot_start_at, table.c.slot_end_at)
    ).all()

def fits(start, end):
    return end >= start + db.HOUR

def match_window(connection, job, worker_id, now):
    occupied = occupation(connection, worker_id)
    for window in windows(connection, worker_id):
        start = max(db.instant(job.requested_start_at), db.instant(window.starts_at),
                    db.instant(now) + timedelta(milliseconds=1))
        end = db.instant(min(job.requested_end_at, window.ends_at))
        for busy_start, busy_end in occupied:
            if fits(start, min(end, db.instant(busy_start))):
                return True
            start = max(start, db.instant(busy_end))
        if fits(start, end):
            return True
    return False

def matching(connection, job, now):
    candidates = connection.execute(
        db.workers.select().join(db.areas, db.areas.c.worker_id == db.workers.c.id)
        .where(db.areas.c.area == job.service_area, db.workers.c.status == "published",
               db.workers.c.profession == job.profession)
        .order_by(db.workers.c.id)
    ).mappings()
    return [dict(worker_id=w.id, display_name=w.display_name, visit_fee_paise=w.visit_fee_paise)
            for w in candidates if match_window(connection, job, w.id, now)]

def validate_slot(connection, job, start, now):
    end = db.stamp(db.instant(start) + db.HOUR)
    if (not now < start or start < job.requested_start_at or end > job.requested_end_at
        or not any(w.starts_at <= start and end <= w.ends_at for w in windows(connection, job.worker_id))
        or any(start < busy_end and busy_start < end
               for busy_start, busy_end in occupation(connection, job.worker_id))):
        raise conflict("slot_unavailable", "Choose a free future 60-minute slot inside both windows.")
    return end

def job_entries(connection, table, job_id):
    return connection.execute(table.select().filter_by(job_id=job_id)
                              .order_by(table.c.created_at, table.c.id)).mappings().all()

def ledger(connection, job, entries=None):
    quote = related(connection, db.quotations, job, job.accepted_quotation_id)
    if entries is None:
        entries = job_entries(connection, db.transactions, job.id)
    cash = sum(entry.amount_paise if entry.kind == "cash_receipt" else -entry.amount_paise for entry in entries)
    return quote.amount_paise, cash, quote.amount_paise - cash

def job_detail(connection, actor, job):
    contact = None
    if job.worker_contact_consented_at and job.customer_contact_consented_at:
        table, identifier = ((db.customers, job.customer_id) if actor.role == Role.worker
                             else (db.workers, job.worker_id))
        contact = db.one(connection, table, id=identifier).contact
    quotes = sorted(job_entries(connection, db.quotations, job.id), key=lambda q: q.revision)
    review = db.one(connection, db.reviews, job_id=job.id)
    private = actor.role == Role.worker
    entries = job_entries(connection, db.transactions, job.id) if private else []
    drafts = job_entries(connection, db.drafts, job.id) if private else []
    return {
        **dict(job),
        "counterparty_contact": contact,
        "quotations": [pick(q, "id", "revision", "proposed_by_role", "amount_paise", "status", "accepted_at") for q in quotes],
        "transactions": [pick(t, "id", "kind", "amount_paise", "reverses_transaction_id") for t in entries],
        "outstanding_paise": ledger(connection, job, entries)[2] if private and job.status == "completed" else None,
        "review": pick(review, "id", "rating", "comment") if review else None,
        "reminder_drafts": [pick(d, "id", "amount_paise", "text", "status") for d in drafts],
    }

def visible_jobs(connection, actor, *, completed=False):
    stmt = db.jobs.select().where(scope(actor)).order_by(db.jobs.c.created_at.desc(), db.jobs.c.id.desc())
    if completed:
        stmt = stmt.where(db.jobs.c.status == "completed", db.jobs.c.accepted_quotation_id.is_not(None))
    return connection.execute(stmt).mappings().all()

def encode_cursor(route, actor, job):
    data = json.dumps([route, actor.role, actor.id, job.created_at, job.id], separators=(",", ":"))
    return base64.urlsafe_b64encode(data.encode()).decode().rstrip("=")

def page(rows, route, actor, limit, cursor):
    if cursor is not None:
        try:
            last = next(i for i, job in enumerate(rows) if encode_cursor(route, actor, job) == cursor)
        except StopIteration:
            raise invalid("query.cursor", "Use a valid cursor issued for this route and identity.") from None
        rows = rows[last + 1:]
    items = rows[:limit]
    return items, encode_cursor(route, actor, items[-1]) if len(rows) > limit else None

def earnings(connection, actor, limit=20, cursor=None):
    require_role(actor, Role.worker)
    rows = visible_jobs(connection, actor, completed=True)
    selected, next_cursor = page(rows, "earnings", actor, limit, cursor)
    totals = {job.id: ledger(connection, job) for job in rows}
    items = []
    for job in selected:
        accepted, cash, outstanding = totals[job.id]
        items.append(dict(job_id=job.id, accepted_amount_paise=accepted,
                          net_cash_paise=cash, outstanding_paise=outstanding))
    return dict(outstanding_paise=sum(t[2] for t in totals.values()),
                net_cash_paise=sum(t[1] for t in totals.values()), items=items, next_cursor=next_cursor)

def inr(paise):
    rupees, fraction = divmod(paise, 100)
    digits = str(rupees)
    groups = [digits[-3:]]
    digits = digits[:-3]
    while digits:
        groups.append(digits[-2:])
        digits = digits[:-2]
    return "₹" + ",".join(reversed(groups)) + (f".{fraction:02}" if fraction else "")
