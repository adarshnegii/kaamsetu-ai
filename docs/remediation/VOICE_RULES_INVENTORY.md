# Voice rules inventory

All references and verbatim excerpts are from baseline `eb14046`. Locale selects presentation and browser recognition language. The same parser runs for all three locales. Examples are source-traced or existing fixture expectations, with no new runtime claims.

## Intent and action coverage

`backend/app/schemas.py:21–37,134–160` enumerates 16 action kinds and binds each to a payload schema. `backend/app/actions.py:15–19,312–326` assigns worker-only and customer-only roles. Counter, accept and contact consent use participant ownership and handler rules. Clock advance is a structured action for either booked participant and is excluded from VoiceIntent. Outstanding is the sole read-only intent and calls worker-only earnings (`queries.py:189–199`).

| Intent | Recognition and representative editable utterances |
|---|---|
| publish_profile | Screen context or experience/anubhav. With required profile fragment through service areas, EN “Today from 5pm to 8pm.”, HI “आज शाम ५ से ८ बजे”, Hinglish “Aaj shaam 5 se 8 baje.” supply availability and prepare publication when the range is valid. First-turn sample and service area turn below. |
| create_job | need/chahiye/looking for/require or context, with one locality, trade, description and range. EN “I need a plumber for kitchen pipe repair in Indiranagar today evening.”, HI/mixed “इंदिरानगर आज शाम kitchen pipe repair ke liye प्लंबर chahiye”, Hinglish “Indiranagar mein aaj shaam kitchen pipe repair ke liye plumber chahiye.” Pure Hindi request grammar is unsupported. |
| propose_slot | come at/aa sakt[ai]/propose slot or context, owned invited job and exactly one fitting start. EN “I can come at 5 today”, HI “आज ५ बजे आ सकता हूँ”, Hinglish “Aaj 5 baje aa sakta hoon.” for a 17:00–20:00 IST window. |
| propose_quote | Context required. EN “Quote 700 rupees”, HI “७०० रुपये”, Hinglish “700 rupaye” for worker with a slot-confirmed job and no quote. |
| counter_quote | Context and opposite participant's pending quote required. EN “Offer 600 rupees”, HI “६०० रुपये”, Hinglish “600 rupaye offer karungi”. |
| confirm_slot | Explicit context only, customer with proposed slot. EN “Confirm the slot.”, HI/mixed “slot confirm करें”, Hinglish “Slot confirm kar do”. No pure Hindi confirmation token. |
| accept_quote | Explicit context only, opposite participant on current pending quote. EN “Accept the quote.”, HI/mixed “quote accept करें”, Hinglish “Quote accept kar do”. No pure Hindi acceptance token. |
| consent_contact | Explicit context only on booked/completed job. EN “Share my contact.”, HI/mixed “contact share करें”, Hinglish “Contact share kar do”. No pure Hindi consent token. |
| complete_job | Keyword phrase or context with assent verb. EN “The job is done”, HI “काम हो गया”, Hinglish “Kaam ho gaya” at/after booked start. |
| record_cash | Cash plus receipt marker or context, completed job with enough outstanding. EN “I received 500 rupees in cash”, HI “मुझे ₹५०० नकद मिले”, Hinglish “500 rupaye cash mile.” |
| create_reminder_draft | reminder/remind plus substring draft or context, completed job with positive balance. EN “Make a payment reminder draft”, HI/mixed “reminder draft बनाओ”, Hinglish “Payment reminder ka draft banao.” No pure Hindi trigger. |
| read_outstanding | Worker query, no job required. EN “How much am I owed?”, HI “मेरा कितना पैसा बाकी है?”, Hinglish “Mera kitna paisa pending hai?” |
| invite_worker / reverse_cash / submit_review / approve_reminder_draft | Schema context accepted. Parser always asks for first non-job field (worker_id / transaction_id / rating / draft_id). No utterance prepares these actions. Use structured controls. |
| advance_demo_clock | Structured only. No voice utterance. |

The explicit context examples for confirm slot, accept quote and consent are API-context cases. Normal screen context only supplies profile, slot proposal, first quote and counter intents as applicable. No language example is claimed for a pure Hindi grammar the parser does not implement. Positive examples assume valid roles, matching business thresholds and the applicable transition state. Existing assertions are in `docs/DEMO_SCRIPT.md:35–89`, `backend/tests/test_journey.py:120–280` and `backend/tests/test_voice_audit.py:15–62,140–194`.

## Interpretation and safety findings

- Normalization folds and transliterates based on a fixed dictionary, including Unicode decimal digits. All descriptions and names extracted from normalized text can lose casing or original wording. Name gets only one token and “I am a plumber” can capture “A”. First trade match wins. Profile splits localities by whether base_area already existed, so one turn with two locations only fills the first base area. Next turn with any locations overwrites service areas. Routine contextual answers are interpreted by the same global priority rules and can be diverted.
- Priority is confirmation-only utterance → outstanding query → reminder draft → cash → completion → screen-supplied intent → request → slot → profile → fallback. Strong lexical matches can beat an intended task (for example a description mentioning pending money). A bare explicit context can also dominate a distinct utterance. “Not X, make it Y” and “X nahi, Y” compare the old value against the selected proposal. Vague correction markers accept one amount and depend on same-kind, actor, job, version and expiry checks. Pending ID alone does not supply a job. Valid replacement marks the prior proposal superseded at preparation. A normal newly prepared proposal does not supersede another merely by being displayed.
- Negation is utterance-wide, not scoped. It rejects positive uses of “zero” and can miss equivalent unsupported variants, double negatives and non-INR currencies outside the exclusion list. Currency is optional. An isolated unrelated number can satisfy contextual amount extraction if the lexical gate passes. The uncertain amount and job-reference filters reduce ambiguity but do not prove semantics. Direct typed handlers and explicit confirmation remain essential.
- Today/tomorrow and bare evening are narrow. Roman kal and Devanagari कल are intentionally unresolved. No relative offsets, weekdays, calendar-date grammar or cross-midnight windows. Evening window defaults 17:00–20:00 IST. Start inherits end meridiem if omitted. A range needs exactly one ordered pair. Slot needs exactly one candidate across request dates including a full hour, then handler checks future and availability. Long windows and Python date extremes deserve bounded/overflow test coverage. Bare “00” is midnight, while “12” without meridiem can be ambiguous.
- Request description accepts before “ke liye” or after “for” up to “in”, today, tomorrow or punctuation/end. It strips locality/time markers and title-cases first character only. Description-only follow-up loses past fields. `profile_input` continuation validates fields and drops invalid values, then asks in schema order. See strict expected-failure test in `backend/tests/test_voice_audit.py:60–62,126–130`.
- Role checks, owned job resolution, proposal ownership and same-job validation precede contextual use (`service.py:118–132`). Read, clarification or preparation never executes the business action. An unknown command with active context may follow that context's handler. Contextual assent patterns are broad, so treated as proposed intent only. Voice confirmation-only tokens return clarification, and even a successful action preparation uses separate explicit confirmation.

## Exact parser patterns, synonym tables and response strings

The excerpts include regex construction and dynamic prompt expressions so punctuation, ordering and interpolation are traceable.

### Normalization, numeric grammar, money and intent dispatch

`backend/app/voice.py:13–168`

```text
 13  HINDI = {
 14      "आज": "today", "कल": "kal", "शाम": "evening", "बजे": "baje", "नकद": "cash",
 15      "मिले": "mile", "मुझे": "mujhe", "मेरा": "mera", "कितना": "kitna", "पैसा": "paisa",
 16      "बाकी": "pending", "है": "hai", "काम": "kaam", "हो": "ho", "गया": "gaya",
 17      "नहीं": "nahi", "नही": "nahi", "न": "na", "मत": "mat", "या": "ya",
 18      "रुपये": "rupaye", "रुपए": "rupaye", "से": "se",
 19      "आ": "aa", "सकता": "sakta", "हूँ": "hoon", "मैं": "main", "साल": "saal",
 20      "प्लंबर": "plumber", "इलेक्ट्रीशियन": "electrician", "पांच": "paanch", "पाँच": "paanch",
 21      "तीन": "teen", "सौ": "sau", "आठ": "aath", "और": "aur", "छह": "chhah",
 22      "सात": "saat", "साढ़े": "saadhe", "डेढ़": "dedh", "ढाई": "dhai",
 23      "पौने": "paune", "सवा": "sawa", "आधा": "half",
 24      "मिला": "mila", "मिली": "mili", "प्राप्त": "received",
 25      "कोरमंगला": "koramangala", "इंदिरानगर": "indiranagar",
 26  }
 27  SMALL = {
 28      "zero": 0, "one": 1, "ek": 1, "two": 2, "do": 2, "three": 3, "teen": 3,
 29      "four": 4, "chaar": 4, "char": 4, "five": 5, "paanch": 5, "panch": 5,
 30      "six": 6, "chhah": 6, "che": 6, "seven": 7, "saat": 7, "eight": 8, "aath": 8,
 31      "nine": 9, "nau": 9, "ten": 10, "das": 10, "eleven": 11, "twelve": 12,
 32      "thirteen": 13, "fourteen": 14, "fifteen": 15, "sixteen": 16, "seventeen": 17,
 33      "eighteen": 18, "nineteen": 19, "twenty": 20, "thirty": 30, "forty": 40,
 34      "fifty": 50, "pachaas": 50, "pachas": 50, "sixty": 60, "seventy": 70,
 35      "eighty": 80, "ninety": 90,
 36  }
 37  SCALES = {"hundred": 100, "sau": 100, "thousand": 1000, "hazaar": 1000, "hazar": 1000,
 38            "lakh": 100000}
 39  NUMBER = re.compile(r"(?<!\w)[0-9]+(?:[,.][0-9]+)*(?!\w)")
 40  SPACE_GROUPED = re.compile(r"(?<![\w.,])[0-9]{1,3}(?: [0-9]{3})+\b")
 41  RUPEES = re.compile(
 42      r"(?:[0-9]+|[0-9]{1,3}(?:,[0-9]{3})+|[0-9]{1,2}(?:,[0-9]{2})*,[0-9]{3})(?:\.[0-9]{1,2})?"
 43  )
 44  WORDS = re.compile(
 45      r"\b(?:(?:saadhe|sadhe|saade|sade)\s+)?(?:" + "|".join(SMALL) + r")\b(?:[ -]+(?:and[ -]+)?\b(?:"
 46      + "|".join(SMALL | SCALES) + r")\b)*"
 47  )
 48  MONEY_KINDS = {"propose_quote", "counter_quote", "record_cash"}
 49  NUMBER_WORD = re.compile(r"\b(?:" + "|".join(SMALL) + r")\b")
 50  NUMERIC_AMOUNT = r"(?:(?:₹|inr|rs\.?)\s*)?[0-9]+(?:[,.][0-9]+| [0-9]{3}\b)*(?:\s*(?:rupees?|rupaye))?"
 51  REPLACEMENT = re.compile(
 52      rf"(?:not\s+{NUMERIC_AMOUNT}\s*,?\s*(?:make it\s+)?{NUMERIC_AMOUNT}(?:\s+instead)?"
 53      rf"|{NUMERIC_AMOUNT}\s+(?:nahi|nahin)\s*,?\s*{NUMERIC_AMOUNT})[.!। ]*"
 54  )
 55  NEGATION = re.compile(
 56      r"\b(?:no|not|never|without|none|zero|neither|nothing|cannot|nahi|nahin|nai|na|mat|bina|"
 57      r"unreceived|unpaid|denied|refused|failed|haven['’]?t|hasn['’]?t|hadn['’]?t|didn['’]?t|don['’]t|"
 58      r"doesn['’]?t|can['’]t|wasn['’]?t|weren['’]?t|isn['’]?t|aren['’]?t)\b"
 59  )
 60  REFERENCE = re.compile(
 61      r"\b(?:reference|ref|tracking|(?:order|job|ticket|invoice)\s*(?:id|number|no))\b"
 62      r"|\b(?:order|job|ticket|invoice)\s+(?:is\s+)?\d|#\s*\d"
 63  )
 64  AMOUNT_UNCERTAINTY = re.compile(r"\b(?:ya|or|maybe|around|about|lagbhag|approximately|plus|extra)\b")
 65  HOUR_PATTERN = r"(?<![\w:])(\d+)(?:\s*:\s*(\d+))?\s*([ap]\.?\s*m\.?)?(?![\w:])"
 66  TIME_CANDIDATE = re.compile(HOUR_PATTERN)
 67  TIME_UNCERTAINTY = re.compile(
 68      r"\b(?:maybe|perhaps|possibly|probably|around|about|lagbhag|shayad|or|ya|kal|quarter|half|past)\b"
 69  )
 70  DATE_MARKER = r"\b(?:today|aaj|tomorrow|kal|evening|shaam|sham)\b"
 71
 72  def normalize(value):
 73      value = unicodedata.normalize("NFKC", value).casefold()
 74      for source, dest in HINDI.items():
 75          value = re.sub(r"(?<![^\W\d_])" + source + r"(?![^\W\d_])", dest, value)
 76      value = "".join(str(unicodedata.decimal(c)) if c.isdecimal() else c for c in value)
 77      return " ".join(value.split())
 78
 79  def word_value(match):
 80      words = re.split(r"[ -]+", match.group())
 81      if words[0] in {"saadhe", "sadhe", "saade", "sade"}:
 82          if len(words) == 3 and words[2] == "sau" and 1 <= SMALL.get(words[1], 0) <= 9:
 83              return str(SMALL[words[1]] * 100 + 50)
 84          return match.group()
 85      total = 0
 86      previous_scale = max(SCALES.values()) + 1
 87      start = 0
 88      for index, word in enumerate(words):
 89          if word in SCALES and SCALES[word] >= 1000:
 90              scale = SCALES[word]
 91              chunk = small_number(words[start:index])
 92              if not chunk or scale >= previous_scale:
 93                  return match.group()
 94              total += chunk * scale
 95              previous_scale = scale
 96              start = index + 1
 97      tail = words[start:]
 98      if start and tail[:1] == ["and"]:
 99          tail = tail[1:]
100          if not tail:
101              return match.group()
102      chunk = small_number(tail) if tail else 0
103      return str(total + chunk) if chunk is not None else match.group()
104
105  def small_number(words):
106      if not words:
107          return None
108      hundreds = 0
109      if len(words) >= 2 and words[1] in {"sau", "hundred"} and 1 <= SMALL.get(words[0], 0) <= 9:
110          hundreds = SMALL[words[0]] * 100
111          words = words[2:]
112          if not words:
113              return hundreds
114          if words[0] == "and":
115              words = words[1:]
116      if len(words) == 1:
117          return hundreds + SMALL[words[0]] if words[0] in SMALL else None
118      if len(words) == 2 and SMALL.get(words[0], 0) >= 20 and SMALL[words[0]] % 10 == 0:
119          units = SMALL.get(words[1], 0)
120          if 1 <= units <= 9:
121              return hundreds + SMALL[words[0]] + units
122      return None
123
124  def amounts(text):
125      # In phrases such as "700 kar do", the last token is a verb.
126      text = re.sub(r"\b(?:kar|de) do\b", "", text)
127      if re.search(r"(?:[-−]\s*₹?\s*\d|\b(?:minus|negative|paise|dollars?|euros?|pounds?|half|"
128                   r"quarter|dedh|derh|dhai|adhai|paune|pauna|sawa|sava|point|decimal)\b|[$€£])", text):
129          return []
130      text = SPACE_GROUPED.sub(lambda match: match.group().replace(" ", ""), text)
131      text = WORDS.sub(word_value, text)
132      if WORDS.search(text) or re.search(r"\b(?:saadhe|sadhe|saade|sade|sau|hundred|thousand|hazaar|hazar|lakh)\b", text):
133          return []
134      matches = list(NUMBER.finditer(text))
135      if re.search(r"\d", NUMBER.sub("", text)):
136          return []
137      values = []
138      for match in matches:
139          if not RUPEES.fullmatch(match.group()):
140              return []
141          whole, _, fraction = match.group().replace(",", "").partition(".")
142          if len(whole) > 7:
143              return []
144          values.append(int(whole) * 100 + int(fraction.ljust(2, "0")))
145      return values
146
147  def query_intent(text, context):
148      if re.fullmatch(r"(?:yes[, ]*|haan[, ]*)?(?:confirm|okay|ok|yes|haan|thik hai)[.! ]*", text):
149          return None
150      if re.search(r"\b(?:owed|outstanding|pending|earnings|dues|baaki|baki)\b", text) and re.search(
151          r"\b(?:how much|kitna|show|what|mera|earnings)\b", text
152      ):
153          return "read_outstanding"
154      if re.search(r"\b(?:reminder|remind)\b", text) and "draft" in text:
155          return "create_reminder_draft"
156      if re.search(r"\b(?:cash|nakad)\b", text) and re.search(r"\b(?:mile|mila|mili|received|got|record)\b", text):
157          return "record_cash"
158      if re.search(r"\b(?:kaam ho gaya|job (?:is )?(?:done|complete[d]?)|finished|complete (?:the )?job)\b", text):
159          return "complete_job"
160      if context.intent:
161          return context.intent
162      if re.search(r"\b(?:chahiye|need|looking for|require)\b", text):
163          return "create_job"
164      if re.search(r"\b(?:come at|aa sakt[ai]|propose (?:a )?slot)\b", text):
165          return "propose_slot"
166      if re.search(r"\b(?:experience|anubhav)\b", text):
167          return "publish_profile"
168      return None
```

### Clarification, relative time, scheduling and entities

`backend/app/voice.py:170–268`

```text
170  def clarification(field, payload=None, prompt=None):
171      return Clarification(field=field, prompt=prompt or f"Please provide {field.replace('_', ' ')}.",
172                           partial_payload=payload or {}).model_dump(mode="json")
173
174  def local_today(now):
175      return db.instant(now).astimezone(IST).date()
176
177  def relevant_date(text, now):
178      today = local_today(now)
179      if re.search(r"\b(?:today|aaj)\b", text):
180          return today
181      if re.search(r"\btomorrow\b", text):
182          return today + timedelta(days=1)
183      return None
184
185  def hours(hour, minute, meridiem, evening=False):
186      if len(hour) > 2 or (minute is not None and not re.fullmatch(r"[0-5]\d", minute)):
187          return []
188      hour = int(hour)
189      minute = int(minute or 0)
190      if meridiem:
191          meridiem = re.sub(r"[.\s]", "", meridiem)
192          if not 1 <= hour <= 12:
193              return []
194          return [time(hour % 12 + (12 if meridiem == "pm" else 0), minute)]
195      if evening and 1 <= hour <= 12:
196          return [time(hour % 12 + 12, minute)]
197      if 1 <= hour <= 12:
198          return [time(hour % 12, minute), time(hour % 12 + 12, minute)]
199      return [time(hour, minute)] if 0 <= hour < 24 else []
200
201  def local_stamp(day, clock):
202      return db.stamp(datetime.combine(day, clock, IST))
203
204  def time_text(text):
205      text = re.sub(r"\bnoon\b", "12pm", text)
206      text = re.sub(r"\bmidnight\b", "12am", text)
207      return NUMBER_WORD.sub(lambda match: str(SMALL[match.group()]), text)
208
209  def uncertain_time(text):
210      unparsed = TIME_CANDIDATE.sub("", text)
211      return (
212          TIME_UNCERTAINTY.search(text)
213          or re.search(r"\d|\b[ap]\s*\.?\s*m\b", unparsed)
214          or (re.search(r"\b(?:today|aaj)\b", text) and re.search(r"\btomorrow\b", text))
215      )
216
217  def window(text, now):
218      day = relevant_date(text, now)
219      if day is None:
220          return None
221      evening = bool(re.search(r"\b(?:evening|shaam|sham)\b", text))
222      text = time_text(text)
223      candidates = list(TIME_CANDIDATE.finditer(text))
224      if uncertain_time(text):
225          return None
226      match = re.search(HOUR_PATTERN + r"\s*(?:to|se|–|-)\s*" + HOUR_PATTERN, text)
227      if match and len(candidates) == 2:
228          start_h, start_m, start_period, end_h, end_m, end_period = match.groups()
229          starts = hours(start_h, start_m, start_period or end_period, evening)
230          ends = hours(end_h, end_m, end_period, evening)
231          pairs = [(a, b) for a in starts for b in ends if a < b]
232          if len(pairs) == 1:
233              return tuple(local_stamp(day, value) for value in pairs[0])
234          return None
235      if evening and not candidates and not re.search(r"\b(?:baje|o['’]clock)\b", text):
236          return local_stamp(day, time(17)), local_stamp(day, time(20))
237      return None
238
239  def slot(text, job, now):
240      text = time_text(text)
241      candidates = list(TIME_CANDIDATE.finditer(text))
242      if len(candidates) != 1 or uncertain_time(text):
243          return None
244      match = candidates[0]
245      start = db.instant(job.requested_start_at).astimezone(IST)
246      end = db.instant(job.requested_end_at).astimezone(IST)
247      specified = relevant_date(text, now)
248      candidates = []
249      day = specified or start.date()
250      stop = min(end.date(), specified) if specified else end.date()
251      allowed = hours(*match.groups())
252      while day <= stop and len(candidates) < 2 and allowed:
253          for clock in allowed:
254              value = datetime.combine(day, clock, IST)
255              if start <= value and value + db.HOUR <= end:
256                  candidates.append(value)
257          if day == stop:
258              break
259          day += timedelta(days=1)
260      return db.stamp(candidates[0]) if len(candidates) == 1 else None
261
262  def find_areas(text):
263      return [Area(match.group().replace(" ", "_"))
264              for match in re.finditer(r"\b(?:koramangala|indiranagar|hsr[ _]layout)\b", text)]
265
266  def profession_of(text):
267      match = re.search(r"\b(plumber|electrician)\b", text)
268      return Profession(match.group()) if match else None
```

### Profile and customer request continuation and extraction

`backend/app/voice.py:270–334`

```text
270  def publish_input(text, context, now):
271      payload = context.profile_input.model_dump(mode="json", exclude_none=True) if context.profile_input else {}
272      next_field = next((field for field in ProfileInput.model_fields if field not in payload), None)
273      name = re.search(r"\b(?:main|i am|my name is) ([\w'-]+)(?: hoon|\b)", text)
274      number_text = WORDS.sub(word_value, text)
275      experience = re.search(r"(?<!\w)([-+−]?\s*\d+(?:[., ]\d+)*)\s*(?:years?|saal)\b", number_text)
276      if not experience and next_field == "experience_years":
277          experience = re.fullmatch(r"([-+−]?\s*\d+(?:[., ]\d+)*)[.!]?", number_text)
278      locations = list(dict.fromkeys(find_areas(text)))
279      fee = re.search(r"\b(?:visit (?:fee|charge)|charges?)\b\s*(?:is|of|hai)?\s*(.*)", text)
280      values = amounts(fee.group(1)) if fee else []
281      if not fee and next_field == "visit_fee_paise":
282          values = amounts(text)
283      time_range = window(text, now)
284      if len(values) == 1:
285          payload["visit_fee_paise"] = values[0]
286      if name:
287          payload["display_name"] = name.group(1).title()
288      if experience:
289          value = experience.group(1).strip()
290          payload["experience_years"] = int(value) if value.isdecimal() else value
291      if profession_of(text):
292          payload["profession"] = profession_of(text)
293      if locations and "base_area" not in payload:
294          payload["base_area"] = locations[0]
295      elif locations:
296          payload["service_areas"] = locations
297      if time_range:
298          payload["availability"] = [dict(starts_at=time_range[0], ends_at=time_range[1])]
299      try:
300          payload = ProfileInput.model_validate(payload).model_dump(mode="json", exclude_none=True)
301      except ValidationError as exc:
302          invalid_fields = [entry["loc"][0] for entry in exc.errors()]
303          valid = {field: value for field, value in payload.items() if field not in invalid_fields}
304          return clarification(invalid_fields[0], valid, exc.errors()[0]["msg"])
305      for field in ProfileInput.model_fields:
306          if field not in payload:
307              return clarification(field, payload)
308      return payload
309
310  def job_input(text, now):
311      parsed = {}
312      locations = find_areas(text)
313      if locations and len(set(locations)) == 1:
314          parsed["service_area"] = locations[0]
315      if profession_of(text):
316          parsed["profession"] = profession_of(text)
317      period = window(text, now)
318      if period:
319          parsed["requested_start_at"], parsed["requested_end_at"] = period
320      description = re.search(r"(.+?)\s+ke liye\b", text)
321      if not description:
322          description = re.search(r"\bfor\s+(.+?)(?:\s+in\b|\s+today\b|\s+tomorrow\b|[.!?]*$)", text)
323      if description:
324          value = re.sub(DATE_MARKER, "", description.group(1))
325          value = re.sub(r"\b(?:koramangala|indiranagar|hsr[ _]layout|mein|me)\b", "", value)
326          value = " ".join(value.split()).strip(" ,.?!")
327          if value:
328              parsed["description"] = value[:1].upper() + value[1:]
329      if len(parsed.get("description", "")) > 500:
330          del parsed["description"]
331      for field in CreateJob.model_fields:
332          if field not in parsed:
333              return clarification(field, parsed, "Complete the description, trade, area and time window in the customer request form.")
334      return parsed
```

### Interpreter and hardcoded outcomes

`backend/app/voice.py:336–410`

```text
336  def interpret(connection, actor, request, context, job, pending, now):
337      text = normalize(request.text)
338      kind = query_intent(text, context)
339      correction_text = re.sub(r"\s+(?:kar|de) do(?=[.!। ]*$)", "", text)
340      explicit_correction = REPLACEMENT.fullmatch(WORDS.sub(word_value, correction_text))
341      correction = explicit_correction or re.search(r"\b(?:instead|iska amount|change (?:it|the amount))\b", text)
342      if correction and pending and kind is None and pending.kind in MONEY_KINDS:
343          kind = pending.kind
344      if (NEGATION.search(text) and not explicit_correction) or (correction and kind not in MONEY_KINDS):
345          return clarification("intent", prompt="Which action would you like to propose?")
346      if kind is None:
347          return clarification("intent", prompt="Use the explicit confirmation control for an active proposal, or describe an action.")
348      if kind == "read_outstanding":
349          amount = earnings(connection, actor)["outstanding_paise"]
350          speech = f"Aapke {inr(amount)} pending hain." if request.locale != "en-IN" else f"You are owed {inr(amount)}."
351          return dict(type="read_result", kind=kind, data={"outstanding_paise": amount}, speech_text=speech)
352      kind = Kind(kind)
353      if kind in WORKER_ACTIONS:
354          require_role(actor, Role.worker)
355      if kind in CUSTOMER_ACTIONS:
356          require_role(actor, Role.customer)
357      if kind == Kind.publish_profile:
358          payload = publish_input(text, context, now)
359          return payload if payload.get("type") else (kind, payload, None)
360      if kind == Kind.create_job:
361          payload = job_input(text, now)
362          return payload if payload.get("type") else (kind, payload, None)
363      if job is None:
364          return clarification("job_id", prompt="Open the job and try this command again.")
365      payload = {"job_id": job.id}
366      if kind in MONEY_KINDS:
367          if kind == Kind.record_cash and re.search(r"\b(?:due|owed|outstanding|pending|baaki|baki)\b", text):
368              return clarification("intent", payload, "State only the cash actually received, or ask for the outstanding balance.")
369          if REFERENCE.search(text):
370              return clarification("intent", payload, "State the exact amount without order or job references.")
371          if kind in {Kind.propose_quote, Kind.counter_quote} and not correction:
372              amount_only = re.fullmatch(
373                  rf"{NUMERIC_AMOUNT}(?:(?:\s+(?:or|ya|and)\s+|,\s+){NUMERIC_AMOUNT})*[.!। ]*", text,
374              )
375              if not amount_only and not re.search(r"₹|\b(?:inr|rs|rupees?|rupaye|quot(?:e|ation)|offer|price)\b", text):
376                  if not WORDS.fullmatch(text.rstrip(".!। ")):
377                      return clarification("intent", payload, "State the amount you want to quote.")
378          values = amounts(text)
379          if correction:
380              if pending is None:
381                  return clarification("pending_proposal_id", payload, "Select the active amount proposal to correct.")
382              if pending.kind != kind or pending.payload.get("job_id") != job.id:
383                  raise conflict("stale_proposal", "Select a current proposal for this action and job.")
384              if explicit_correction and (len(values) != 2 or values[0] != pending.payload.get("amount_paise")):
385                  return clarification("amount_paise", payload, "State the original amount and its replacement.")
386              if explicit_correction:
387                  values = values[1:]
388          if len(values) != 1 or AMOUNT_UNCERTAINTY.search(text):
389              options = " or ".join(inr(value) for value in values)
390              return clarification("amount_paise", payload, f"Which exact amount did you mean? {options}".strip())
391          payload = dict(pending.payload) if correction else payload
392          payload["amount_paise"] = values[0]
393      if kind in {Kind.counter_quote, Kind.accept_quote} and "quotation_id" not in payload:
394          quote = db.one(connection, db.quotations, job_id=job.id, status="pending")
395          if quote is None or quote.proposed_by_role == actor.role:
396              return clarification("quotation_id", payload)
397          payload["quotation_id"] = quote.id
398      if kind == Kind.propose_slot:
399          start = slot(text, job, now)
400          if start is None:
401              return clarification("slot_start_at", payload, "Which date and time, including AM or PM, should the slot start?")
402          payload["slot_start_at"] = start
403      if kind in {Kind.invite_worker, Kind.reverse_cash, Kind.submit_review, Kind.approve_reminder_draft}:
404          field = next(field for field in PAYLOADS[kind].model_fields if field != "job_id")
405          return clarification(field, payload)
406      if not correction and kind in {
407          Kind.complete_job, Kind.confirm_slot, Kind.consent_contact, Kind.accept_quote,
408      } and not re.search(r"\b(?:confirm|consent|share|accept|agree|complete|completed|finished|done|gaya)\b", text):
409          return clarification("intent", payload)
410      return kind, payload, pending if correction and kind in MONEY_KINDS else None
```

### Contextual examples in the dock

`frontend/src/components/VoiceDock.tsx:302–322`

```text
302  function exampleCommands(role: Role, screen: ScreenContext): string[] {
303    if (screen.intent === 'publish_profile') {
304      return [
305        'Main Suresh hoon, Koramangala mein plumber hoon, aath saal ka experience hai, visit charge teen sau rupaye.',
306        'Koramangala aur Indiranagar',
307        'Aaj shaam 5 se 8 baje.',
308      ]
309    }
310    if (screen.intent === 'propose_slot') return ['Aaj 5 baje aa sakta hoon.']
311    if (screen.intent === 'propose_quote') return ['700 rupaye']
312    if (screen.intent === 'counter_quote') return ['600 rupaye offer karungi']
313    if (role === 'customer' && !screen.jobId) {
314      return ['Indiranagar mein aaj shaam kitchen pipe repair ke liye plumber chahiye.']
315    }
316    if (role === 'worker' && screen.jobId) {
317      return ['Kaam ho gaya', '500 rupaye cash mile.', 'Payment reminder ka draft banao.']
318    }
319    if (role === 'customer' && screen.jobId) return ['600 rupaye offer karungi']
320    if (role === 'worker') return ['Mera kitna paisa pending hai?']
321    return ['Indiranagar mein aaj shaam kitchen pipe repair ke liye plumber chahiye.']
322  }
```

### Frontend context and customer continuation guidance

`frontend/src/lib/voice/context.ts:8–67`

```text
  8  export function planTranscriptSubmit(text: string): { action: 'interpret'; text: string } | { action: 'ignore' } {
  9    const trimmed = text.trim()
 10    if (!trimmed) return { action: 'ignore' }
 11    return { action: 'interpret', text: trimmed }
 12  }
 13
 14  export function buildInterpretContext(input: {
 15    screen: ScreenContext
 16    followUp: boolean
 17    profileInput: ProfileInput | null
 18    proposalId: string | null
 19  }): InterpretContext {
 20    const context: InterpretContext = {}
 21    if (input.screen.intent) context.intent = input.screen.intent
 22    if (input.screen.jobId) context.job_id = input.screen.jobId
 23    if (input.followUp) {
 24      if (input.profileInput && Object.keys(input.profileInput).length > 0) {
 25        context.profile_input = input.profileInput
 26      }
 27    } else if (input.proposalId) {
 28      context.pending_proposal_id = input.proposalId
 29    }
 30    return context
 31  }
 32
 33  export function screenContextForJob(job: JobDetail, role: Role): ScreenContext {
 34    if (job.status === 'invited' && role === 'worker') {
 35      return { intent: 'propose_slot', jobId: job.id }
 36    }
 37    if (job.status === 'slot_confirmed') {
 38      const pending = job.quotations.find((quote) => quote.status === 'pending')
 39      if (role === 'worker' && !pending) return { intent: 'propose_quote', jobId: job.id }
 40      if (pending && pending.proposed_by_role !== role) return { intent: 'counter_quote', jobId: job.id }
 41    }
 42    return { jobId: job.id }
 43  }
 44
 45  export function profileInputFromPartial(intent: VoiceIntent | undefined, partial: unknown): ProfileInput | null {
 46    if (intent !== 'publish_profile' || !partial || typeof partial !== 'object' || Array.isArray(partial)) return null
 47    return partial as ProfileInput
 48  }
 49
 50  export function activeProposalId(proposal: Proposal | null): string | null {
 51    return proposal?.id ?? null
 52  }
 53
 54  const JOB_REQUEST_FIELDS = new Set(['description', 'service_area', 'requested_start_at', 'requested_end_at'])
 55
 56  export const JOB_FORM_GUIDANCE =
 57    'Voice cannot keep the rest of an unfinished job request. Complete the description, trade, area, and time in the request form. Nothing has been booked.'
 58
 59  /**
 60   * The interpret contract can continue a profile through `profile_input`.
 61   * It has no field for a partial create-job payload, so those clarifications go to the form.
 62   */
 63  export function continuationGuidance(field: string, intent: VoiceIntent | undefined): string | null {
 64    if (intent === 'publish_profile') return null
 65    if (intent === 'create_job' || JOB_REQUEST_FIELDS.has(field)) return JOB_FORM_GUIDANCE
 66    return null
 67  }
```

## Readbacks and frontend prompt sources

- `backend/app/actions.py:53–310` is the source of human-visible proposal summaries, including absolute IST dates, only locally approved reminder copy, and text echoed from job/review content. Exact summary expressions follow.
- `frontend/src/lib/voice/flows.ts:41–66,112–178` announces clarification (plus customer form guidance), read result, proposal summary and confirmation outcomes. `frontend/src/lib/labels.ts` formats the confirmed labels and monetary data.
- `frontend/src/components/VoiceDock.tsx:123–188,292–321` renders clarification, locale choices, confirmed outstanding, editable transcript, playback controls and contextual examples. Customer workspace repeats the Indiranagar request at `frontend/src/pages/CustomerHome.tsx:55–57,127–131`. Job detail repeats the slot and completion examples at `JobDetailPage.tsx:195,105`. Onboarding repeats the profile introduction at `OnboardingPage.tsx:110–114`. Earnings repeats the outstanding query at `EarningsPage.tsx:37`. Worker home suggests “Mera kitna paisa pending hai?” and “Kaam ho gaya” at `RoleHome.tsx:160,169`. The cash panel repeats “500 rupaye cash mile” at `JobDetailPage.tsx:338`. These are UI guidance, independent of parser recognition.
- `frontend/src/lib/voice/speech.ts:11–12,26–67,80–104` maps en-IN directly and both Hindi modes to hi-IN, takes one recognition alternative, accumulates interim/final text, and delegates voice selection to the browser. `VoiceProvider.tsx:100–149,269–311` keeps editable text, posts on express submission, and handles recognition errors. Role/route changes and late recognition callbacks need independent coverage.

### `backend/app/actions.py`

```text
 30              raise conflict()
 41  class PreparedAction:
 60          raise conflict()
 63          raise invalid("payload.availability", "Provide at least one window ending in the future.")
 86      return PreparedAction(
 87          f"Publish {payload.display_name}, {payload.profession} in {payload.base_area}, "
 88          f"{payload.experience_years} years of experience, {inr(payload.visit_fee_paise)} visit fee, "
 89          f"serving {areas}, available {times}?", execute,
 95          raise invalid("payload.requested_start_at", "Choose a start after simulated business time.")
 97          raise invalid("payload.requested_end_at", "Allow at least 60 minutes.")
105      return PreparedAction(
106          f"Request a {payload.profession} for {payload.description} in {payload.service_area} from "
107          f"{readback_slot(payload.requested_start_at)} to {readback_slot(payload.requested_end_at)}?", execute,
108      )
118          raise conflict("slot_unavailable", "This worker no longer matches the request.")
119      return PreparedAction(
120          f"Invite {worker['display_name']} for {action.job.description} with a "
121          f"{inr(worker['visit_fee_paise'])} visit fee?",
122          lambda: action.transition("invited", worker_id=payload.worker_id, visit_fee_paise=worker["visit_fee_paise"]),
129      return PreparedAction(
130          f"Propose {readback_slot(payload.slot_start_at)} for {action.job.description}?",
131          lambda: action.transition("slot_proposed", slot_start_at=payload.slot_start_at, slot_end_at=end),
132      )
138      return PreparedAction(
139          f"Confirm the {readback_slot(action.job.slot_start_at)} slot for {action.job.description}?",
140          lambda: action.transition("slot_confirmed"),
141      )
147          raise conflict()
149          raise conflict(message="Only the opposite participant may respond to this quotation.")
154          raise invalid("payload.amount_paise", f"Include the {inr(action.job.visit_fee_paise)} visit fee.")
166      return PreparedAction(f"{verb} {inr(amount)} inclusive for {action.job.description}?", execute)
167
168  @handles(Kind.propose_quote)
169  def propose_quote(action, payload):
172          raise conflict()
189      return PreparedAction(
190          f"Accept {inr(quote.amount_paise)} inclusive and book {action.job.description} for "
191          f"{readback_slot(action.job.slot_start_at)}?", execute,
192      )
199          raise conflict("consent_already_granted", "You already granted contact consent for this job.")
202      return PreparedAction(
203          f"Allow contact sharing after both participants consent for {action.job.description}?",
204          lambda: {**action.update_job(**{field: db.now()}), "contact_shared": shared},
205      )
212          raise conflict("clock_not_forward", "Simulated time has already reached this slot.")
218      return PreparedAction(f"Advance simulated time to {readback_slot(start)} for {action.job.description}?", execute)
219
220  @handles(Kind.complete_job)
221  def complete_job(action, payload):
224          raise conflict(message="The booked slot has not started in simulated business time.")
226      return PreparedAction(
227          f"Complete {action.job.description} at the agreed total of {inr(amount)}?",
228          lambda: action.transition("completed"),
229      )
242          raise conflict("amount_exceeds_outstanding", f"Only {inr(outstanding)} is outstanding.")
243      return PreparedAction(
244          f"Record {inr(payload.amount_paise)} cash for {action.job.description}, with "
245          f"{inr(outstanding - payload.amount_paise)} remaining?",
246          lambda: cash_entry(action, "cash_receipt", payload.amount_paise, outstanding - payload.amount_paise),
255          raise conflict(message="Select an unreversed receipt recorded by this worker.")
257      return PreparedAction(
258          f"Reverse the {inr(original.amount_paise)} cash receipt for {action.job.description}?",
259          lambda: cash_entry(action, "cash_reversal", original.amount_paise, outstanding + original.amount_paise, original.id),
260      )
266          raise conflict("review_already_exists", "This job already has a review.")
274      return PreparedAction(f"Submit a {payload.rating}-star review for {action.job.description}? {payload.comment}", execute)
275
276  @handles(Kind.create_reminder_draft)
277  def create_reminder(action, payload):
281          raise conflict(message="A reminder requires a positive outstanding balance.")
284      text = f"Hello {customer.display_name}, {inr(outstanding)} is outstanding for your {description}."
292      return PreparedAction(f"Create a local reminder draft? {text}", execute)
293
294  @handles(Kind.approve_reminder_draft)
295  def approve_reminder(action, payload):
301          raise conflict()
304          raise conflict("stale_proposal", "The job changed. Create a new reminder draft.")
310      return PreparedAction(f"Approve this local reminder draft? {draft.text}", execute)
311
312  def action_scope(connection, actor, kind, payload):
313      if kind in WORKER_ACTIONS:
```

### `frontend/src/lib/voice/speech.ts`

```text
 49        handlers.onError('Microphone permission is blocked. Type or dictate into the box instead.')
 53        handlers.onError('Speech recognition needs a connection. Type or dictate into the box instead.')
 57        handlers.onError('No speech was heard. Try again or type.')
 60      handlers.onError('Speech recognition stopped. You can type instead.')
 66      handlers.onError('Microphone could not start. Type or dictate into the box instead.')
```

### `frontend/src/context/VoiceProvider.tsx`

```text
107          message: 'Interpretation needs a connection to KaamSetu. Typing is saved in the box, and nothing was changed.',
113        dispatch({ type: 'error', message: 'Choose a demo identity first. Nothing was changed.' })
132        dispatch({ type: 'error', message: humanApiError(error) })
147          if (isCurrent()) announce(text)
171          if (isCurrent()) dispatch({ type: 'error', message: humanApiError(error) })
248            if (isCurrent()) announce(text)
273              message: 'Speech recognition needs a connection. Type or dictate into the box. Nothing was changed.',
280              message: 'Speech recognition is not available in this browser. Type or dictate into the box.',
```

### `frontend/src/lib/voice/machine.ts`

```text
 16    announcement: string
 31    announcement: '',
 48    | { type: 'error'; message: string }
 50    | { type: 'queued'; message: string }
 51    | { type: 'confirmed'; message: string }
 92        return { ...state, phase: 'listening', error: null, announcement: 'Listening' }
 96        return { ...state, phase: 'processing', error: null, announcement: 'Preparing' }
107          announcement: event.prompt,
119          announcement: event.proposal.summary,
130          announcement: event.speechText,
138        return { ...state, error: event.message, announcement: event.message, phase: restingPhase(state) }
146          announcement: 'Proposal dismissed. Nothing was saved.',
154          announcement: event.message,
164          announcement: event.message,
```

### `frontend/src/components/VoiceDock.tsx`

```text
  9  import { recognitionAvailable } from '../lib/voice/speech'
 14  const LOCALES: { value: Locale; label: string }[] = [
 15    { value: 'hi-Latn', label: 'Hinglish' },
 17    { value: 'en-IN', label: 'English' },
 34    const [wisprArmed, setWisprArmed] = useState(false)
 57        state.announcement !== state.read?.speechText,
 99              <p className="text-base font-semibold text-indigo">Check this, then confirm</p>
101              <p className="mt-1 text-base text-muted">Speech cannot confirm this. Press the button.</p>
107                  aria-label={`Confirm: ${state.proposal.summary}`}
109                  onClick={() => void voice.confirmProposal()}
111                  Confirm
131              <p className="text-muted">Listening prepares an action. A button confirms it.</p>
136            <legend className="mb-2 font-semibold">Speech language</legend>
138              {LOCALES.map((locale) => (
148                    name="speech-locale"
159          {state.read ? <p className="rounded-2xl border border-grove bg-emerald-50 px-3 py-3 text-lg">{state.read.speechText}</p> : null}
161            <p className="font-semibold text-grove">Confirmed outstanding {formatInr(state.read.outstandingPaise)}.</p>
186                setWisprArmed(false)
221                setWisprArmed(true)
224              Dictate with Wispr Flow
227              Enter prepares an action. It never confirms a booking or payment. Wispr Flow can type here; there is no
228              official Wispr integration.
229              {wisprArmed
230                ? ' The box is focused. If Wispr Flow is installed and supports this field, dictate with that app. KaamSetu does not detect whether the words came from Wispr Flow.'
231                : ' Press “Dictate with Wispr Flow” to focus the box, then dictate with the Wispr Flow app if it is installed and supports this field.'}
232              {!recognitionAvailable() ? '' : !online ? ' Speech recognition needs a connection.' : ''}
295    if (state.phase === 'confirmation') return state.offline ? 'Offline · needs confirmation' : 'Needs confirmation'
```

### `frontend/src/lib/labels.ts`

```text
  9    if (locality === 'koramangala') return 'Koramangala'
 10    if (locality === 'indiranagar') return 'Indiranagar'
 11    return 'HSR Layout'
 21        return 'Looking for a worker'
 23        return 'Invitation sent'
 25        return 'Time proposed'
 27        return 'Time confirmed'
 29        return 'Booked'
 31        return 'Completed'
 36    if (status === 'completed') return 'good'
 37    if (status === 'booked' || status === 'slot_confirmed') return 'active'
 38    return 'pending'
 43      return `Cash recorded. Outstanding is now ${formatInr(result.outstanding_paise)}.`
 46      return `Receipt reversed. Outstanding is now ${formatInr(result.outstanding_paise)}.`
 48    if (kind === 'publish_profile') return 'Profile published.'
 49    if (kind === 'create_job') return 'Service request saved.'
 50    if (kind === 'invite_worker') return 'Invitation sent.'
 51    if (kind === 'propose_slot') return 'Time proposal saved.'
 52    if (kind === 'confirm_slot') return 'Time confirmed.'
 53    if (kind === 'propose_quote') return 'Quotation saved.'
 54    if (kind === 'counter_quote') return 'Counteroffer saved.'
 55    if (kind === 'accept_quote') return 'Quote accepted. The job is booked.'
 61    if (kind === 'advance_demo_clock') return 'Simulated business time moved to the booked start.'
 62    if (kind === 'complete_job') return 'Job marked complete.'
 63    if (kind === 'submit_review') return 'Review saved.'
 64    if (kind === 'create_reminder_draft') return 'Reminder draft saved in the app. Nothing was sent.'
 65    if (kind === 'approve_reminder_draft') return 'Reminder draft approved. It stays in KaamSetu and is not sent.'
 66    return 'Confirmed.'
```

### `frontend/src/pages/OnboardingPage.tsx`

```text
 79        base_area: 'koramangala',
112          Example: Main Suresh hoon, Koramangala mein plumber hoon, aath saal ka experience hai, visit charge teen sau
```

### `frontend/src/pages/EarningsPage.tsx`

```text
 37          <p className="mt-1 text-lg">Ask “Mera kitna paisa pending hai?” Balances come from KaamSetu, not from this phone.</p>
```

### User-facing prompts at `frontend/src/components/VoiceDock.tsx:70–118`

```text
 70        <div className="sr-only" role="status" aria-live="polite" aria-atomic="true" data-testid="voice-live">
 71          {phase}. {state.announcement}
 72        </div>
 73
 74        {collapsed ? (
 75          <div className="flex items-center gap-3 px-4 py-3 xl:hidden">
 76            <MicButton disabled={micDisabled} phase={state.phase} onStart={voice.startListening} onStop={voice.stopListening} />
 77            <p className="min-w-0 flex-1 font-semibold">{phase}</p>
 78            <Button variant="quiet" aria-expanded={false} onClick={() => onCollapsedChange(false)}>
 79              Show voice assistant
 80            </Button>
 81          </div>
 82        ) : null}
 83
 84        <div className={cn('flex flex-col gap-3 px-4 py-4', collapsed && 'max-xl:hidden')}>
 85          <div className="flex items-start justify-between gap-3">
 86            <div>
 87              <h2 className="text-lg font-semibold text-navy">Voice assistant</h2>
 88              <p className="font-semibold" data-testid="voice-phase">
 89                {phase}
 90              </p>
 91            </div>
 92            <Button variant="quiet" className="xl:hidden" aria-expanded={true} onClick={() => onCollapsedChange(true)}>
 93              Hide voice assistant
 94            </Button>
 95          </div>
 96
 97          {state.proposal ? (
 98            <div className="rounded-2xl border-2 border-navy bg-white p-4">
 99              <p className="text-base font-semibold text-indigo">Check this, then confirm</p>
100              <p className="mt-1 text-lg font-semibold">{state.proposal.summary}</p>
101              <p className="mt-1 text-base text-muted">Speech cannot confirm this. Press the button.</p>
102              <p className="mt-1 text-base text-muted">Correct the transcript below if this is wrong, then send it again.</p>
103              <p className="mt-1 text-base text-muted">Expires {formatBusinessTime(state.proposal.expires_at)}</p>
104              <div className="mt-3 flex flex-wrap gap-2">
105                <Button
106                  variant="accent"
107                  aria-label={`Confirm: ${state.proposal.summary}`}
108                  disabled={state.phase === 'processing'}
109                  onClick={() => void voice.confirmProposal()}
110                >
111                  Confirm
112                </Button>
113                <Button variant="quiet" onClick={() => fieldRef.current?.focus()}>
114                  Edit transcript
115                </Button>
116                <Button variant="quiet" onClick={voice.rejectProposal}>
117                  Reject proposal
118                </Button>
```

### User-facing prompts at `frontend/src/components/VoiceDock.tsx:204–245`

```text
204          <div className="flex flex-wrap items-center gap-2">
205            <Button className="flex-1" disabled={state.phase === 'processing'} onClick={() => void voice.submitTranscript()}>
206              <Send aria-hidden="true" size={18} />
207              Send transcript
208            </Button>
209            {state.phase === 'speaking' ? (
210              <Button variant="quiet" onClick={voice.stopSpeaking}>
211                <VolumeX aria-hidden="true" size={18} />
212                Stop speaking
213              </Button>
214            ) : null}
215          </div>
216          <div className="rounded-xl border border-line bg-paper px-3 py-3">
217            <Button
218              variant="quiet"
219              onClick={() => {
220                fieldRef.current?.focus()
221                setWisprArmed(true)
222              }}
223            >
224              Dictate with Wispr Flow
225            </Button>
226            <p id={hintId} className="mt-2 text-base text-muted">
227              Enter prepares an action. It never confirms a booking or payment. Wispr Flow can type here; there is no
228              official Wispr integration.
229              {wisprArmed
230                ? ' The box is focused. If Wispr Flow is installed and supports this field, dictate with that app. KaamSetu does not detect whether the words came from Wispr Flow.'
231                : ' Press “Dictate with Wispr Flow” to focus the box, then dictate with the Wispr Flow app if it is installed and supports this field.'}
232              {!recognitionAvailable() ? '' : !online ? ' Speech recognition needs a connection.' : ''}
233            </p>
234          </div>
235          <div>
236            <h3 className="font-semibold">Examples you can edit</h3>
237            <ul className="mt-2 flex flex-col gap-2">
238              {examples.map((example) => (
239                <li key={example}>
240                  <button
241                    type="button"
242                    className="w-full break-words rounded-xl border border-line bg-white px-3 py-2 text-left text-base hover:border-indigo"
243                    onClick={() => voice.setTranscript(example)}
244                  >
245                    {example}
```

### User-facing prompts at `frontend/src/lib/voice/flows.ts:108–177`

```text
108      onStaleBusinessState: () => void
109    },
110  ): Promise<{ stale: boolean; requestSent: boolean; retry: boolean; clearKey: boolean }> {
111    const cash = cashDetails(input.proposal)
112    if (cash && !input.online) {
113      try {
114        await input.saveQueuedReceipt(
115          cashOutboxEntry({
116            actor: input.actor,
117            proposalId: input.proposal.id,
118            idempotencyKey: input.idempotencyKey,
119            summary: input.proposal.summary,
120            amountPaise: cash.amountPaise,
121            jobId: cash.jobId,
122            expiresAt: input.proposal.expires_at,
123            transmissionAttempted: false,
124          }),
125        )
126        if (!input.isCurrent()) return { stale: true, requestSent: false, retry: false, clearKey: false }
127        input.publish({
128          type: 'queued',
129          message: 'Receipt saved on this phone. It is not part of the balance until sync finishes.',
130        })
131        return { stale: false, requestSent: false, retry: false, clearKey: false }
132      } catch (error) {
133        if (!input.isCurrent()) return { stale: true, requestSent: false, retry: false, clearKey: false }
134        input.publish({ type: 'error', message: humanApiError(error) })
135        return { stale: false, requestSent: false, retry: false, clearKey: false }
136      }
137    }
138
139    try {
140      const response = await input.confirm(input.proposal.id, input.idempotencyKey, input.actor)
141      if (!input.isCurrent()) return { stale: true, requestSent: true, retry: false, clearKey: false }
142      input.publish({ type: 'confirmed', message: describeConfirm(response.kind, response.result) })
143      await input.onConfirmed()
144      if (!input.isCurrent()) return { stale: true, requestSent: true, retry: false, clearKey: false }
145      input.notify(response)
146      return { stale: false, requestSent: true, retry: false, clearKey: true }
147    } catch (error) {
148      if (input.isCurrent() && shouldRefreshAfterError(error)) input.onStaleBusinessState()
149      if (!input.isCurrent()) return { stale: true, requestSent: true, retry: false, clearKey: false }
150      if (cash && isRetryableError(error)) {
151        try {
152          await input.saveQueuedReceipt(
153            cashOutboxEntry({
154              actor: input.actor,
155              proposalId: input.proposal.id,
156              idempotencyKey: input.idempotencyKey,
157              summary: input.proposal.summary,
158              amountPaise: cash.amountPaise,
159              jobId: cash.jobId,
160              expiresAt: input.proposal.expires_at,
161              transmissionAttempted: true,
162            }),
163          )
164          if (!input.isCurrent()) return { stale: true, requestSent: true, retry: true, clearKey: false }
165          input.publish({
166            type: 'queued',
167            message:
168              'The connection dropped after the receipt was sent. It will retry with the same confirmation and is not in the balance yet.',
169          })
170          return { stale: false, requestSent: true, retry: false, clearKey: false }
171        } catch (saveError) {
172          if (!input.isCurrent()) return { stale: true, requestSent: true, retry: true, clearKey: false }
173          input.publish({ type: 'error', message: humanApiError(saveError) })
174          return { stale: false, requestSent: true, retry: true, clearKey: false }
175        }
176      }
177      input.publish({ type: 'error', message: humanApiError(error) })
```

