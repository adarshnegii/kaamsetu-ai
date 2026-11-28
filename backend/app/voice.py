"""Rule-based extraction. This module never executes a business action."""
import re
import unicodedata
from datetime import datetime, time, timedelta

from . import db
from .actions import CUSTOMER_ACTIONS, IST, WORKER_ACTIONS
from .queries import conflict, earnings, inr, require_role
from .schemas import Area, Clarification, CreateJob, Kind, PAYLOADS, Profession, ProfileInput, Role

HINDI = {
    "आज": "today", "कल": "kal", "शाम": "evening", "बजे": "baje", "नकद": "cash",
    "मिले": "mile", "मुझे": "mujhe", "मेरा": "mera", "कितना": "kitna", "पैसा": "paisa",
    "बाकी": "pending", "है": "hai", "काम": "kaam", "हो": "ho", "गया": "gaya",
    "नहीं": "nahi", "या": "ya", "रुपये": "rupaye", "रुपए": "rupaye", "से": "se",
    "आ": "aa", "सकता": "sakta", "हूँ": "hoon", "मैं": "main", "साल": "saal",
    "प्लंबर": "plumber", "इलेक्ट्रीशियन": "electrician", "पांच": "paanch", "पाँच": "paanch",
    "तीन": "teen", "सौ": "sau", "आठ": "aath", "और": "aur", "छह": "chhah",
    "कोरमंगला": "koramangala", "इंदिरानगर": "indiranagar",
}
SMALL = {
    "zero": 0, "one": 1, "ek": 1, "two": 2, "do": 2, "three": 3, "teen": 3,
    "four": 4, "chaar": 4, "char": 4, "five": 5, "paanch": 5, "panch": 5,
    "six": 6, "chhah": 6, "che": 6, "seven": 7, "saat": 7, "eight": 8, "aath": 8,
    "nine": 9, "nau": 9, "ten": 10, "das": 10, "eleven": 11, "twelve": 12,
    "thirteen": 13, "fourteen": 14, "fifteen": 15, "sixteen": 16, "seventeen": 17,
    "eighteen": 18, "nineteen": 19, "twenty": 20, "thirty": 30, "forty": 40,
    "fifty": 50, "pachaas": 50, "pachas": 50, "sixty": 60, "seventy": 70,
    "eighty": 80, "ninety": 90,
}
SCALES = {"hundred": 100, "sau": 100, "thousand": 1000, "hazaar": 1000, "hazar": 1000,
          "lakh": 100000}
NUMBER = re.compile(r"(?<!\w)[0-9]+(?:[,.][0-9]+)*(?!\w)")
RUPEES = re.compile(r"(?:[0-9]+|[0-9]{1,3}(?:,[0-9]{3})+|[0-9]{1,2}(?:,[0-9]{2})*,[0-9]{3})(?:\.[0-9]{1,2})?")
WORDS = re.compile(
    r"\b(?:" + "|".join(SMALL) + r")\b(?:[ -]+(?:and[ -]+)?\b(?:"
    + "|".join(SMALL | SCALES) + r")\b)*"
)
MONEY_KINDS = {"propose_quote", "counter_quote", "record_cash"}
HOUR_PATTERN = r"(?<![\d:])(\d{1,2})(?::([0-5]\d))?\s*(am|pm)?(?![\d:])"
DATE_MARKER = r"\b(?:today|aaj|tomorrow|kal|evening|shaam|sham)\b"

def normalize(value):
    value = unicodedata.normalize("NFKC", value).casefold()
    for source, dest in HINDI.items():
        value = re.sub(r"(?<![^\W\d_])" + source + r"(?![^\W\d_])", dest, value)
    value = "".join(str(unicodedata.decimal(c)) if c.isdecimal() else c for c in value)
    return " ".join(value.split())

def word_value(match):
    total = current = 0
    for word in re.split(r"[ -]+", match.group()):
        if word in SMALL:
            current += SMALL[word]
        elif word == "hundred" or word == "sau":
            current *= 100
        elif word in SCALES:
            total += current * SCALES[word]
            current = 0
    return str(total + current)

def amounts(text):
    # In phrases such as "700 kar do", the last token is a verb.
    text = re.sub(r"\b(?:kar|de) do\b", "", text)
    if re.search(r"(?:[-−]\s*₹?\s*\d|\b(?:minus|negative|paise|dollars?|euros?|pounds?)\b|[$€£])", text):
        return []
    values = []
    for match in NUMBER.finditer(WORDS.sub(word_value, text)):
        if not RUPEES.fullmatch(match.group()):
            return []
        whole, _, fraction = match.group().replace(",", "").partition(".")
        if len(whole) > 7:
            return []
        values.append(int(whole) * 100 + int(fraction.ljust(2, "0")))
    return values

def query_intent(text, context):
    if re.fullmatch(r"(?:yes[, ]*|haan[, ]*)?(?:confirm|okay|ok|yes|haan|thik hai)[.! ]*", text):
        return None
    if re.search(r"\b(?:owed|outstanding|pending|earnings|dues)\b", text) and re.search(
        r"\b(?:how much|kitna|show|what|mera|earnings)\b", text
    ):
        return "read_outstanding"
    if re.search(r"\b(?:reminder|remind)\b", text) and "draft" in text:
        return "create_reminder_draft"
    if re.search(r"\b(?:cash|nakad)\b", text) and re.search(r"\b(?:mile|mila|received|got|record)\b", text):
        return "record_cash"
    if re.search(r"\b(?:kaam ho gaya|job (?:is )?(?:done|complete[d]?)|finished|complete (?:the )?job)\b", text):
        return "complete_job"
    if context.intent:
        return context.intent
    if re.search(r"\b(?:chahiye|need|looking for|require)\b", text):
        return "create_job"
    if re.search(r"\b(?:come at|aa sakt[ai]|propose (?:a )?slot)\b", text):
        return "propose_slot"
    if re.search(r"\b(?:experience|anubhav)\b", text):
        return "publish_profile"
    return None

def clarification(field, payload=None, prompt=None):
    return Clarification(field=field, prompt=prompt or f"Please provide {field.replace('_', ' ')}.",
                         partial_payload=payload or {}).model_dump(mode="json")

def local_today(now):
    return db.instant(now).astimezone(IST).date()

def relevant_date(text, now):
    today = local_today(now)
    if re.search(r"\b(?:today|aaj)\b", text):
        return today
    if re.search(r"\btomorrow\b", text):
        return today + timedelta(days=1)
    return None

def hours(hour, minute, meridiem, evening=False):
    hour = int(hour)
    minute = int(minute or 0)
    if meridiem or evening:
        if not 1 <= hour <= 12:
            return []
        return [time(hour % 12 + (12 if meridiem == "pm" or evening and not meridiem else 0), minute)]
    if 1 <= hour <= 12:
        return [time(hour % 12, minute), time(hour % 12 + 12, minute)]
    return [time(hour, minute)] if 0 <= hour < 24 else []

def local_stamp(day, clock):
    return db.stamp(datetime.combine(day, clock, IST))

def window(text, now):
    day = relevant_date(text, now)
    if day is None:
        return None
    evening = bool(re.search(r"\b(?:evening|shaam|sham)\b", text))
    match = re.search(HOUR_PATTERN + r"\s*(?:to|se|–|-)\s*" + HOUR_PATTERN, text)
    if match:
        start_h, start_m, start_period, end_h, end_m, end_period = match.groups()
        starts = hours(start_h, start_m, start_period or end_period, evening)
        ends = hours(end_h, end_m, end_period, evening)
        pairs = [(a, b) for a in starts for b in ends if a < b]
        if len(pairs) == 1:
            return tuple(local_stamp(day, value) for value in pairs[0])
        return None
    if evening:
        return local_stamp(day, time(17)), local_stamp(day, time(20))
    return None

def slot(text, job, now):
    text = WORDS.sub(word_value, text)
    match = re.search(r"(?:\bat\s+)?" + HOUR_PATTERN, text)
    if not match or re.search(r"\b(?:kal|or|ya)\b", text):
        return None
    start = db.instant(job.requested_start_at).astimezone(IST)
    end = db.instant(job.requested_end_at).astimezone(IST)
    specified = relevant_date(text, now)
    candidates = []
    day = specified or start.date()
    stop = min(end.date(), specified) if specified else end.date()
    allowed = hours(*match.groups(), evening=bool(re.search(r"\b(?:evening|shaam|sham)\b", text)))
    while day <= stop and len(candidates) < 2 and allowed:
        for clock in allowed:
            value = datetime.combine(day, clock, IST)
            if start <= value and value + db.HOUR <= end:
                candidates.append(value)
        if day == stop:
            break
        day += timedelta(days=1)
    return db.stamp(candidates[0]) if len(candidates) == 1 else None

def find_areas(text):
    return [Area(match.group().replace(" ", "_"))
            for match in re.finditer(r"\b(?:koramangala|indiranagar|hsr[ _]layout)\b", text)]

def profession_of(text):
    match = re.search(r"\b(plumber|electrician)\b", text)
    return Profession(match.group()) if match else None

def publish_input(text, context, now):
    payload = context.profile_input.model_dump(mode="json", exclude_none=True) if context.profile_input else {}
    next_field = next((field for field in ProfileInput.model_fields if field not in payload), None)
    name = re.search(r"\b(?:main|i am|my name is) ([\w'-]+)(?: hoon|\b)", text)
    experience = re.search(r"\b(\d+)\s*(?:years?|saal)\b", WORDS.sub(word_value, text))
    locations = list(dict.fromkeys(find_areas(text)))
    fee = re.search(r"\b(?:visit (?:fee|charge)|charges?)\b\s*(?:is|of|hai)?\s*(.*)", text)
    values = amounts(fee.group(1)) if fee else []
    if not fee and next_field == "visit_fee_paise":
        values = amounts(text)
    time_range = window(text, now)
    if len(values) == 1:
        payload["visit_fee_paise"] = values[0]
    if name:
        payload["display_name"] = name.group(1).title()
    if experience:
        payload["experience_years"] = int(experience.group(1))
    elif next_field == "experience_years" and re.fullmatch(r"\d{1,2}[.]?", WORDS.sub(word_value, text)):
        payload["experience_years"] = int(WORDS.sub(word_value, text).rstrip("."))
    if profession_of(text):
        payload["profession"] = profession_of(text)
    if locations and "base_area" not in payload:
        payload["base_area"] = locations[0]
    elif locations:
        payload["service_areas"] = locations
    if time_range:
        payload["availability"] = [dict(starts_at=time_range[0], ends_at=time_range[1])]
    payload = ProfileInput.model_validate(payload).model_dump(mode="json", exclude_none=True)
    for field in ProfileInput.model_fields:
        if field not in payload:
            return clarification(field, payload)
    return payload

def job_input(text, now):
    parsed = {}
    locations = find_areas(text)
    if locations and len(set(locations)) == 1:
        parsed["service_area"] = locations[0]
    if profession_of(text):
        parsed["profession"] = profession_of(text)
    period = window(text, now)
    if period:
        parsed["requested_start_at"], parsed["requested_end_at"] = period
    description = re.search(r"(.+?)\s+ke liye\b", text)
    if not description:
        description = re.search(r"\bfor\s+(.+?)(?:\s+in\b|\s+today\b|\s+tomorrow\b|[.!?]*$)", text)
    if description:
        value = re.sub(DATE_MARKER, "", description.group(1))
        value = re.sub(r"\b(?:koramangala|indiranagar|hsr[ _]layout|mein|me)\b", "", value)
        value = " ".join(value.split()).strip(" ,.?!")
        if value:
            parsed["description"] = value[:1].upper() + value[1:]
    for field in CreateJob.model_fields:
        if field not in parsed:
            return clarification(field, parsed)
    return parsed

def interpret(connection, actor, request, context, job, pending, now):
    text = normalize(request.text)
    kind = query_intent(text, context)
    correction = bool(re.search(r"\b(?:nahi|nahin|not|instead|iska amount|change (?:it|the amount))\b", text))
    negated = re.search(r"\b(?:do not|don't|did not|didn't|cannot|can't|never|mat)\b", text)
    if correction and pending and kind is None and pending.kind in MONEY_KINDS:
        kind = pending.kind
    if negated or (correction and kind not in MONEY_KINDS):
        return clarification("intent", prompt="Which action would you like to propose?")
    if kind is None:
        return clarification("intent", prompt="Use the explicit confirmation control for an active proposal, or describe an action.")
    if kind == "read_outstanding":
        amount = earnings(connection, actor)["outstanding_paise"]
        speech = f"Aapke {inr(amount)} pending hain." if request.locale != "en-IN" else f"You are owed {inr(amount)}."
        return dict(type="read_result", kind=kind, data={"outstanding_paise": amount}, speech_text=speech)
    kind = Kind(kind)
    if kind in WORKER_ACTIONS:
        require_role(actor, Role.worker)
    if kind in CUSTOMER_ACTIONS:
        require_role(actor, Role.customer)
    if kind == Kind.publish_profile:
        payload = publish_input(text, context, now)
        return payload if payload.get("type") else (kind, payload, None)
    if kind == Kind.create_job:
        payload = job_input(text, now)
        return payload if payload.get("type") else (kind, payload, None)
    if job is None:
        return clarification("job_id", prompt="Open the job and try this command again.")
    payload = {"job_id": job.id}
    if kind in MONEY_KINDS:
        values = amounts(text)
        if correction:
            if pending is None:
                return clarification("pending_proposal_id", payload, "Select the active amount proposal to correct.")
            if pending.kind != kind or pending.payload.get("job_id") != job.id:
                raise conflict("stale_proposal", "Select a current proposal for this action and job.")
            rejected = re.search(r"\b(?:nahi|nahin|not)\b", text)
            if rejected and (len(values) != 2 or values[0] != pending.payload.get("amount_paise")):
                return clarification("amount_paise", payload, "State the original amount and its replacement.")
            if rejected:
                values = values[1:]
        if len(values) != 1 or re.search(r"\b(?:ya|or|maybe|around|about|lagbhag|approximately)\b", text):
            options = " or ".join(inr(value) for value in values)
            return clarification("amount_paise", payload, f"Which exact amount did you mean? {options}".strip())
        payload = dict(pending.payload) if correction else payload
        payload["amount_paise"] = values[0]
    if kind in {Kind.counter_quote, Kind.accept_quote} and "quotation_id" not in payload:
        quote = db.one(connection, db.quotations, job_id=job.id, status="pending")
        if quote is None or quote.proposed_by_role == actor.role:
            return clarification("quotation_id", payload)
        payload["quotation_id"] = quote.id
    if kind == Kind.propose_slot:
        start = slot(text, job, now)
        if start is None:
            return clarification("slot_start_at", payload, "Which date and time, including AM or PM, should the slot start?")
        payload["slot_start_at"] = start
    if kind in {Kind.invite_worker, Kind.reverse_cash, Kind.submit_review, Kind.approve_reminder_draft}:
        field = next(field for field in PAYLOADS[kind].model_fields if field != "job_id")
        return clarification(field, payload)
    if not correction and kind in {
        Kind.complete_job, Kind.confirm_slot, Kind.consent_contact, Kind.accept_quote,
    } and not re.search(r"\b(?:confirm|consent|share|accept|agree|complete|completed|finished|done|gaya)\b", text):
        return clarification("intent", payload)
    return kind, payload, pending if correction and kind in MONEY_KINDS else None
