import { Mic, Send, Square, VolumeX } from 'lucide-react'
import { useEffect, useId, useRef, useState } from 'react'
import { useApp } from '../context/AppProvider'
import { useVoice } from '../context/VoiceProvider'
import { cn } from '../lib/cn'
import { formatInr } from '../lib/money'
import { formatBusinessTime } from '../lib/time'
import { shouldSubmitTranscriptKey } from '../lib/voice/input'
import { recognitionAvailable } from '../lib/voice/speech'
import type { ScreenContext } from '../lib/voice/context'
import type { Locale, Role } from '../types/api'
import { Button } from './ui'

const LOCALES: { value: Locale; label: string }[] = [
  { value: 'hi-Latn', label: 'Hinglish' },
  { value: 'hi-IN', label: 'हिंदी' },
  { value: 'en-IN', label: 'English' },
]

export function VoiceDock({
  collapsed,
  onCollapsedChange,
}: {
  collapsed: boolean
  onCollapsedChange: (collapsed: boolean) => void
}) {
  const { actor, online } = useApp()
  const voice = useVoice()
  const { state } = voice
  const fieldRef = useRef<HTMLTextAreaElement>(null)
  const composingRef = useRef(false)
  const fieldId = useId()
  const hintId = useId()
  const [wisprArmed, setWisprArmed] = useState(false)

  const proposalId = state.proposal?.id
  const collapsedRef = useRef(collapsed)
  collapsedRef.current = collapsed
  useEffect(() => {
    if (!proposalId && !state.clarification) return
    if (collapsedRef.current) onCollapsedChange(false)
  }, [onCollapsedChange, proposalId, state.clarification])
  useEffect(() => {
    if (proposalId && !collapsed) fieldRef.current?.focus()
  }, [collapsed, proposalId])

  if (!actor) return null

  const phase = phaseLabel(state)
  const micDisabled = state.phase === 'processing'
  const examples = exampleCommands(actor.role, state.screen)
  const showAnnouncement = Boolean(
    state.announcement &&
      !state.error &&
      !state.proposal &&
      !state.clarification &&
      state.announcement !== state.read?.speechText,
  )

  return (
    <aside
      aria-label="Voice"
      className={cn(
        'z-30 border-line bg-surface',
        'max-xl:fixed max-xl:inset-x-0 max-xl:bottom-0 max-xl:border-t-4 max-xl:border-t-saffron max-xl:shadow-panel',
        !collapsed && 'max-xl:max-h-[min(24rem,56dvh)] max-xl:overflow-y-auto',
        'min-w-0 xl:sticky xl:top-0 xl:col-start-3 xl:row-start-1 xl:max-h-[calc(100dvh-4.5rem)] xl:self-start xl:overflow-y-auto xl:border-l-4 xl:border-l-saffron',
      )}
    >
      <div className="sr-only" role="status" aria-live="polite" aria-atomic="true" data-testid="voice-live">
        {phase}. {state.announcement}
      </div>

      {collapsed ? (
        <div className="flex items-center gap-3 px-4 py-3 xl:hidden">
          <MicButton disabled={micDisabled} phase={state.phase} onStart={voice.startListening} onStop={voice.stopListening} />
          <p className="min-w-0 flex-1 font-semibold">{phase}</p>
          <Button variant="quiet" aria-expanded={false} onClick={() => onCollapsedChange(false)}>
            Show voice assistant
          </Button>
        </div>
      ) : null}

      <div className={cn('flex flex-col gap-3 px-4 py-4', collapsed && 'max-xl:hidden')}>
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold text-navy">Voice assistant</h2>
            <p className="font-semibold" data-testid="voice-phase">
              {phase}
            </p>
          </div>
          <Button variant="quiet" className="xl:hidden" aria-expanded={true} onClick={() => onCollapsedChange(true)}>
            Hide voice assistant
          </Button>
        </div>

        {state.proposal ? (
          <div className="rounded-2xl border-2 border-navy bg-white p-4">
            <p className="text-base font-semibold text-indigo">Check this, then confirm</p>
            <p className="mt-1 text-lg font-semibold">{state.proposal.summary}</p>
            <p className="mt-1 text-base text-muted">Speech cannot confirm this. Press the button.</p>
            <p className="mt-1 text-base text-muted">Correct the transcript below if this is wrong, then send it again.</p>
            <p className="mt-1 text-base text-muted">Expires {formatBusinessTime(state.proposal.expires_at)}</p>
            <div className="mt-3 flex flex-wrap gap-2">
              <Button
                variant="accent"
                aria-label={`Confirm: ${state.proposal.summary}`}
                disabled={state.phase === 'processing'}
                onClick={() => void voice.confirmProposal()}
              >
                Confirm
              </Button>
              <Button variant="quiet" onClick={() => fieldRef.current?.focus()}>
                Edit transcript
              </Button>
              <Button variant="quiet" onClick={voice.rejectProposal}>
                Reject proposal
              </Button>
            </div>
          </div>
        ) : null}

        {state.clarification ? (
          <p className="rounded-2xl border border-saffron bg-amber-50 px-3 py-3 text-lg">{state.clarification.prompt}</p>
        ) : null}

        <div className="flex items-center gap-3">
          <MicButton disabled={micDisabled} phase={state.phase} onStart={voice.startListening} onStop={voice.stopListening} />
          <div className="min-w-0">
            <p className="font-semibold text-navy">Speak, or type below</p>
            <p className="text-muted">Listening prepares an action. A button confirms it.</p>
          </div>
        </div>

        <fieldset>
          <legend className="mb-2 font-semibold">Speech language</legend>
          <div className="flex flex-wrap gap-2">
            {LOCALES.map((locale) => (
              <label
                key={locale.value}
                className={cn(
                  'inline-flex min-h-11 items-center gap-2 rounded-full border px-3',
                  state.locale === locale.value ? 'border-navy bg-navy text-white' : 'border-line bg-white text-ink',
                )}
              >
                <input
                  type="radio"
                  name="speech-locale"
                  value={locale.value}
                  checked={state.locale === locale.value}
                  onChange={() => voice.setLocale(locale.value)}
                />
                {locale.label}
              </label>
            ))}
          </div>
        </fieldset>

        {state.read ? <p className="rounded-2xl border border-grove bg-emerald-50 px-3 py-3 text-lg">{state.read.speechText}</p> : null}
        {state.read ? (
          <p className="font-semibold text-grove">Confirmed outstanding {formatInr(state.read.outstandingPaise)}.</p>
        ) : null}
        {state.error ? <p className="rounded-2xl border border-clay bg-red-50 px-3 py-3 text-clay">{state.error}</p> : null}
        {showAnnouncement ? <p className="text-base">{state.announcement}</p> : null}

        <label className="block" htmlFor={fieldId}>
          <span className="mb-1 block font-semibold">Type or dictate</span>
          <textarea
            ref={fieldRef}
            id={fieldId}
            data-testid="voice-transcript"
            className="min-h-16 w-full rounded-xl border border-line bg-white px-3 py-2 text-lg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-saffron"
            value={state.transcript}
            lang={state.locale === 'en-IN' ? 'en-IN' : 'hi'}
            spellCheck
            autoComplete="off"
            enterKeyHint="send"
            aria-describedby={hintId}
            onCompositionStart={() => {
              composingRef.current = true
            }}
            onCompositionEnd={() => {
              composingRef.current = false
            }}
            onChange={(event) => {
              setWisprArmed(false)
              voice.setTranscript(event.target.value)
            }}
            onKeyDown={(event) => {
              if (
                shouldSubmitTranscriptKey({
                  key: event.key,
                  shiftKey: event.shiftKey,
                  isComposing: event.nativeEvent.isComposing || composingRef.current,
                  keyCode: event.keyCode,
                })
              ) {
                event.preventDefault()
                void voice.submitTranscript()
              }
            }}
          />
        </label>
        <div className="flex flex-wrap items-center gap-2">
          <Button className="flex-1" disabled={state.phase === 'processing'} onClick={() => void voice.submitTranscript()}>
            <Send aria-hidden="true" size={18} />
            Send transcript
          </Button>
          {state.phase === 'speaking' ? (
            <Button variant="quiet" onClick={voice.stopSpeaking}>
              <VolumeX aria-hidden="true" size={18} />
              Stop speaking
            </Button>
          ) : null}
        </div>
        <div className="rounded-xl border border-line bg-paper px-3 py-3">
          <Button
            variant="quiet"
            onClick={() => {
              fieldRef.current?.focus()
              setWisprArmed(true)
            }}
          >
            Dictate with Wispr Flow
          </Button>
          <p id={hintId} className="mt-2 text-base text-muted">
            Enter prepares an action. It never confirms a booking or payment. Wispr Flow can type here; there is no
            official Wispr integration.
            {wisprArmed
              ? ' The box is focused. If Wispr Flow is installed and supports this field, dictate with that app. KaamSetu does not detect whether the words came from Wispr Flow.'
              : ' Press “Dictate with Wispr Flow” to focus the box, then dictate with the Wispr Flow app if it is installed and supports this field.'}
            {!recognitionAvailable() ? '' : !online ? ' Speech recognition needs a connection.' : ''}
          </p>
        </div>
        <div>
          <h3 className="font-semibold">Examples you can edit</h3>
          <ul className="mt-2 flex flex-col gap-2">
            {examples.map((example) => (
              <li key={example}>
                <button
                  type="button"
                  className="w-full break-words rounded-xl border border-line bg-white px-3 py-2 text-left text-base hover:border-indigo"
                  onClick={() => voice.setTranscript(example)}
                >
                  {example}
                </button>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </aside>
  )
}

function MicButton({
  phase,
  disabled,
  onStart,
  onStop,
}: {
  phase: string
  disabled: boolean
  onStart: () => void
  onStop: () => void
}) {
  const listening = phase === 'listening'
  return (
    <div className={cn('rounded-full', listening && 'mic-live', phase === 'speaking' && 'mic-speak', phase === 'processing' && 'mic-busy')}>
      {listening ? (
        <Button variant="danger" className="h-16 w-16 rounded-full p-0" aria-pressed="true" onClick={onStop}>
          <Square aria-hidden="true" />
          <span className="sr-only">Stop listening</span>
        </Button>
      ) : (
        <Button
          variant="accent"
          className="h-16 w-16 rounded-full p-0 ring-2 ring-saffron/70"
          aria-pressed="false"
          disabled={disabled}
          onClick={onStart}
        >
          <Mic aria-hidden="true" size={28} />
          <span className="sr-only">Start listening</span>
        </Button>
      )}
    </div>
  )
}

function phaseLabel(state: { phase: string; offline: boolean; proposal: unknown; error: string | null; clarification: unknown }): string {
  if (state.phase === 'listening') return 'Listening'
  if (state.phase === 'processing') return 'Preparing'
  if (state.phase === 'speaking') return 'Speaking'
  if (state.phase === 'confirmation') return state.offline ? 'Offline · needs confirmation' : 'Needs confirmation'
  if (state.error) return 'Needs attention'
  if (state.clarification) return 'Needs a detail'
  if (state.offline || state.phase === 'offline') return 'Offline'
  return 'Ready'
}

function exampleCommands(role: Role, screen: ScreenContext): string[] {
  if (screen.intent === 'publish_profile') {
    return [
      'Main Suresh hoon, Koramangala mein plumber hoon, aath saal ka experience hai, visit charge teen sau rupaye.',
      'Koramangala aur Indiranagar',
      'Aaj shaam 5 se 8 baje.',
    ]
  }
  if (screen.intent === 'propose_slot') return ['Aaj 5 baje aa sakta hoon.']
  if (screen.intent === 'propose_quote') return ['700 rupaye']
  if (screen.intent === 'counter_quote') return ['600 rupaye offer karungi']
  if (role === 'customer' && !screen.jobId) {
    return ['Indiranagar mein aaj shaam kitchen pipe repair ke liye plumber chahiye.']
  }
  if (role === 'worker' && screen.jobId) {
    return ['Kaam ho gaya', '500 rupaye cash mile.', 'Payment reminder ka draft banao.']
  }
  if (role === 'customer' && screen.jobId) return ['600 rupaye offer karungi']
  if (role === 'worker') return ['Mera kitna paisa pending hai?']
  return ['Indiranagar mein aaj shaam kitchen pipe repair ke liye plumber chahiye.']
}
