"""Rule-based extraction. This module never executes a business action."""
import re
import unicodedata
from datetime import date, datetime, time, timedelta

from pydantic import ValidationError

from . import db
from .actions import CUSTOMER_ACTIONS, IST, WORKER_ACTIONS
from .queries import conflict, earnings, inr, require_role
from .schemas import Area, Clarification, Kind, PAYLOADS, Profession, ProfileInput, Role

HINDI = {
    "आज": "today", "कल": "kal", "शाम": "evening", "बजे": "baje", "नकद": "cash",
    "मिले": "mile", "मुझे": "mujhe", "मेरा": "mera", "कितना": "kitna", "पैसा": "paisa",
    "बाकी": "pending", "है": "hai", "काम": "kaam", "हो": "ho", "गया": "gaya",
    "नहीं": "nahi", "नही": "nahi", "न": "na", "मत": "mat", "या": "ya",
    "रुपये": "rupaye", "रुपए": "rupaye", "से": "se",
    "आ": "aa", "सकता": "sakta", "हूँ": "hoon", "मैं": "main", "साल": "saal",
    "प्लंबर": "plumber", "इलेक्ट्रीशियन": "electrician", "पांच": "paanch", "पाँच": "paanch",
    "तीन": "teen", "सौ": "sau", "आठ": "aath", "और": "aur", "छह": "chhah",
    "सात": "saat", "साढ़े": "saadhe", "डेढ़": "dedh", "ढाई": "dhai",
    "पौने": "paune", "सवा": "sawa", "आधा": "half",
    "मिला": "mila", "मिली": "mili", "प्राप्त": "received",
    "नाम": "naam", "अनुभव": "anubhav", "चाहिए": "chahiye", "रुपया": "rupaye",
    "सेवा": "service", "इलाका": "area", "अभी": "abhi",
    "सुबह": "morning", "दोपहर": "afternoon", "तक": "tak", "एचएसआर": "hsr", "लेआउट": "layout",
    "के लिए": "ke liye", "में": "mein", "चार": "chaar", "दो": "do", "एक": "ek",
    "नौ": "nau", "दस": "das", "पचास": "pachaas", "हजार": "hazaar", "हज़ार": "hazaar",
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
SPACE_GROUPED = re.compile(r"(?<![\w.,])[0-9]{1,3}(?: [0-9]{3})+\b")
RUPEES = re.compile(
    r"(?:[0-9]+|[0-9]{1,3}(?:,[0-9]{3})+|[0-9]{1,2}(?:,[0-9]{2})*,[0-9]{3})(?:\.[0-9]{1,2})?"
)
WORDS = re.compile(
    r"\b(?:(?:saadhe|sadhe|saade|sade)\s+)?(?:" + "|".join(SMALL) + r")\b(?:[ -]+(?:and[ -]+)?\b(?:"
    + "|".join(SMALL | SCALES) + r")\b)*"
)
MONEY_KINDS = {"propose_quote", "counter_quote", "record_cash"}
NUMBER_WORD = re.compile(r"\b(?:" + "|".join(SMALL) + r")\b")
NUMERIC_AMOUNT = r"(?:(?:₹|inr|rs\.?)\s*)?[0-9]+(?:[,.][0-9]+| [0-9]{3}\b)*(?:\s*(?:rupees?|rupaye))?"
REPLACEMENT = re.compile(
    rf"(?:not\s+{NUMERIC_AMOUNT}\s*,?\s*(?:make it\s+)?{NUMERIC_AMOUNT}(?:\s+instead)?"
    rf"|{NUMERIC_AMOUNT}\s+(?:nahi|nahin)\s*,?\s*{NUMERIC_AMOUNT})[.!। ]*"
)
NEGATION = re.compile(
    r"\b(?:no|not|never|without|none|neither|nothing|cannot|nahi|nahin|nai|na|mat|bina|"
    r"unreceived|unpaid|denied|refused|failed|haven['’]?t|hasn['’]?t|hadn['’]?t|didn['’]?t|don['’]t|"
    r"doesn['’]?t|can['’]t|wasn['’]?t|weren['’]?t|isn['’]?t|aren['’]?t)\b"
)
REFERENCE = re.compile(
    r"\b(?:reference|ref|tracking|(?:order|job|ticket|invoice)\s*(?:id|number|no))\b"
    r"|\b(?:order|job|ticket|invoice)\s+(?:is\s+)?\d|#\s*\d"
)
AMOUNT_UNCERTAINTY = re.compile(r"\b(?:ya|or|maybe|around|about|lagbhag|approximately|plus|extra)\b")
HOUR_PATTERN = r"(?<![\w:])(\d+)(?:\s*:\s*(\d+))?\s*([ap]\.?\s*m\.?)?(?![\w:])"
TIME_CANDIDATE = re.compile(HOUR_PATTERN)
ISO_DATE = re.compile(r"\b[0-9]{4}-[0-9]{2}-[0-9]{2}\b")
TIME_UNCERTAINTY = re.compile(
    r"\b(?:maybe|perhaps|possibly|probably|around|about|lagbhag|shayad|or|ya|kal|quarter|half|past)\b"
)
DATE_MARKER = r"\b(?:today|aaj|tomorrow|kal|evening|shaam|sham)\b"

def normalize(value):
    value = unicodedata.normalize("NFKC", value).casefold()
    for source, dest in HINDI.items():
        value = re.sub(r"(?<![^\W\d_])" + source + r"(?![^\W\d_])", dest, value)
    value = "".join(str(unicodedata.decimal(c)) if c.isdecimal() else c for c in value)
    return " ".join(value.split())

def word_value(match):
    words = re.split(r"[ -]+", match.group())
    if words[0] in {"saadhe", "sadhe", "saade", "sade"}:
        if len(words) == 3 and words[2] == "sau" and 1 <= SMALL.get(words[1], 0) <= 9:
            return str(SMALL[words[1]] * 100 + 50)
        return match.group()
    total = 0
    previous_scale = max(SCALES.values()) + 1
    start = 0
    for index, word in enumerate(words):
        if word in SCALES and SCALES[word] >= 1000:
            scale = SCALES[word]
            chunk = small_number(words[start:index])
            if not chunk or scale >= previous_scale:
                return match.group()
            total += chunk * scale
            previous_scale = scale
            start = index + 1
    tail = words[start:]
    if start and tail[:1] == ["and"]:
        tail = tail[1:]
        if not tail:
            return match.group()
    chunk = small_number(tail) if tail else 0
    return str(total + chunk) if chunk is not None else match.group()

def small_number(words):
    if not words:
        return None
    hundreds = 0
    if len(words) >= 2 and words[1] in {"sau", "hundred"} and 1 <= SMALL.get(words[0], 0) <= 9:
        hundreds = SMALL[words[0]] * 100
        words = words[2:]
        if not words:
            return hundreds
        if words[0] == "and":
            words = words[1:]
    if len(words) == 1:
        return hundreds + SMALL[words[0]] if words[0] in SMALL else None
    if len(words) == 2 and SMALL.get(words[0], 0) >= 20 and SMALL[words[0]] % 10 == 0:
        units = SMALL.get(words[1], 0)
        if 1 <= units <= 9:
            return hundreds + SMALL[words[0]] + units
    return None

def amounts(text):
    # In phrases such as "700 kar do", the last token is a verb.
    text = re.sub(r"\b(?:kar|de) do\b", "", text)
    if re.search(r"(?:[-−]\s*₹?\s*\d|\b(?:minus|negative|paise|dollars?|euros?|pounds?|half|"
                 r"quarter|dedh|derh|dhai|adhai|paune|pauna|sawa|sava|point|decimal)\b|[$€£])", text):
        return []
    text = SPACE_GROUPED.sub(lambda match: match.group().replace(" ", ""), text)
    text = WORDS.sub(word_value, text)
    if WORDS.search(text) or re.search(r"\b(?:saadhe|sadhe|saade|sade|sau|hundred|thousand|hazaar|hazar|lakh)\b", text):
        return []
    matches = list(NUMBER.finditer(text))
    if re.search(r"\d", NUMBER.sub("", text)):
        return []
    values = []
    for match in matches:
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
    if re.search(r"\b(?:owed|outstanding|pending|earnings|dues|baaki|baki|due)\b", text) and re.search(
        r"\b(?:how much|kitna|show|what|mera|earnings)\b", text
    ):
        return "read_outstanding"
    if re.search(r"\b(?:reminder|remind)\b", text) and "draft" in text:
        return "create_reminder_draft"
    if re.search(r"\b(?:cash|nakad)\b", text) and re.search(r"\b(?:mile|mila|mili|received|got|record)\b", text):
        return "record_cash"
    if re.search(r"\b(?:kaam ho gaya|job (?:is )?(?:done|complete[d]?)|work (?:is )?(?:done|complete[d]?)|finished|complete (?:the )?job)\b", text):
        return "complete_job"
    if context.intent:
        return context.intent
    if re.search(r"\b(?:chahiye|need|looking for|require)\b", text):
        return "create_job"
    if re.search(r"\b(?:come (?:at|in)|aa sakt[ai]|propose (?:a )?slot)\b", text):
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
    explicit = ISO_DATE.findall(text)
    if explicit:
        if len(explicit) != 1 or re.search(r"\b(?:today|aaj|tomorrow|kal)\b", text):
            return None
        try:
            return date.fromisoformat(explicit[0])
        except ValueError:
            return None
    if re.search(r"\b(?:today|aaj)\b", text):
        return today
    if re.search(r"\btomorrow\b", text):
        return today + timedelta(days=1)
    return None

def hours(hour, minute, meridiem, evening=False):
    if len(hour) > 2 or (minute is not None and not re.fullmatch(r"[0-5]\d", minute)):
        return []
    hour = int(hour)
    minute = int(minute or 0)
    if meridiem:
        meridiem = re.sub(r"[.\s]", "", meridiem)
        if not 1 <= hour <= 12:
            return []
        return [time(hour % 12 + (12 if meridiem == "pm" else 0), minute)]
    if evening and 1 <= hour <= 12:
        return [time(hour % 12 + 12, minute)]
    if 1 <= hour <= 12:
        return [time(hour % 12, minute), time(hour % 12 + 12, minute)]
    return [time(hour, minute)] if 0 <= hour < 24 else []

def local_stamp(day, clock):
    return db.stamp(datetime.combine(day, clock, IST))

def time_text(text):
    text = re.sub(r"\bnoon\b", "12pm", text)
    text = re.sub(r"\bmidnight\b", "12am", text)
    return NUMBER_WORD.sub(lambda match: str(SMALL[match.group()]), text)

def uncertain_time(text):
    unparsed = TIME_CANDIDATE.sub("", text)
    return (
        TIME_UNCERTAINTY.search(text)
        or re.search(r"\d|\b[ap]\s*\.?\s*m\b", unparsed)
        or (re.search(r"\b(?:today|aaj)\b", text) and re.search(r"\btomorrow\b", text))
    )

def window(text, now):
    day = relevant_date(text, now)
    if day is None:
        return None
    evening = bool(re.search(r"\b(?:evening|shaam|sham)\b", text))
    text = time_text(ISO_DATE.sub("", text))
    candidates = list(TIME_CANDIDATE.finditer(text))
    if uncertain_time(text):
        return None
    match = re.search(HOUR_PATTERN + r"\s*(?:to|se|tak|–|-)\s*" + HOUR_PATTERN, text)
    if match and len(candidates) == 2:
        start_h, start_m, start_period, end_h, end_m, end_period = match.groups()
        starts = hours(start_h, start_m, start_period or end_period, evening)
        ends = hours(end_h, end_m, end_period, evening)
        pairs = [(a, b) for a in starts for b in ends if a < b]
        if len(pairs) == 1:
            return tuple(local_stamp(day, value) for value in pairs[0])
        return None
    if evening and not candidates and not re.search(r"\b(?:baje|o['’]clock)\b", text):
        return local_stamp(day, time(17)), local_stamp(day, time(20))
    return None

def slot(text, job, now):
    relative = re.search(r"\bin ([0-9]+) (hours?|minutes?)\b", time_text(text))
    if relative and len(list(TIME_CANDIDATE.finditer(time_text(text)))) == 1 and not uncertain_time(time_text(text)):
        count = int(relative[1])
        if 0 < count <= 1440:
            delta = timedelta(hours=count) if relative[2].startswith("hour") else timedelta(minutes=count)
            return db.stamp(db.instant(now) + delta)
        return None
    specified = relevant_date(text, now)
    if ISO_DATE.search(text) and specified is None:
        return None
    text = time_text(ISO_DATE.sub("", text))
    candidates = list(TIME_CANDIDATE.finditer(text))
    if len(candidates) != 1 or uncertain_time(text):
        return None
    match = candidates[0]
    start = db.instant(job.requested_start_at).astimezone(IST)
    end = db.instant(job.requested_end_at).astimezone(IST)
    candidates = []
    day = specified or start.date()
    stop = min(end.date(), specified) if specified else end.date()
    allowed = hours(*match.groups())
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

PROFILE_PROMPTS = {
    "display_name": ("What name should appear on your profile?", "आपका नाम क्या है?", "Aapka naam kya hai?"),
    "profession": ("Are you a plumber or an electrician?", "आप प्लंबर हैं या इलेक्ट्रीशियन?", "Plumber ya electrician?"),
    "experience_years": ("How many years of experience do you have?", "कितने साल का अनुभव है?", "Kitne saal ka experience hai?"),
    "base_area": ("Which area are you based in?", "आप किस इलाके में रहते हैं?", "Aap kis area mein hain?"),
    "visit_fee_paise": ("What is your visit charge in rupees?", "आपका विज़िट शुल्क कितने रुपये है?", "Visit charge kitne rupaye hai?"),
    "service_areas": ("Which areas do you serve?", "आप किन इलाकों में काम करते हैं?", "Kaun se areas mein kaam karte hain?"),
    "availability": ("When are you available? Say the date, start and end, or say available now.",
                     "किस दिन और किस समय आप उपलब्ध हैं?", "Kis din aur kis time available hain?"),
}

def localized(messages, locale):
    return messages[{"en-IN": 0, "hi-IN": 1, "hi-Latn": 2}[locale]]

def publish_input(text, context, now, locale, raw):
    payload = context.profile_input.model_dump(mode="json", exclude_none=True) if context.profile_input else {}
    next_field = next((field for field in ProfileInput.model_fields if field not in payload), None)
    name = re.search(
        r"(?i)(?:my name is|(?:mera|मेरा) (?:naam|नाम)|i am|main|मैं|name is)\s+(.+?)"
        r"(?=\s+(?:hoon|हूँ|from|in|a plumber|an electrician|plumber|electrician|mein|में|with)\b|[,.;।]|$)", raw,
    )
    bare_name = raw.strip(" .!।")
    if (not name and next_field == "display_name" and not profession_of(text) and not find_areas(text)
            and not re.search(r"\b(?:available|experience|anubhav|visit|charge|today|tomorrow|aaj|kal)\b", text)):
        if bare_name and all(c.isalpha() or unicodedata.category(c).startswith("M") or c in " '-’" for c in bare_name):
            payload["display_name"] = bare_name
    if name:
        candidate = re.sub(r"\s+(?:hai|है)$", "", name[1].strip(), flags=re.I)
        if normalize(candidate) not in {"a", "an", "plumber", "electrician", "available now"}:
            payload["display_name"] = candidate
    number_text = WORDS.sub(word_value, text)
    experience = re.search(r"(?<!\w)([-+−]?\s*\d+(?:[., ]\d+)*)\s*(?:years?|saal)\b", number_text)
    if not experience:
        experience = re.search(r"\b(?:experience|anubhav) (?:to |is )?([0-9]+)\b", number_text)
    if not experience and next_field == "experience_years":
        experience = re.fullmatch(r"([-+−]?\s*\d+(?:[., ]\d+)*)[.!]?", number_text)
    locations = list(dict.fromkeys(find_areas(text)))
    fee = re.search(r"\b(?:visit (?:fee|charge)|charges?)\b\s*(?:is|of|hai)?\s*(.*)", text)
    values = amounts(fee.group(1)) if fee else []
    if not fee and next_field == "visit_fee_paise":
        values = amounts(text)
    time_range = window(text, now)
    if len(values) == 1:
        payload["visit_fee_paise"] = values[0]
    if experience:
        value = experience.group(1).strip()
        payload["experience_years"] = int(value) if value.isdecimal() else value
    if profession_of(text):
        payload["profession"] = profession_of(text)
    base_label = re.search(r"\b(?:based in|base area|base|from) (koramangala|indiranagar|hsr[ _]layout)\b", text)
    service_label = re.search(r"\b(?:serving|serve|service areas?)\s+([^.;]+)", text)
    if base_label:
        payload["base_area"] = find_areas(base_label[1])[0]
    elif locations and "base_area" not in payload:
        payload["base_area"] = locations[0]
    elif locations and not service_label:
        payload["service_areas"] = locations
    if service_label and (service_areas := list(dict.fromkeys(find_areas(service_label[1])))):
        payload["service_areas"] = service_areas
    if re.search(r"\b(?:available now|abhi available)\b", text):
        time_range = now, db.stamp(db.instant(now) + 3 * db.HOUR)
    if time_range and time_range[1] > now:
        payload["availability"] = [dict(starts_at=time_range[0], ends_at=time_range[1])]
    try:
        payload = ProfileInput.model_validate(payload).model_dump(mode="json", exclude_none=True)
    except ValidationError as exc:
        invalid_fields = [entry["loc"][0] for entry in exc.errors()]
        valid = {field: value for field, value in payload.items() if field not in invalid_fields}
        return clarification(invalid_fields[0], valid, exc.errors()[0]["msg"])
    for field in ProfileInput.model_fields:
        if field not in payload:
            return clarification(field, payload, localized(PROFILE_PROMPTS[field], locale))
    return payload

def job_input(text, context, now, locale, raw):
    parsed = context.request_input.model_dump(mode="json", exclude_unset=True, exclude_none=True) if context.request_input else {}
    locations = find_areas(text)
    if locations and len(set(locations)) == 1:
        parsed["service_area"] = locations[0]
    if profession_of(text):
        parsed["profession"] = profession_of(text)
    period = window(text, now)
    changing_window = bool(period or ISO_DATE.search(text) or re.search(DATE_MARKER, text)
                           or re.search(r"\b(?:reschedule|change (?:the )?(?:date|time))\b", text))
    if re.search(r"\b(?:as soon as possible|right now|immediate(?:ly)?|abhi)\b", text):
        parsed.pop("requested_start_at", None)
        parsed.pop("requested_end_at", None)
        parsed["schedule_mode"] = "immediate"
    elif period and period[0] > now and db.instant(period[1]) - db.instant(period[0]) >= db.HOUR:
        parsed.pop("schedule_mode", None)
        parsed["requested_start_at"], parsed["requested_end_at"] = period
    elif changing_window:
        parsed.pop("schedule_mode", None)
        parsed.pop("requested_start_at", None)
        parsed.pop("requested_end_at", None)
    explicit_description = re.search(r"(?i)\b(?:description|problem)\s*(?:is|to|:)\s+(.+)", raw)
    description = re.search(r"(.+?)\s+ke liye\b", text)
    if not description:
        description = re.search(r"\bfor\s+(.+?)(?:\s+in\b|\s+today\b|\s+tomorrow\b|[.!?]*$)", text)
    if description:
        value = re.sub(DATE_MARKER, "", description.group(1))
        value = re.sub(r"\b(?:koramangala|indiranagar|hsr[ _]layout|mein|me)\b", "", value)
        value = " ".join(value.split()).strip(" ,.?!")
        if value:
            parsed["description"] = value[:1].upper() + value[1:]
    if explicit_description:
        parsed["description"] = explicit_description[1].strip()
    if not parsed.get("description") and context.request_input is not None and not locations and not profession_of(text) and not changing_window:
        if not re.search(r"\b(?:today|tomorrow|abhi|right now|immediate|as soon as possible)\b", text):
            parsed["description"] = raw.strip()
    if "description" in parsed and not 10 <= len(parsed["description"]) <= 500:
        del parsed["description"]
    questions = {
        "description": ("Describe what needs doing in 10 to 500 characters.", "काम का विवरण 10 से 500 अक्षरों में बताएं।", "Kaam ka description 10 se 500 characters mein batayein."),
        "profession": ("Do you need a plumber or an electrician?", "प्लंबर या इलेक्ट्रीशियन चाहिए?", "Plumber ya electrician chahiye?"),
        "service_area": ("Which service area?", "किस इलाके में सेवा चाहिए?", "Kaun se area mein service chahiye?"),
        "requested_start_at": ("Say right now or give a future IST date and a start and end at least one hour apart.",
                               "अभी कहें या भविष्य की तारीख और समय बताएं।", "Abhi boliye, ya aage ki date, start aur end time batayein."),
        "requested_end_at": ("What time should the window end (IST)?", "समय कब तक चाहिए?", "End time kya hai?"),
    }
    fields = ("description", "profession", "service_area")
    if parsed.get("schedule_mode") != "immediate":
        fields += ("requested_start_at", "requested_end_at")
    for field in fields:
        if field not in parsed:
            return clarification(field, parsed, localized(questions[field], locale))
    return parsed

def interpret(connection, actor, request, context, job, pending, now):
    text = normalize(request.text)
    kind = query_intent(text, context)
    correction_text = re.sub(r"\s+(?:kar|de) do(?=[.!। ]*$)", "", text)
    explicit_correction = REPLACEMENT.fullmatch(WORDS.sub(word_value, correction_text))
    correction = explicit_correction or re.search(r"\b(?:instead|iska amount|change (?:it|the amount))\b", text)
    if correction and pending and kind is None and pending.kind in MONEY_KINDS:
        kind = pending.kind
    guided = kind in {"publish_profile", "create_job"}
    if guided and re.search(r"\b(?:or|ya)\b", text):
        draft = context.profile_input if kind == "publish_profile" else context.request_input
        return clarification("intent", draft.model_dump(mode="json", exclude_unset=True) if draft else None,
                             "Choose one answer for that field, or use the form.")
    if (NEGATION.search(text) and not explicit_correction) or (correction and kind not in MONEY_KINDS and not guided):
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
        payload = publish_input(text, context, now, request.locale, request.text.strip())
        return payload if payload.get("type") else (kind, payload, None)
    if kind == Kind.create_job:
        payload = job_input(text, context, now, request.locale, request.text)
        return payload if payload.get("type") else (kind, payload, None)
    if job is None:
        return clarification("job_id", prompt="Open the job and try this command again.")
    payload = {"job_id": job.id}
    if kind in MONEY_KINDS:
        if kind == Kind.record_cash and re.search(r"\b(?:due|owed|outstanding|pending|baaki|baki)\b", text):
            return clarification("intent", payload, "State only the cash actually received, or ask for the outstanding balance.")
        if REFERENCE.search(text):
            return clarification("intent", payload, "State the exact amount without order or job references.")
        if kind in {Kind.propose_quote, Kind.counter_quote} and not correction:
            amount_only = re.fullmatch(
                rf"{NUMERIC_AMOUNT}(?:(?:\s+(?:or|ya|and)\s+|,\s+){NUMERIC_AMOUNT})*[.!। ]*", text,
            )
            if not amount_only and not re.search(r"₹|\b(?:inr|rs|rupees?|rupaye|quot(?:e|ation)|offer|price)\b", text):
                if not WORDS.fullmatch(text.rstrip(".!। ")):
                    return clarification("intent", payload, "State the amount you want to quote.")
        values = amounts(text)
        if correction:
            if pending is None:
                return clarification("pending_proposal_id", payload, "Select the active amount proposal to correct.")
            if pending.kind != kind or pending.payload.get("job_id") != job.id:
                raise conflict("stale_proposal", "Select a current proposal for this action and job.")
            if explicit_correction and (len(values) != 2 or values[0] != pending.payload.get("amount_paise")):
                return clarification("amount_paise", payload, "State the original amount and its replacement.")
            if explicit_correction:
                values = values[1:]
        if len(values) != 1 or AMOUNT_UNCERTAINTY.search(text):
            options = " or ".join(inr(value) for value in values)
            return clarification("amount_paise", payload, f"Which exact amount did you mean? {options}".strip())
        if kind == Kind.record_cash and values[0] <= 0:
            return clarification("amount_paise", payload, "Enter the positive cash amount you received.")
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
