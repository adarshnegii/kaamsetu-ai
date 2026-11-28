from collections.abc import Callable
from dataclasses import dataclass
from zoneinfo import ZoneInfo

from sqlalchemy.engine import Connection, RowMapping

from . import db
from .queries import (
    Actor, ApiError, business_now, clock_view, conflict, inr, invalid, ledger, matching, missing,
    owned_job, related, require_role, validate_slot,
)
from .schemas import Kind, PAYLOADS, Role

IST = ZoneInfo("Asia/Kolkata")
WORKER_ACTIONS = {
    Kind.publish_profile, Kind.propose_slot, Kind.propose_quote, Kind.complete_job, Kind.record_cash,
    Kind.reverse_cash, Kind.create_reminder_draft, Kind.approve_reminder_draft,
}
CUSTOMER_ACTIONS = {Kind.create_job, Kind.invite_worker, Kind.confirm_slot, Kind.submit_review}

@dataclass
class Action:
    connection: Connection
    actor: Actor
    time: str
    job: RowMapping | None

    def state(self, *statuses):
        if self.job.status not in statuses:
            raise conflict()

    def update_job(self, **values):
        version = self.job.version + 1
        db.update(self.connection, db.jobs, self.job.id, version=version, **values)
        return {"job_id": self.job.id, "version": version}

    def transition(self, status, **values):
        return {**self.update_job(status=status, **values), "status": status}

@dataclass
class PreparedAction:
    summary: str
    execute: Callable[[], dict]

HANDLERS = {}

def handles(kind):
    def register(handler):
        HANDLERS[kind] = handler
        return handler
    return register

def readback_slot(value):
    return db.instant(value).astimezone(IST).strftime("%d %b %Y, %H:%M IST")

@handles(Kind.publish_profile)
def publish_profile(action, payload):
    worker = db.one(action.connection, db.workers, id=action.actor.id)
    if worker.status != "draft":
        raise conflict()
    windows = sorted((w.starts_at, w.ends_at) for w in payload.availability)
    if not any(end > action.time for _, end in windows):
        raise invalid("payload.availability", "Provide at least one window ending in the future.")
    merged = []
    for start, end in windows:
        if merged and start <= merged[-1][1]:
            merged[-1] = (merged[-1][0], max(end, merged[-1][1]))
        else:
            merged.append((start, end))

    def execute():
        version = worker.version + 1
        values = payload.model_dump(mode="json", exclude={"availability", "service_areas"})
        db.update(action.connection, db.workers, worker.id, status="published", version=version, **values)
        for table in (db.areas, db.availability):
            action.connection.execute(table.delete().where(table.c.worker_id == worker.id))
        for area in payload.service_areas:
            db.insert(action.connection, db.areas, worker_id=worker.id, area=area)
        for start, end in merged:
            db.insert(action.connection, db.availability, id=db.new_id("availability"),
                      worker_id=worker.id, starts_at=start, ends_at=end)
        return dict(worker_id=worker.id, status="published", version=version)

    areas = ", ".join(area.value.replace("_", " ") for area in payload.service_areas)
    times = "; ".join(f"{readback_slot(start)} to {readback_slot(end)}" for start, end in merged)
    return PreparedAction(
        f"Publish {payload.display_name}, {payload.profession} in {payload.base_area}, "
        f"{payload.experience_years} years of experience, {inr(payload.visit_fee_paise)} visit fee, "
        f"serving {areas}, available {times}?", execute,
    )

@handles(Kind.create_job)
def create_job(action, payload):
    start, end = payload.requested_start_at, payload.requested_end_at
    if payload.schedule_mode == "immediate":
        if start is not None or end is not None:
            raise invalid("payload.schedule_mode", "Immediate requests use the next three hours from confirmation.")
        start, end = action.time, db.stamp(db.instant(action.time) + 3 * db.HOUR)
    elif start is None or start <= action.time:
        raise invalid("payload.requested_start_at", "Choose a start date and time in the future (IST).")
    if end is None or db.instant(end) - db.instant(start) < db.HOUR:
        raise invalid("payload.requested_end_at", "Allow at least 60 minutes.")

    def execute():
        identifier = db.new_id("job")
        db.insert(action.connection, db.jobs, id=identifier, status="requested",
                  customer_id=action.actor.id, description=payload.description, profession=payload.profession,
                  service_area=payload.service_area, requested_start_at=start, requested_end_at=end)
        return dict(job_id=identifier, status="requested", version=1)

    timing = ("within three hours of confirmation" if payload.schedule_mode == "immediate"
              else f"from {readback_slot(start)} to {readback_slot(end)}")
    return PreparedAction(
        f"Request a {payload.profession} for {payload.description} in {payload.service_area} {timing}?", execute,
    )

@handles(Kind.invite_worker)
def invite_worker(action, payload):
    action.state("requested")
    if not db.one(action.connection, db.workers, id=payload.worker_id):
        raise missing()
    worker = next((w for w in matching(action.connection, action.job, action.time)
                   if w["worker_id"] == payload.worker_id), None)
    if worker is None:
        raise conflict("slot_unavailable", "This worker no longer matches the request.")
    return PreparedAction(
        f"Invite {worker['display_name']} for {action.job.description} with a "
        f"{inr(worker['visit_fee_paise'])} visit fee?",
        lambda: action.transition("invited", worker_id=payload.worker_id, visit_fee_paise=worker["visit_fee_paise"]),
    )

@handles(Kind.propose_slot)
def propose_slot(action, payload):
    action.state("invited")
    end = validate_slot(action.connection, action.job, payload.slot_start_at, action.time)
    return PreparedAction(
        f"Propose {readback_slot(payload.slot_start_at)} for {action.job.description}?",
        lambda: action.transition("slot_proposed", slot_start_at=payload.slot_start_at, slot_end_at=end),
    )

@handles(Kind.confirm_slot)
def confirm_slot(action, payload):
    action.state("slot_proposed")
    validate_slot(action.connection, action.job, action.job.slot_start_at, action.time)
    return PreparedAction(
        f"Confirm the {readback_slot(action.job.slot_start_at)} slot for {action.job.description}?",
        lambda: action.transition("slot_confirmed"),
    )

def pending_quote(action, quotation_id):
    quote = related(action.connection, db.quotations, action.job, quotation_id)
    action.state("slot_confirmed")
    if quote.status != "pending":
        raise conflict()
    if quote.proposed_by_role == action.actor.role:
        raise conflict(message="Only the opposite participant may respond to this quotation.")
    return quote

def quote_action(action, amount, previous=None):
    if amount < action.job.visit_fee_paise:
        raise invalid("payload.amount_paise", f"Include the {inr(action.job.visit_fee_paise)} visit fee.")

    def execute():
        identifier = db.new_id("quote")
        if previous:
            db.update(action.connection, db.quotations, previous.id, status="superseded")
        db.insert(action.connection, db.quotations, id=identifier, job_id=action.job.id,
                  revision=previous.revision + 1 if previous else 1,
                  proposed_by_role=action.actor.role, amount_paise=amount, status="pending")
        return {**action.update_job(), "quotation_id": identifier, "quotation_status": "pending"}

    verb = "Counter with" if previous else "Quote"
    return PreparedAction(f"{verb} {inr(amount)} inclusive for {action.job.description}?", execute)

@handles(Kind.propose_quote)
def propose_quote(action, payload):
    action.state("slot_confirmed")
    if db.one(action.connection, db.quotations, job_id=action.job.id):
        raise conflict()
    return quote_action(action, payload.amount_paise)

@handles(Kind.counter_quote)
def counter_quote(action, payload):
    return quote_action(action, payload.amount_paise, pending_quote(action, payload.quotation_id))

@handles(Kind.accept_quote)
def accept_quote(action, payload):
    quote = pending_quote(action, payload.quotation_id)
    validate_slot(action.connection, action.job, action.job.slot_start_at, action.time)

    def execute():
        db.update(action.connection, db.quotations, quote.id, status="accepted", accepted_at=db.now())
        return {**action.transition("booked", accepted_quotation_id=quote.id),
                "quotation_id": quote.id, "quotation_status": "accepted"}

    return PreparedAction(
        f"Accept {inr(quote.amount_paise)} inclusive and book {action.job.description} for "
        f"{readback_slot(action.job.slot_start_at)}?", execute,
    )

@handles(Kind.consent_contact)
def consent_contact(action, payload):
    action.state("booked", "completed")
    field = f"{action.actor.role}_contact_consented_at"
    if action.job[field]:
        raise conflict("consent_already_granted", "You already granted contact consent for this job.")
    other = "customer" if action.actor.role == Role.worker else "worker"
    shared = action.job[f"{other}_contact_consented_at"] is not None
    return PreparedAction(
        f"Allow contact sharing after both participants consent for {action.job.description}?",
        lambda: {**action.update_job(**{field: db.now()}), "contact_shared": shared},
    )

@handles(Kind.advance_demo_clock)
def advance_clock(action, payload):
    if action.connection.get_execution_options().get("business_clock") is not None:
        raise ApiError(410, "demo_clock_retired", "Booking uses server time.")
    action.state("booked")
    start = action.job.slot_start_at
    if start <= action.time:
        raise conflict("clock_not_forward", "Simulated time has already reached this slot.")

    def execute():
        db.update(action.connection, db.clock, db.CLOCK_ID, business_now=start)
        return clock_view(action.connection)

    return PreparedAction(f"Advance simulated time to {readback_slot(start)} for {action.job.description}?", execute)

@handles(Kind.complete_job)
def complete_job(action, payload):
    action.state("booked")
    if action.time < action.job.slot_start_at:
        raise conflict(message="The booked slot has not started yet.")
    amount = related(action.connection, db.quotations, action.job, action.job.accepted_quotation_id).amount_paise
    return PreparedAction(
        f"Complete {action.job.description} at the agreed total of {inr(amount)}?",
        lambda: action.transition("completed"),
    )

def cash_entry(action, kind, amount, outstanding, reverses=None):
    identifier = db.new_id("txn")
    db.insert(action.connection, db.transactions, id=identifier, job_id=action.job.id,
              worker_id=action.actor.id, kind=kind, amount_paise=amount, reverses_transaction_id=reverses)
    return {**action.update_job(), "transaction_id": identifier, "outstanding_paise": outstanding}

@handles(Kind.record_cash)
def record_cash(action, payload):
    action.state("completed")
    _, _, outstanding = ledger(action.connection, action.job)
    if payload.amount_paise > outstanding:
        raise conflict("amount_exceeds_outstanding", f"Only {inr(outstanding)} is outstanding.")
    return PreparedAction(
        f"Record {inr(payload.amount_paise)} cash for {action.job.description}, with "
        f"{inr(outstanding - payload.amount_paise)} remaining?",
        lambda: cash_entry(action, "cash_receipt", payload.amount_paise, outstanding - payload.amount_paise),
    )

@handles(Kind.reverse_cash)
def reverse_cash(action, payload):
    original = related(action.connection, db.transactions, action.job, payload.transaction_id)
    action.state("completed")
    if (original.kind != "cash_receipt" or original.worker_id != action.actor.id
        or db.one(action.connection, db.transactions, reverses_transaction_id=original.id)):
        raise conflict(message="Select an unreversed receipt recorded by this worker.")
    _, _, outstanding = ledger(action.connection, action.job)
    return PreparedAction(
        f"Reverse the {inr(original.amount_paise)} cash receipt for {action.job.description}?",
        lambda: cash_entry(action, "cash_reversal", original.amount_paise, outstanding + original.amount_paise, original.id),
    )

@handles(Kind.submit_review)
def submit_review(action, payload):
    action.state("completed")
    if db.one(action.connection, db.reviews, job_id=action.job.id):
        raise conflict("review_already_exists", "This job already has a review.")

    def execute():
        identifier = db.new_id("review")
        db.insert(action.connection, db.reviews, id=identifier, customer_id=action.actor.id,
                  **payload.model_dump(mode="json"))
        return {**action.update_job(), "review_id": identifier}

    return PreparedAction(f"Submit a {payload.rating}-star review for {action.job.description}? {payload.comment}", execute)

@handles(Kind.create_reminder_draft)
def create_reminder(action, payload):
    action.state("completed")
    _, _, outstanding = ledger(action.connection, action.job)
    if outstanding <= 0:
        raise conflict(message="A reminder requires a positive outstanding balance.")
    customer = db.one(action.connection, db.customers, id=action.job.customer_id)
    description = action.job.description[:1].lower() + action.job.description[1:]
    text = f"Hello {customer.display_name}, {inr(outstanding)} is outstanding for your {description}."

    def execute():
        identifier = db.new_id("draft")
        db.insert(action.connection, db.drafts, id=identifier, job_id=action.job.id, worker_id=action.actor.id,
                  amount_paise=outstanding, text=text, status="draft", job_version=action.job.version + 1)
        return {**action.update_job(), "draft_id": identifier, "status": "draft"}

    return PreparedAction(f"Create a local reminder draft? {text}", execute)

@handles(Kind.approve_reminder_draft)
def approve_reminder(action, payload):
    draft = related(action.connection, db.drafts, action.job, payload.draft_id)
    action.state("completed")
    if draft.worker_id != action.actor.id:
        raise missing()
    if draft.status != "draft":
        raise conflict()
    _, _, outstanding = ledger(action.connection, action.job)
    if draft.job_version != action.job.version or outstanding <= 0 or draft.amount_paise != outstanding:
        raise conflict("stale_proposal", "The job changed. Create a new reminder draft.")

    ledger_revision = len(action.connection.execute(
        db.transactions.select().where(db.transactions.c.job_id == action.job.id)
    ).all())
    if db.one(action.connection, db.notifications, job_id=action.job.id, ledger_revision=ledger_revision):
        raise conflict("reminder_already_sent", "A reminder for this balance has already been sent.")

    def execute():
        worker = db.one(action.connection, db.workers, id=action.actor.id)
        identifier = db.new_id("notification")
        db.insert(action.connection, db.notifications, id=identifier, customer_id=action.job.customer_id,
                  job_id=action.job.id, worker_id=worker.id, worker_name=worker.display_name,
                  draft_id=draft.id, amount_paise=outstanding, ledger_revision=ledger_revision)
        db.update(action.connection, db.drafts, draft.id, status="approved", approved_at=db.now())
        return {**action.update_job(), "draft_id": draft.id, "status": "approved", "notification_id": identifier}

    return PreparedAction(f"Send this reminder in KaamSetu? {draft.text}", execute)

def action_scope(connection, actor, kind, payload):
    if kind in WORKER_ACTIONS:
        require_role(actor, Role.worker)
    if kind in CUSTOMER_ACTIONS:
        require_role(actor, Role.customer)
    if kind == Kind.publish_profile:
        version = db.one(connection, db.workers, id=actor.id).version
        job = None
    elif kind == Kind.create_job:
        version = None
        job = None
    else:
        job = owned_job(connection, actor, payload.job_id)
        version = job.version
    return Action(connection, actor, business_now(connection), job), version
