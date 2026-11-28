import { Mic, Send, Square, VolumeX } from 'lucide-react'
import { useEffect, useId, useRef } from 'react'
import { useApp } from '../context/AppProvider'
import { useVoice } from '../context/VoiceProvider'
import { formatInr } from '../lib/money'
import { recognitionAvailable } from '../lib/voice/speech'
import type { Locale } from '../types/api'
import { Button } from './ui'

const LOCALES: { value: Locale; label: string }[] = [
  { value: 'hi-Latn', label: 'Hinglish' },
  { value: 'hi-IN', label: 'हिंदी' },
  { value: 'en-IN', label: 'English' },
]

export function VoiceDock() {
  const { actor, online } = useApp()
  const voice = useVoice()
  const { state } = voice
  const confirmRef = useRef<HTMLButtonElement>(null)
  const fieldId = useId()
  const hintId = useId()

  const proposalId = state.proposal?.id
  useEffect(() => {
    if (proposalId) confirmRef.current?.focus()
  }, [proposalId])

  if (!actor) return null

  const phase = phaseLabel(state)
  const micDisabled = state.phase === 'processing'

  return (
    <section
      aria-label="Voice"
      className="fixed inset-x-0 bottom-0 z-30 max-h-80 overflow-y-auto border-t border-line bg-paper"
    >
      <div className="mx-auto flex max-w-3xl flex-col gap-3 px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
        <div className="sr-only" role="status" aria-live="polite" aria-atomic="true" data-testid="voice-live">
          {state.announcement}
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-base font-semibold" data-testid="voice-phase">
            {phase}
          </p>
          <fieldset className="flex gap-2">
            <legend className="sr-only">Speech language</legend>
            {LOCALES.map((locale) => (
              <label key={locale.value} className="inline-flex min-h-12 items-center gap-2 rounded-full border border-line bg-white px-3">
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
          </fieldset>
        </div>

        {state.proposal ? (
          <div className="rounded-3xl border border-navy bg-white p-4">
            <p className="text-lg font-semibold">{state.proposal.summary}</p>
            <p className="mt-1 text-base text-muted">Speech cannot confirm this. Press the button.</p>
            <div className="mt-3 flex flex-wrap gap-2">
              <Button
                ref={confirmRef}
                variant="accent"
                aria-label={`Confirm: ${state.proposal.summary}`}
                onClick={() => void voice.confirmProposal()}
              >
                Confirm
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

        {state.read ? (
          <p className="rounded-2xl border border-grove bg-emerald-50 px-3 py-3 text-lg">
            {state.read.speechText}{' '}
            <span className="font-semibold">Confirmed outstanding {formatInr(state.read.outstandingPaise)}.</span>
          </p>
        ) : null}

        {state.error ? <p className="rounded-2xl border border-clay bg-white px-3 py-3 text-clay">{state.error}</p> : null}
        {!state.error && !state.proposal && !state.clarification && state.announcement ? (
          <p className="text-base text-muted">{state.announcement}</p>
        ) : null}

        <label className="block" htmlFor={fieldId}>
          <span className="mb-1 block font-semibold">Type or dictate</span>
          <textarea
            id={fieldId}
            data-testid="voice-transcript"
            className="min-h-16 w-full rounded-2xl border border-line bg-white px-3 py-2 text-lg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-navy"
            value={state.transcript}
            lang={state.locale === 'en-IN' ? 'en-IN' : 'hi'}
            spellCheck
            autoComplete="off"
            enterKeyHint="send"
            aria-describedby={hintId}
            onChange={(event) => voice.setTranscript(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && !event.shiftKey) {
                event.preventDefault()
                void voice.submitTranscript()
              }
            }}
          />
        </label>
        <p id={hintId} className="text-base text-muted">
          Enter prepares an action. It never confirms a booking or payment. Wispr Flow can type here; there is no
          official Wispr integration.
          {!recognitionAvailable() ? '' : !online ? ' Speech recognition needs a connection.' : ''}
        </p>
        <div className="flex items-center gap-3">
          {state.phase === 'listening' ? (
            <Button variant="danger" className="h-16 w-16 rounded-full p-0" aria-pressed="true" onClick={voice.stopListening}>
              <Square aria-hidden="true" />
              <span className="sr-only">Stop listening</span>
            </Button>
          ) : (
            <Button
              variant="accent"
              className="h-16 w-16 rounded-full p-0"
              aria-pressed="false"
              disabled={micDisabled}
              onClick={voice.startListening}
            >
              <Mic aria-hidden="true" size={28} />
              <span className="sr-only">Start listening</span>
            </Button>
          )}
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
      </div>
    </section>
  )
}

function phaseLabel(state: { phase: string; offline: boolean; proposal: unknown }): string {
  if (state.phase === 'listening') return 'Listening'
  if (state.phase === 'processing') return 'Preparing'
  if (state.phase === 'speaking') return 'Speaking'
  if (state.phase === 'confirmation') return state.offline ? 'Offline · needs confirmation' : 'Needs confirmation'
  if (state.offline || state.phase === 'offline') return 'Offline'
  return 'Ready'
}
