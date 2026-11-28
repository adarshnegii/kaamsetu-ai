from datetime import timedelta
from uuid import uuid4

from fastapi.testclient import TestClient

from app import db
from app.main import create_app
from test_journey import ASHA, MEERA, SURESH, Client, REQUEST


def test_real_time_scheduling_and_receipt_expiry(tmp_path):
    now = db.instant("2026-11-28T12:00:00.000Z")
    app = create_app(tmp_path / "realtime.sqlite3", clock=lambda: db.stamp(now))
    with TestClient(app) as client:
        api = Client(client)
        assert api.get("/time")["business_now"] == db.stamp(now)
        assert api.get("/demo/clock", status=410)["error"]["code"] == "demo_clock_retired"
        assert api.prep(ASHA, "advance_demo_clock", job_id="seed_booked_repair", status=410) == "demo_clock_retired"
        assert api.prep(MEERA, "create_job", status=422, description="Too short", profession="plumber",
                        service_area="hsr_layout", schedule_mode="immediate") == "validation_error"
        request = {k: REQUEST[k] for k in ("description", "profession", "service_area")}
        scheduled = dict(request, requested_start_at=db.stamp(now + timedelta(minutes=1)),
                         requested_end_at=db.stamp(now + timedelta(hours=2)))
        pending_scheduled = api.prep(MEERA, "create_job", **scheduled)
        pending_immediate = api.prep(MEERA, "create_job", **request, schedule_mode="immediate")
        now += timedelta(minutes=2)
        assert api.confirm(MEERA, pending_scheduled, status=422) == "validation_error"
        job = api.confirm(MEERA, pending_immediate)["job_id"]
        detail = api.get(f"/jobs/{job}", MEERA)
        assert detail["requested_start_at"] == db.stamp(now)
        assert detail["requested_end_at"] == db.stamp(now + timedelta(hours=3))
        api.act(ASHA, "complete_job", job_id="seed_booked_repair")
        receipt = api.prep(ASHA, "record_cash", job_id="seed_booked_repair", amount_paise=50000)
        now += timedelta(minutes=30)
        assert api.confirm(ASHA, receipt, status=410) == "expired_proposal"


def test_reminder_delivery_survives_restart_and_replay(tmp_path, monkeypatch):
    monkeypatch.setattr(db, "IDENTITIES", (*db.IDENTITIES, ("customer_other", "customer", "Other")))
    path = tmp_path / "inbox.sqlite3"
    with TestClient(create_app(path)) as client:
        api = Client(client)
        job = "seed_booked_repair"
        api.act(ASHA, "complete_job", job_id=job)
        for text in ("I received 0 rupees cash", "I received zero rupees cash"):
            assert api.voice(ASHA, text, "clarification", job_id=job)["field"] == "amount_paise"
        api.act(ASHA, "record_cash", job_id=job, amount_paise=50000)
        draft = api.act(ASHA, "create_reminder_draft", job_id=job)["draft_id"]
        send = api.prep(ASHA, "approve_reminder_draft", job_id=job, draft_id=draft)
        assert api.get("/notifications", MEERA)["items"] == []
        key = str(uuid4())
        committed = api.confirm(ASHA, send, key=key)
        assert api.confirm(ASHA, send, key=key) == committed
        duplicate = api.act(ASHA, "create_reminder_draft", job_id=job)["draft_id"]
        assert api.prep(ASHA, "approve_reminder_draft", job_id=job, draft_id=duplicate,
                        status=409) == "reminder_already_sent"
        api.get("/notifications", SURESH, 403)
        other = {**MEERA, "X-Demo-Actor-Id": "customer_other"}
        assert api.get("/notifications", other)["items"] == []
        api.get(f"/jobs/{job}", other, 404)
    with TestClient(create_app(path)) as client:
        items = Client(client).get("/notifications", MEERA)["items"]
        assert len(items) == 1
        assert items[0]["id"] == committed["notification_id"]
        assert (items[0]["amount_paise"], items[0]["worker_name"], items[0]["job_id"]) == (10000, "Asha", job)


def test_guided_voice_continuation_and_one_shot(tmp_path):
    with TestClient(create_app(tmp_path / "voice.sqlite3")) as client:
        api = Client(client)
        profile = api.voice(SURESH, "My name is Suresh Kumar", "clarification",
                            locale="en-IN", intent="publish_profile")
        assert profile["field"] == "profession"
        assert profile["partial_payload"] == {"display_name": "Suresh Kumar"}
        one_shot = api.voice(
            SURESH,
            "My name is Suresh Kumar, plumber based in Koramangala, eight years experience, "
            "visit fee 300 rupees, serving Koramangala and Indiranagar; available now.",
            "proposal", locale="en-IN", intent="publish_profile",
        )["proposal"]
        assert one_shot["payload"]["service_areas"] == ["koramangala", "indiranagar"]
        assert one_shot["payload"]["visit_fee_paise"] == 30000
        assert api.get("/workers/worker_suresh/profile", SURESH)["status"] == "draft"
        api.confirm(SURESH, one_shot)

        context = {"intent": "create_job"}
        for phrase, field in (("Need a plumber in Indiranagar", "description"),
                              ("Leaking kitchen pipe", "requested_start_at")):
            outcome = api.voice(MEERA, phrase, "clarification", locale="en-IN", **context)
            assert outcome["field"] == field
            context["request_input"] = outcome["partial_payload"]
        result = api.voice(MEERA, "Right now", "proposal", locale="en-IN", **context)["proposal"]
        assert result["payload"] == {"profession": "plumber", "service_area": "indiranagar",
                                     "description": "Leaking kitchen pipe", "schedule_mode": "immediate"}
        assert api.confirm(MEERA, result)["status"] == "requested"
