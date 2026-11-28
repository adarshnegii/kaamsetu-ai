from enum import StrEnum
from typing import Literal

from .schemas import Area, Model, Profession, Role, Window


class Status(StrEnum):
    requested = "requested"
    invited = "invited"
    slot_proposed = "slot_proposed"
    slot_confirmed = "slot_confirmed"
    booked = "booked"
    completed = "completed"


class Health(Model):
    status: Literal["ok"]


class Ready(Model):
    status: Literal["ready"]


class Clock(Model):
    mode: Literal["simulated", "real"]
    business_now: str
    timezone: Literal["Asia/Kolkata"]


class Identity(Model):
    id: str
    role: Role
    display_name: str


class Identities(Model):
    items: list[Identity]


class Profile(Model):
    id: str
    display_name: str | None
    status: Literal["draft", "published"]
    profession: Profession | None
    experience_years: int | None
    base_area: Area | None
    visit_fee_paise: int | None
    service_areas: list[Area]
    availability: list[Window]


class Match(Model):
    worker_id: str
    display_name: str
    visit_fee_paise: int


class Matches(Model):
    items: list[Match]


class JobItem(Model):
    id: str
    status: Status
    description: str
    created_at: str


class Jobs(Model):
    items: list[JobItem]
    next_cursor: str | None


class Quotation(Model):
    id: str
    revision: int
    proposed_by_role: Role
    amount_paise: int
    status: Literal["pending", "superseded", "accepted"]
    accepted_at: str | None


class CashEntry(Model):
    id: str
    kind: Literal["cash_receipt", "cash_reversal"]
    amount_paise: int
    reverses_transaction_id: str | None


class Review(Model):
    id: str
    rating: int
    comment: str


class ReminderDraft(Model):
    id: str
    amount_paise: int
    text: str
    status: Literal["draft", "approved"]


class JobDetail(JobItem):
    customer_id: str
    worker_id: str | None
    profession: Profession
    service_area: Area
    requested_start_at: str
    requested_end_at: str
    slot_start_at: str | None
    slot_end_at: str | None
    version: int
    visit_fee_paise: int | None
    accepted_quotation_id: str | None
    updated_at: str
    worker_contact_consented_at: str | None
    customer_contact_consented_at: str | None
    counterparty_contact: str | None
    quotations: list[Quotation]
    transactions: list[CashEntry]
    outstanding_paise: int | None
    review: Review | None
    reminder_drafts: list[ReminderDraft]


class Earning(Model):
    job_id: str
    accepted_amount_paise: int
    net_cash_paise: int
    outstanding_paise: int


class Earnings(Model):
    outstanding_paise: int
    net_cash_paise: int
    items: list[Earning]
    next_cursor: str | None


class Notification(Model):
    id: str
    job_id: str
    worker_name: str
    amount_paise: int
    created_at: str


class Notifications(Model):
    items: list[Notification]
