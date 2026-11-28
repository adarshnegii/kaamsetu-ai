import os
from contextlib import contextmanager
from datetime import datetime, timedelta, timezone
from pathlib import Path
from uuid import uuid4

from sqlalchemy import (
    CheckConstraint, Column, ForeignKey, Index, Integer, MetaData, Table, Text,
    UniqueConstraint, create_engine, event,
)
from sqlalchemy.types import JSON

from .schemas import Area, Kind, Profession, Role

metadata = MetaData()
SEED_NOW = "2030-01-15T10:00:00.000Z"
SEED_START = "2030-01-15T11:30:00.000Z"
SEED_END = "2030-01-15T14:30:00.000Z"
CLOCK_ID = "demo_clock"
HOUR = timedelta(hours=1)

def stamp(value):
    return value.astimezone(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")

def instant(value):
    return datetime.fromisoformat(value)

def now():
    return stamp(datetime.now(timezone.utc))

def new_id(prefix):
    return f"{prefix}_{uuid4().hex}"

def string(name, *, nullable=False):
    return Column(name, Text, nullable=nullable)

def fk(name, target, *, nullable=False, primary_key=False):
    return Column(name, Text, ForeignKey(target), nullable=nullable, primary_key=primary_key)

def enum(name, values, *, nullable=False):
    options = ", ".join(f"'{value}'" for value in values)
    return Column(name, Text, CheckConstraint(f"{name} IN ({options})"), nullable=nullable)

def number(name, low=1, high=None, *, nullable=False, default=None):
    check = f"typeof({name}) = 'integer' AND {name} >= {low}"
    if high is not None:
        check += f" AND {name} <= {high}"
    if nullable:
        check = f"{name} IS NULL OR ({check})"
    return Column(name, Integer, CheckConstraint(check), nullable=nullable, default=default)

def table(name, *fields, updated=False, composite=False):
    identity = [] if composite else [Column("id", Text, primary_key=True)]
    audit = [Column("created_at", Text, nullable=False, default=now)]
    if updated:
        audit.append(Column("updated_at", Text, nullable=False, default=now, onupdate=now))
    return Table(name, metadata, *identity, *audit, *fields)

def money(name, *, positive=False, nullable=False):
    return number(name, int(positive), 100_000_000, nullable=nullable)

workers = table(
    "workers", string("display_name", nullable=True), enum("profession", Profession, nullable=True),
    number("experience_years", 0, 80, nullable=True), enum("base_area", Area, nullable=True),
    money("visit_fee_paise", nullable=True), enum("status", ("draft", "published")),
    number("version", default=1), string("contact", nullable=True), updated=True,
)
areas = table(
    "worker_service_areas", fk("worker_id", "workers.id", primary_key=True),
    Column("area", Text, CheckConstraint("area IN ('koramangala','indiranagar','hsr_layout')"), primary_key=True),
    composite=True,
)
availability = table(
    "worker_availability", fk("worker_id", "workers.id"), string("starts_at"), string("ends_at"),
    CheckConstraint("starts_at < ends_at"),
)
customers = table("customers", string("display_name"), string("contact", nullable=True), updated=True)
JOB_STATES = ("requested", "invited", "slot_proposed", "slot_confirmed", "booked", "completed")
jobs = table(
    "jobs", fk("customer_id", "customers.id"), fk("worker_id", "workers.id", nullable=True),
    string("description"), enum("profession", Profession), enum("service_area", Area),
    string("requested_start_at"), string("requested_end_at"), string("slot_start_at", nullable=True),
    string("slot_end_at", nullable=True), enum("status", JOB_STATES), money("visit_fee_paise", nullable=True),
    fk("accepted_quotation_id", "quotations.id", nullable=True),
    string("worker_contact_consented_at", nullable=True), string("customer_contact_consented_at", nullable=True),
    number("version", default=1), updated=True,
)
quotations = table(
    "quotations", fk("job_id", "jobs.id"), number("revision"), enum("proposed_by_role", Role),
    money("amount_paise"), enum("status", ("pending", "superseded", "accepted")),
    string("accepted_at", nullable=True), UniqueConstraint("job_id", "revision"),
)
transactions = table(
    "transactions", fk("job_id", "jobs.id"), enum("kind", ("cash_receipt", "cash_reversal")),
    money("amount_paise", positive=True), fk("reverses_transaction_id", "transactions.id", nullable=True),
    fk("worker_id", "workers.id"),
)
reviews = table(
    "reviews", fk("job_id", "jobs.id"), fk("customer_id", "customers.id"),
    number("rating", 1, 5), string("comment"), UniqueConstraint("job_id"),
)
drafts = table(
    "reminder_drafts", fk("job_id", "jobs.id"), fk("worker_id", "workers.id"), money("amount_paise", positive=True),
    string("text"), enum("status", ("draft", "approved")), string("approved_at", nullable=True), number("job_version"),
)
notifications = table(
    "customer_notifications", fk("customer_id", "customers.id"), fk("job_id", "jobs.id"),
    fk("worker_id", "workers.id"), fk("draft_id", "reminder_drafts.id"),
    string("worker_name"), money("amount_paise", positive=True), number("ledger_revision", low=0),
    UniqueConstraint("draft_id"), UniqueConstraint("job_id", "ledger_revision"),
)
Index("ix_customer_notifications", notifications.c.customer_id, notifications.c.created_at)
clock = table("demo_clock", string("business_now"), CheckConstraint("id = 'demo_clock'"), updated=True)
proposals = table(
    "action_proposals", enum("actor_role", Role), string("actor_id"), enum("kind", Kind),
    Column("payload", JSON, nullable=False), number("target_version", nullable=True),
    enum("state", ("pending", "superseded", "executed")), string("expires_at"),
    Column("result", JSON(none_as_null=True)),
)
keys = table(
    "idempotency_records", enum("actor_role", Role), string("actor_id"), string("key"),
    string("fingerprint"), Column("response_json", JSON, nullable=False), number("http_status", 200, 299),
    UniqueConstraint("actor_role", "actor_id", "key"),
)
jobs.append_constraint(CheckConstraint("requested_start_at < requested_end_at"))
jobs.append_constraint(CheckConstraint(
    "(slot_start_at IS NULL AND slot_end_at IS NULL) OR "
    "(slot_start_at IS NOT NULL AND slot_end_at IS NOT NULL AND "
    "requested_start_at <= slot_start_at AND slot_start_at < slot_end_at AND slot_end_at <= requested_end_at)"
))
transactions.append_constraint(CheckConstraint(
    "(kind = 'cash_receipt' AND reverses_transaction_id IS NULL) OR "
    "(kind = 'cash_reversal' AND reverses_transaction_id IS NOT NULL)"
))
Index("ix_worker_match", workers.c.status, workers.c.profession)
Index("ix_area_worker", areas.c.area, areas.c.worker_id)
Index("ix_availability_window", availability.c.worker_id, availability.c.starts_at, availability.c.ends_at)
Index("ix_job_occupation", jobs.c.worker_id, jobs.c.status, jobs.c.slot_start_at, jobs.c.slot_end_at)
for owner in ("worker_id", "customer_id"):
    Index(f"ix_jobs_{owner}", jobs.c[owner], jobs.c.created_at, jobs.c.id)
for entry in (transactions, drafts):
    Index(f"ix_{entry.name}_job_order", entry.c.job_id, entry.c.created_at, entry.c.id)
for status in ("pending", "accepted"):
    Index(f"uq_quote_{status}", quotations.c.job_id, unique=True, sqlite_where=quotations.c.status == status)
Index("uq_receipt_reversal", transactions.c.reverses_transaction_id, unique=True,
      sqlite_where=transactions.c.reverses_transaction_id.is_not(None))
Index("ix_proposal_actor", proposals.c.actor_role, proposals.c.actor_id, proposals.c.state, proposals.c.expires_at)

def make_engine(path=None):
    path = Path(path or os.getenv("KAAMSETU_DB_PATH", "kaamsetu.sqlite3")).resolve()
    engine = create_engine(f"sqlite:///{path}")

    @event.listens_for(engine, "connect")
    def configure(connection, _):
        connection.execute("PRAGMA foreign_keys = ON")
        connection.execute("PRAGMA busy_timeout = 5000")

    return engine

@contextmanager
def transaction(engine, *, write=False):
    with engine.connect() as connection:
        with connection.begin():
            connection.exec_driver_sql("BEGIN IMMEDIATE" if write else "BEGIN")
            yield connection

def one(connection, table, **criteria):
    return connection.execute(table.select().filter_by(**criteria)).mappings().first()

def insert(connection, table, **values):
    connection.execute(table.insert().values(**values))

def update(connection, table, identifier, **values):
    connection.execute(table.update().where(table.c.id == identifier).values(**values))

def seed(connection, table, identifier, **values):
    if one(connection, table, id=identifier) is not None:
        return False
    insert(connection, table, id=identifier, **values)
    return True

IDENTITIES = (
    ("worker_suresh", Role.worker, "Suresh"),
    ("worker_asha", Role.worker, "Asha"),
    ("worker_ravi", Role.worker, "Ravi"),
    ("customer_meera", Role.customer, "Meera"),
)

def initialize(engine):
    with transaction(engine, write=True) as connection:
        metadata.create_all(connection)
        connection.exec_driver_sql(
            "CREATE TRIGGER IF NOT EXISTS ledger_no_update BEFORE UPDATE ON transactions "
            "BEGIN SELECT RAISE(ABORT, 'Ledger is append-only'); END"
        )
        connection.exec_driver_sql(
            "CREATE TRIGGER IF NOT EXISTS ledger_no_delete BEFORE DELETE ON transactions "
            "BEGIN SELECT RAISE(ABORT, 'Ledger is append-only'); END"
        )
        clock_provider = connection.get_execution_options().get("business_clock")
        if clock_provider is None:
            seed(connection, clock, CLOCK_ID, business_now=SEED_NOW)
            seed_start, seed_end = SEED_START, SEED_END
        else:
            anchor = instant(clock_provider())
            seed_start, seed_end = stamp(anchor + timedelta(minutes=15)), stamp(anchor + 3 * HOUR)
        seed(connection, workers, "worker_suresh", display_name="Suresh", status="draft", contact="demo-worker-contact")
        seed(connection, customers, "customer_meera", display_name="Meera", contact="demo-customer-contact")
        for identifier, role, name in IDENTITIES:
            if role == Role.customer and identifier != "customer_meera":
                seed(connection, customers, identifier, display_name=name)
        for identifier, name, profession, experience, area, fee in (
            ("worker_asha", "Asha", "plumber", 5, "hsr_layout", 25000),
            ("worker_ravi", "Ravi", "electrician", 6, "indiranagar", 20000),
        ):
            if seed(connection, workers, identifier, display_name=name, status="published",
                    profession=profession, experience_years=experience, base_area=area, visit_fee_paise=fee):
                insert(connection, areas, worker_id=identifier, area=area)
                insert(connection, availability, id=f"{identifier}_window", worker_id=identifier,
                       starts_at=seed_start, ends_at=seed_end)
        for identifier, description, profession, area in (
            ("seed_job_tap", "Leaking bathroom tap", "plumber", "hsr_layout"),
            ("seed_job_switch", "Replace kitchen switch", "electrician", "indiranagar"),
        ):
            seed(connection, jobs, identifier, customer_id="customer_meera", description=description,
                 profession=profession, service_area=area,
                 requested_start_at=seed_start, requested_end_at=seed_end, status="requested")
        if clock_provider is not None:
            start, end = stamp(anchor - 2 * HOUR), stamp(anchor - HOUR)
            job_id, quote_id = "seed_booked_repair", "seed_booked_quote"
            if seed(connection, jobs, job_id, customer_id="customer_meera", worker_id="worker_asha",
                    description="Demo booking · Bathroom tap repair", profession="plumber",
                    service_area="hsr_layout", requested_start_at=start, requested_end_at=end,
                    slot_start_at=start, slot_end_at=end, visit_fee_paise=25000, status="booked"):
                insert(connection, quotations, id=quote_id, job_id=job_id, revision=1,
                       proposed_by_role="worker", amount_paise=60000, status="accepted", accepted_at=start)
                update(connection, jobs, job_id, accepted_quotation_id=quote_id)

def readiness(connection):
    for table in metadata.tables.values():
        connection.execute(table.select().limit(1)).first()
    return (
        all(one(connection, workers if role == Role.worker else customers, id=identifier)
                for identifier, role, _ in IDENTITIES)
        and all(one(connection, jobs, id=identifier) for identifier in ("seed_job_tap", "seed_job_switch"))
    )
