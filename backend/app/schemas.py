import re
from datetime import datetime
from enum import StrEnum
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, StringConstraints, field_validator

class Role(StrEnum):
    worker = "worker"
    customer = "customer"

class Profession(StrEnum):
    plumber = "plumber"
    electrician = "electrician"

class Area(StrEnum):
    koramangala = "koramangala"
    indiranagar = "indiranagar"
    hsr_layout = "hsr_layout"

class Kind(StrEnum):
    publish_profile = "publish_profile"
    create_job = "create_job"
    invite_worker = "invite_worker"
    propose_slot = "propose_slot"
    confirm_slot = "confirm_slot"
    propose_quote = "propose_quote"
    counter_quote = "counter_quote"
    accept_quote = "accept_quote"
    consent_contact = "consent_contact"
    advance_demo_clock = "advance_demo_clock"
    complete_job = "complete_job"
    record_cash = "record_cash"
    reverse_cash = "reverse_cash"
    submit_review = "submit_review"
    create_reminder_draft = "create_reminder_draft"
    approve_reminder_draft = "approve_reminder_draft"

class Model(BaseModel):
    model_config = ConfigDict(extra="forbid")

class Stamp(Model):
    @field_validator("*", mode="before")
    @classmethod
    def timestamps(cls, value, info):
        if value is not None and info.field_name.endswith("_at"):
            if not isinstance(value, str) or not re.fullmatch(
                r"[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}\.[0-9]{3}Z", value
            ):
                raise ValueError("Expected a UTC timestamp with milliseconds")
            datetime.fromisoformat(value)
        return value

Money = Annotated[int, Field(strict=True, ge=0, le=100_000_000)]
PositiveMoney = Annotated[int, Field(strict=True, gt=0, le=100_000_000)]
ID = Annotated[str, StringConstraints(min_length=1)]
Name = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=80)]
Experience = Annotated[int, Field(strict=True, ge=0, le=80)]

class Window(Stamp):
    starts_at: str
    ends_at: str

class ProfileInput(Model):
    display_name: Name | None = None
    profession: Profession | None = None
    experience_years: Experience | None = None
    base_area: Area | None = None
    visit_fee_paise: Money | None = None
    service_areas: list[Area] | None = None
    availability: list[Window] | None = None

    @field_validator("service_areas")
    @classmethod
    def distinct_areas(cls, value):
        if value is not None and (not value or len(value) != len(set(value))):
            raise ValueError("Select distinct service areas")
        return value

    @field_validator("availability")
    @classmethod
    def valid_windows(cls, value):
        if value is not None and (not value or any(w.ends_at <= w.starts_at for w in value)):
            raise ValueError("Enter availability windows with an end after the start")
        return value

class PublishProfile(ProfileInput):
    display_name: Name
    profession: Profession
    experience_years: Experience
    base_area: Area
    visit_fee_paise: Money
    service_areas: list[Area]
    availability: list[Window]

JobDescription = Annotated[str, StringConstraints(strip_whitespace=True, min_length=10, max_length=500)]

class CreateJobInput(Stamp):
    description: JobDescription | None = None
    profession: Profession | None = None
    service_area: Area | None = None
    requested_start_at: str | None = None
    requested_end_at: str | None = None
    schedule_mode: Literal["scheduled", "immediate"] = "scheduled"

class CreateJob(CreateJobInput):
    description: JobDescription
    profession: Profession
    service_area: Area

class JobTarget(Model):
    job_id: ID

class InviteWorker(JobTarget):
    worker_id: ID

class ProposeSlot(JobTarget, Stamp):
    slot_start_at: str

class ProposeQuote(JobTarget):
    amount_paise: Money

class QuoteTarget(JobTarget):
    quotation_id: ID

class CounterQuote(QuoteTarget, ProposeQuote):
    pass

class RecordCash(JobTarget):
    amount_paise: PositiveMoney

class ReverseCash(JobTarget):
    transaction_id: ID

class SubmitReview(JobTarget):
    rating: Annotated[int, Field(strict=True, ge=1, le=5)]
    comment: Annotated[str, StringConstraints(strip_whitespace=True, max_length=500)]

class ApproveReminder(JobTarget):
    draft_id: ID

PAYLOADS = dict(zip(Kind, (
    PublishProfile, CreateJob, InviteWorker, ProposeSlot, JobTarget, ProposeQuote,
    CounterQuote, QuoteTarget, JobTarget, JobTarget, JobTarget, RecordCash,
    ReverseCash, SubmitReview, JobTarget, ApproveReminder,
), strict=True))

class ActionRequest(Model):
    kind: Kind
    payload: dict

VoiceIntent = Literal[
    "publish_profile", "create_job", "invite_worker", "propose_slot", "confirm_slot",
    "propose_quote", "counter_quote", "accept_quote", "consent_contact",
    "complete_job", "record_cash", "reverse_cash", "submit_review",
    "create_reminder_draft", "approve_reminder_draft", "read_outstanding",
]

class VoiceContext(Model):
    job_id: ID | None = None
    pending_proposal_id: ID | None = None
    intent: VoiceIntent | None = None
    profile_input: ProfileInput | None = None
    request_input: CreateJobInput | None = None

class VoiceRequest(Model):
    text: Annotated[str, StringConstraints(min_length=1, max_length=1000)]
    locale: Literal["hi-IN", "hi-Latn", "en-IN"]
    context: VoiceContext | None = None

class Confirmation(Model):
    confirmed: Literal[True]

    @field_validator("confirmed", mode="before")
    @classmethod
    def explicit_true(cls, value):
        if value is not True:
            raise ValueError("Confirm using the explicit confirmation control")
        return value

class Proposal(Model):
    id: str
    kind: Kind
    payload: dict
    target_version: int | None
    expires_at: str
    summary: str

class ProposalOutcome(Model):
    type: Literal["proposal"] = "proposal"
    proposal: Proposal

class Clarification(Model):
    type: Literal["clarification"] = "clarification"
    field: str
    prompt: str
    partial_payload: dict

class Outstanding(Model):
    outstanding_paise: int

class ReadOutcome(Model):
    type: Literal["read_result"] = "read_result"
    kind: Literal["read_outstanding"] = "read_outstanding"
    data: Outstanding
    speech_text: str

class Confirmed(Model):
    proposal_id: str
    kind: Kind
    result: dict
