from concurrent.futures import ThreadPoolExecutor
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text

from app import db
from app.main import create_app

API = "/api/v1"
SURESH = {"X-Demo-Role": "worker", "X-Demo-Actor-Id": "worker_suresh"}
MEERA = {"X-Demo-Role": "customer", "X-Demo-Actor-Id": "customer_meera"}
ASHA = {"X-Demo-Role": "worker", "X-Demo-Actor-Id": "worker_asha"}
START, END = db.SEED_START, db.SEED_END
PROFILE_BASE = {
    "display_name": "Suresh", "profession": "plumber", "experience_years": 8,
    "base_area": "koramangala", "visit_fee_paise": 30000,
}
PROFILE_AREAS = {**PROFILE_BASE, "service_areas": ["koramangala", "indiranagar"]}
PROFILE = {**PROFILE_AREAS, "availability": [{"starts_at": START, "ends_at": END}]}
REQUEST = {
    "description": "Kitchen pipe repair", "profession": "plumber", "service_area": "indiranagar",
    "requested_start_at": START, "requested_end_at": END,
}

class Client:
    def __init__(self, client):
        self.client = client

    def get(self, path, actor=None, status=200):
        response = self.client.get(API + path, headers=actor)
        assert response.status_code == status, response.text
        return response.json()

    def post(self, path, actor, body, status, key=None):
        response = self.client.post(API + path, headers={**actor, "Idempotency-Key": key or str(uuid4())}, json=body)
        assert response.status_code == status, response.text
        return response.json()

    def voice(self, actor, transcript, expected, *, status=200, locale="hi-Latn", **context):
        result = self.post("/voice/interpret", actor, dict(text=transcript, locale=locale, context=context), status)
        if status == 200:
            assert result["type"] == expected
        return result

    def prep(self, actor, kind, *, status=201, key=None, **payload):
        result = self.post("/action-proposals", actor, dict(kind=kind, payload=payload), status, key)
        return result["proposal"] if status == 201 else result["error"]["code"]

    def confirm(self, actor, proposal, *, status=200, key=None):
        result = self.post(f"/action-proposals/{proposal['id']}/confirm", actor, {"confirmed": True}, status, key)
        return result["result"] if status == 200 else result["error"]["code"]

    def act(self, actor, kind, **payload):
        return self.confirm(actor, self.prep(actor, kind, **payload))

@pytest.fixture
def api(tmp_path):
    with TestClient(create_app(tmp_path / "demo.sqlite3", clock=None)) as client:
        yield Client(client)

def proposal(result, kind, payload):
    assert result["proposal"]["kind"] == kind
    assert result["proposal"]["payload"] == payload
    return result["proposal"]

def clarification(result, field, payload):
    assert result["field"] == field
    assert result["partial_payload"] == payload

def test_seed_authorization_and_caching(api):
    assert api.get("/health") == {"status": "ok"}
    assert api.get("/ready") == {"status": "ready"}
    assert len(api.get("/demo/identities")["items"]) == 4
    assert api.get("/demo/clock")["business_now"] == db.SEED_NOW
    assert api.get("/workers/worker_suresh/profile", SURESH)["status"] == "draft"
    for headers, status in (({}, 404), (MEERA, 404), ({"X-Demo-Role": "worker"}, 401)):
        result = api.client.get(API + "/workers/worker_suresh/profile", headers=headers)
        assert result.status_code == status
        assert result.headers["cache-control"] == "no-store"
        assert result.headers["vary"] == "X-Demo-Role, X-Demo-Actor-Id"
    assert api.get("/jobs", status=401)["error"]["code"] == "invalid_identity"
    assert api.get("/jobs/seed_job_tap", SURESH, 404)["error"]["code"] == "not_found"
    assert api.get("/jobs/seed_job_tap/matches", ASHA, 403)["error"]["code"] == "forbidden"
    assert api.get("/earnings", MEERA, 403)["error"]["code"] == "forbidden"
    assert api.get("/earnings", SURESH) == dict(outstanding_paise=0, net_cash_paise=0, items=[], next_cursor=None)
    assert api.get("/jobs/seed_job_tap/matches", MEERA)["items"] == [
        dict(worker_id="worker_asha", display_name="Asha", visit_fee_paise=25000)]
    first = api.get("/jobs?limit=1", MEERA)
    assert len(api.get("/jobs?limit=1&cursor=" + first["next_cursor"], MEERA)["items"]) == 1
    api.get("/jobs?cursor=" + first["next_cursor"], SURESH, 422)
    with api.client.app.state.engine.connect() as connection:
        assert connection.execute(text("PRAGMA foreign_keys")).scalar() == 1
        assert connection.execute(text("PRAGMA busy_timeout")).scalar() == 5000

def invited(api, start=START, end=END, profile=PROFILE):
    api.act(SURESH, "publish_profile", **profile)
    job = api.act(MEERA, "create_job", **{**REQUEST, "requested_start_at": start, "requested_end_at": end})["job_id"]
    api.act(MEERA, "invite_worker", job_id=job, worker_id="worker_suresh")
    return job

def confirmed_slot(api):
    job = invited(api)
    api.act(SURESH, "propose_slot", job_id=job, slot_start_at=START)
    api.act(MEERA, "confirm_slot", job_id=job)
    return job

def book(api, job):
    quote = api.act(SURESH, "propose_quote", job_id=job, amount_paise=60000)["quotation_id"]
    api.act(MEERA, "accept_quote", job_id=job, quotation_id=quote)
    return job

def complete(api):
    job = book(api, confirmed_slot(api))
    api.act(SURESH, "advance_demo_clock", job_id=job)
    api.act(SURESH, "complete_job", job_id=job)
    return job

def test_golden_journey_and_all_normative_fixtures(tmp_path):
    path = tmp_path / "persistent.sqlite3"
    with TestClient(create_app(path, clock=None)) as client:
        api = Client(client)
        first = api.voice(SURESH, "Main Suresh hoon, Koramangala mein plumber hoon, aath saal ka experience hai, visit charge teen sau rupaye.",
                          "clarification", intent="publish_profile")
        clarification(first, "service_areas", PROFILE_BASE)
        second = api.voice(SURESH, "Koramangala aur Indiranagar", "clarification",
                           intent="publish_profile", profile_input=first["partial_payload"])
        clarification(second, "availability", PROFILE_AREAS)
        third = api.voice(SURESH, "Aaj shaam 5 se 8 baje.", "proposal",
                          intent="publish_profile", profile_input=second["partial_payload"])
        assert api.confirm(SURESH, proposal(third, "publish_profile", PROFILE))["version"] == 2
        public = api.get("/workers/worker_suresh/profile")
        assert all(public[k] == v for k, v in PROFILE.items())
        assert "contact" not in public
        created = api.voice(MEERA, "Indiranagar mein aaj shaam kitchen pipe repair ke liye plumber chahiye.", "proposal")
        job = api.confirm(MEERA, proposal(created, "create_job", REQUEST))["job_id"]
        assert api.get(f"/jobs/{job}/matches", MEERA)["items"] == [
            dict(worker_id="worker_suresh", display_name="Suresh", visit_fee_paise=30000)]
        api.act(MEERA, "invite_worker", job_id=job, worker_id="worker_suresh")
        slot = api.voice(SURESH, "Aaj 5 baje aa sakta hoon.", "proposal", job_id=job, intent="propose_slot")
        api.confirm(SURESH, proposal(slot, "propose_slot", dict(job_id=job, slot_start_at=START)))
        api.act(MEERA, "confirm_slot", job_id=job)
        context = dict(job_id=job, intent="propose_quote")
        clarification(api.voice(SURESH, "500 ya 750", "clarification", **context), "amount_paise", {"job_id": job})
        prior = proposal(api.voice(SURESH, "500 rupaye", "proposal", **context),
                         "propose_quote", dict(job_id=job, amount_paise=50000))
        corrected = proposal(api.voice(SURESH, "500 nahi, 750", "proposal", pending_proposal_id=prior["id"], **context),
                             "propose_quote", dict(job_id=job, amount_paise=75000))
        final = proposal(api.voice(SURESH, "iska amount 700 kar do", "proposal", pending_proposal_id=corrected["id"], **context),
                         "propose_quote", dict(job_id=job, amount_paise=70000))
        for removed in (prior, corrected):
            assert api.confirm(SURESH, removed, status=409) == "superseded_proposal"
        quote = api.confirm(SURESH, final)["quotation_id"]
        counter = api.voice(MEERA, "600 rupaye offer karungi", "proposal", job_id=job, intent="counter_quote")
        latest = api.confirm(MEERA, proposal(counter, "counter_quote",
                             dict(job_id=job, amount_paise=60000, quotation_id=quote)))["quotation_id"]
        detail = api.get(f"/jobs/{job}", MEERA)
        assert detail["status"] == "slot_confirmed"
        assert [q["status"] for q in detail["quotations"]] == ["superseded", "pending"]
        assert api.prep(MEERA, "accept_quote", job_id=job, quotation_id=latest, status=409) == "invalid_transition"
        assert api.act(SURESH, "accept_quote", job_id=job, quotation_id=latest)["status"] == "booked"
        assert api.act(MEERA, "consent_contact", job_id=job)["contact_shared"] is False
        assert api.get(f"/jobs/{job}", SURESH)["counterparty_contact"] is None
        assert api.prep(MEERA, "consent_contact", job_id=job, status=409) == "consent_already_granted"
        assert api.act(SURESH, "consent_contact", job_id=job)["contact_shared"] is True
        assert api.get(f"/jobs/{job}", MEERA)["counterparty_contact"] == "demo-worker-contact"
        assert api.get(f"/jobs/{job}", SURESH)["counterparty_contact"] == "demo-customer-contact"
        assert api.prep(SURESH, "complete_job", job_id=job, status=409) == "invalid_transition"
        before = api.get(f"/jobs/{job}", SURESH)
        advance = api.prep(SURESH, "advance_demo_clock", job_id=job)
        expired = api.prep(MEERA, "submit_review", job_id=job, rating=5, comment="", status=409)
        assert expired == "invalid_transition"
        advance_key = str(uuid4())
        assert api.confirm(SURESH, advance, key=advance_key)["business_now"] == START
        assert api.get(f"/jobs/{job}", SURESH) == before
        assert api.confirm(SURESH, advance, key=advance_key)["business_now"] == START
        assert api.prep(SURESH, "advance_demo_clock", job_id=job, status=409) == "clock_not_forward"
        done = api.voice(SURESH, "Kaam ho gaya", "proposal", job_id=job)
        api.confirm(SURESH, proposal(done, "complete_job", dict(job_id=job)))
        assert api.get("/earnings", SURESH)["outstanding_paise"] == 60000
        cash = api.voice(SURESH, "500 rupaye cash mile.", "proposal", job_id=job)
        receipt = proposal(cash, "record_cash", dict(job_id=job, amount_paise=50000))
        retry_key = str(uuid4())
        with ThreadPoolExecutor(max_workers=2) as executor:
            writes = list(executor.map(lambda _: api.confirm(SURESH, receipt, key=retry_key), range(2)))
        assert writes[0] == writes[1]
        assert writes[0]["outstanding_paise"] == 10000
        assert api.confirm(SURESH, receipt, status=409) == "already_executed"
        assert api.prep(SURESH, "record_cash", job_id=job, amount_paise=10001, status=409) == "amount_exceeds_outstanding"
        api.act(MEERA, "submit_review", job_id=job, rating=5, comment="Arrived on time")
        assert api.prep(MEERA, "submit_review", job_id=job, rating=5, comment="", status=409) == "review_already_exists"
        read = api.voice(SURESH, "Mera kitna paisa pending hai?", "read_result")
        assert read["kind"] == "read_outstanding" and read["data"] == {"outstanding_paise": 10000}
        reminder = api.voice(SURESH, "Payment reminder ka draft banao.", "proposal", job_id=job)
        draft = api.confirm(SURESH, proposal(reminder, "create_reminder_draft", dict(job_id=job)))["draft_id"]
        api.act(SURESH, "approve_reminder_draft", job_id=job, draft_id=draft)
        customer_view = api.get(f"/jobs/{job}", MEERA)
        assert customer_view["transactions"] == customer_view["reminder_drafts"] == []
        assert customer_view["outstanding_paise"] is None

    with TestClient(create_app(path, clock=None)) as client:
        api = Client(client)
        assert api.get("/demo/clock")["business_now"] == START
        assert api.get("/workers/worker_suresh/profile") == public
        detail = api.get(f"/jobs/{job}", SURESH)
        assert detail["outstanding_paise"] == 10000
        assert detail["transactions"] == [dict(id=writes[0]["transaction_id"], kind="cash_receipt",
                                               amount_paise=50000, reverses_transaction_id=None)]
        assert detail["review"]["rating"] == 5
        assert detail["reminder_drafts"] == [dict(id=draft, amount_paise=10000, status="approved",
            text="Hello Meera, ₹100 is outstanding for your kitchen pipe repair.")]
        assert api.confirm(SURESH, receipt, key=retry_key) == writes[0]
        reversed_cash = api.act(SURESH, "reverse_cash", job_id=job, transaction_id=writes[0]["transaction_id"])
        assert reversed_cash["outstanding_paise"] == 60000
        assert api.prep(SURESH, "reverse_cash", job_id=job, transaction_id=writes[0]["transaction_id"], status=409) == "invalid_transition"
        assert api.get(f"/jobs/{job}", SURESH)["reminder_drafts"] == detail["reminder_drafts"]

@pytest.mark.parametrize("locale,phrase", [
    ("hi-IN", "आज ५ बजे आ सकता हूँ"),
    ("en-IN", "I can come at 5 today"),
])
def test_slot_languages(api, locale, phrase):
    job = invited(api)
    result = api.voice(SURESH, phrase, "proposal", locale=locale, job_id=job, intent="propose_slot")
    proposal(result, "propose_slot", dict(job_id=job, slot_start_at=START))

@pytest.mark.parametrize("now,start,end", [
    ("2030-01-14T21:30:00.000Z", "2030-01-14T22:30:00.000Z", END),
    (db.SEED_NOW, "2030-01-15T12:30:00.000Z", END),
])
def test_ambiguous_or_missing_slot(api, now, start, end):
    with db.transaction(api.client.app.state.engine, write=True) as connection:
        db.update(connection, db.clock, db.CLOCK_ID, business_now=now)
    job = invited(api, start, end, {**PROFILE, "availability": [{"starts_at": start, "ends_at": end}]})
    result = api.voice(SURESH, "I can come at 5 today", "clarification", locale="en-IN",
                       job_id=job, intent="propose_slot")
    clarification(result, "slot_start_at", dict(job_id=job))

@pytest.mark.parametrize("locale,phrase", [
    ("hi-IN", "मुझे ₹५०० नकद मिले"),
    ("hi-Latn", "Mujhe bas paanch sau rupaye cash mile"),
    ("en-IN", "I received 500 rupees in cash"),
    ("en-IN", "Please record cash received, ₹500.00"),
])
def test_cash_languages(api, locale, phrase):
    job = complete(api)
    result = api.voice(SURESH, phrase, "proposal", locale=locale, job_id=job)
    proposal(result, "record_cash", dict(job_id=job, amount_paise=50000))

@pytest.mark.parametrize("phrase,field", [
    ("I did not receive 500 in cash", "intent"),
    ("I received -500 rupees in cash", "amount_paise"),
    ("I received 500 dollars in cash", "amount_paise"),
    ("I received 500.005 rupees in cash", "amount_paise"),
])
def test_cash_rejects_negation_and_unsupported_money(api, phrase, field):
    job = complete(api)
    assert api.voice(SURESH, phrase, "clarification", locale="en-IN",
                     job_id=job)["field"] == field
    assert api.get(f"/jobs/{job}", SURESH)["transactions"] == []

def test_voice_rejections_and_read_variations(api):
    job = confirmed_slot(api)
    result = api.voice(SURESH, "500 nahi, 750", "clarification", job_id=job, intent="propose_quote")
    clarification(result, "pending_proposal_id", dict(job_id=job))
    assert api.voice(ASHA, "Kaam ho gaya", None, job_id=job, status=404)["error"]["code"] == "not_found"
    book(api, job)
    api.act(MEERA, "advance_demo_clock", job_id=job)
    api.act(SURESH, "complete_job", job_id=job)
    result = api.voice(SURESH, "I received 500 rupees in cash", "clarification", locale="en-IN")
    clarification(result, "job_id", {})
    cash = api.prep(SURESH, "record_cash", job_id=job, amount_paise=50000)
    result = api.voice(SURESH, "Yes, confirm", "clarification", locale="en-IN", job_id=job,
                       pending_proposal_id=cash["id"])
    clarification(result, "intent", {})
    assert api.get(f"/jobs/{job}", SURESH)["transactions"] == []
    api.confirm(SURESH, cash)
    for locale, phrase in (("hi-IN", "मेरा कितना पैसा बाकी है?"), ("en-IN", "How much am I owed?")):
        assert api.voice(SURESH, phrase, "read_result", locale=locale)["data"] == {"outstanding_paise": 10000}
    draft = api.voice(SURESH, "Make a payment reminder draft", "proposal", locale="en-IN", job_id=job)
    proposal(draft, "create_reminder_draft", dict(job_id=job))

def test_expiry_replay_and_stale_cash(api):
    job = book(api, confirmed_slot(api))
    expires = api.prep(SURESH, "consent_contact", job_id=job)
    advance = api.prep(SURESH, "advance_demo_clock", job_id=job)
    result = api.voice(SURESH, "Change the amount to 700 instead", "clarification",
                       job_id=job, pending_proposal_id=advance["id"])
    clarification(result, "intent", {})
    api.act(MEERA, "advance_demo_clock", job_id=job)
    assert api.confirm(SURESH, expires, status=410) == "expired_proposal"
    api.act(SURESH, "complete_job", job_id=job)
    first = api.prep(SURESH, "record_cash", job_id=job, amount_paise=50000)
    stale = api.prep(SURESH, "record_cash", job_id=job, amount_paise=50000)
    assert api.confirm(ASHA, first, status=404) == "not_found"
    api.confirm(SURESH, first)
    assert api.confirm(SURESH, stale, status=409) == "stale_proposal"
    assert len(api.get(f"/jobs/{job}", SURESH)["transactions"]) == 1

def test_canonical_idempotency_and_strict_validation(api):
    key = str(uuid4())
    endpoint = API + "/action-proposals"
    headers = {**MEERA, "Content-Type": "application/json", "Idempotency-Key": key.upper()}
    body = {"kind": "create_job", "payload": REQUEST}
    original = api.client.post(endpoint, headers=headers, json=body)
    assert original.status_code == 201
    replay = api.client.post(endpoint, headers={**headers, "Idempotency-Key": key},
                             json={"payload": dict(reversed(list(REQUEST.items()))), "kind": "create_job"})
    assert replay.content == original.content
    different = api.client.post(endpoint, headers=headers, json={**body, "payload": {**REQUEST, "description": "Other repair"}})
    assert different.status_code == 409 and different.json()["error"]["code"] == "idempotency_conflict"
    assert api.post("/voice/interpret", MEERA, {"text": "Hello", "locale": "en-IN"}, 409, key)["error"]["code"] == "idempotency_conflict"
    assert api.post("/voice/interpret", SURESH, {"text": "Hello", "locale": "en-IN"}, 200, key)["type"] == "clarification"
    no_key = api.client.post(endpoint, headers=MEERA, json=body)
    assert no_key.json()["error"]["details"] == [{"field": "headers.Idempotency-Key", "message": "Required"}]
    for invalid_body in (
        '{"kind":"create_job","kind":"create_job","payload":{}}',
        '{"kind":"create_job","payload":{"amount_paise":4.0}}',
        '{"kind":"create_job","payload":{"description":"\\ud800"}}',
    ):
        assert api.client.post(endpoint, headers=headers, content=invalid_body).status_code == 422
    for invalid_value in (False, 1, "true", None):
        api.post(f"/action-proposals/{original.json()['proposal']['id']}/confirm", MEERA,
                 {"confirmed": invalid_value}, 422)
    assert api.confirm(MEERA, original.json()["proposal"])["status"] == "requested"

def test_occupied_interval_blocks_booking_and_matches(api):
    first = confirmed_slot(api)
    second_data = {**REQUEST, "requested_end_at": "2030-01-15T12:30:00.000Z"}
    second = api.act(MEERA, "create_job", **second_data)["job_id"]
    api.act(MEERA, "invite_worker", job_id=second, worker_id="worker_suresh")
    api.act(SURESH, "propose_slot", job_id=second, slot_start_at=START)
    api.act(MEERA, "confirm_slot", job_id=second)
    first_quote = api.act(SURESH, "propose_quote", job_id=first, amount_paise=60000)["quotation_id"]
    second_quote = api.act(SURESH, "propose_quote", job_id=second, amount_paise=60000)["quotation_id"]
    accept_first = api.prep(MEERA, "accept_quote", job_id=first, quotation_id=first_quote)
    accept_second = api.prep(MEERA, "accept_quote", job_id=second, quotation_id=second_quote)
    api.confirm(MEERA, accept_first)
    assert api.confirm(MEERA, accept_second, status=409) == "slot_unavailable"
    third = api.act(MEERA, "create_job", **second_data)["job_id"]
    assert api.get(f"/jobs/{third}/matches", MEERA)["items"] == []

def test_draft_snapshot_and_expiry_at_exact_deadline(api):
    job = complete(api)
    draft = api.act(SURESH, "create_reminder_draft", job_id=job)["draft_id"]
    api.act(SURESH, "record_cash", job_id=job, amount_paise=10001)
    assert api.prep(SURESH, "approve_reminder_draft", job_id=job, draft_id=draft, status=409) == "stale_proposal"
    draft2 = api.act(SURESH, "create_reminder_draft", job_id=job)["draft_id"]
    approval = api.prep(SURESH, "approve_reminder_draft", job_id=job, draft_id=draft2)
    with db.transaction(api.client.app.state.engine, write=True) as connection:
        db.update(connection, db.clock, db.CLOCK_ID, business_now=approval["expires_at"])
    assert api.confirm(SURESH, approval, status=410) == "expired_proposal"
    detail = api.get(f"/jobs/{job}", SURESH)
    assert detail["outstanding_paise"] == 49999
    assert {row["id"]: row["amount_paise"] for row in detail["reminder_drafts"]} == {draft: 60000, draft2: 49999}
