import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { isRetryableError, humanApiError } from '../lib/api/errors'
import { cashOutboxEntry } from '../lib/offline/db'
import { describeConfirm } from '../lib/labels'
import { resolveIdempotencyKey } from '../lib/idempotency'
import { buildInterpretContext, planTranscriptSubmit, profileInputFromPartial, type ScreenContext } from '../lib/voice/context'
import { initialVoiceState, reduceVoice, type VoiceState } from '../lib/voice/machine'
import { recognitionAvailable, speak, startRecognition, stopSpeaking, type RecognitionSession } from '../lib/voice/speech'
import type { ActionRequest, ConfirmResponse, Locale, Proposal } from '../types/api'
import { useApp } from './AppProvider'

type VoiceContextValue = {
  state: VoiceState
  setTranscript: (transcript: string) => void
  setLocale: (locale: Locale) => void
  setScreen: (screen: ScreenContext) => void
  startListening: () => void
  stopListening: () => void
  stopSpeaking: () => void
  submitTranscript: () => Promise<void>
  confirmProposal: () => Promise<void>
  rejectProposal: () => void
  prepare: (body: ActionRequest) => Promise<void>
  onCommitted: (listener: (response: ConfirmResponse) => void) => () => void
}

const VoiceContext = createContext<VoiceContextValue | null>(null)

export function VoiceProvider({ children }: { children: ReactNode }) {
  const app = useApp()
  const [state, setState] = useState<VoiceState>(initialVoiceState)
  const stateRef = useRef(state)
  stateRef.current = state
  const recognitionRef = useRef<RecognitionSession | null>(null)
  const confirmKeyRef = useRef<{ proposalId: string; key: string } | null>(null)
  const confirmRetryRef = useRef(false)
  const prepareRef = useRef<{ fingerprint: string; key: string; retry: boolean } | null>(null)
  const listenersRef = useRef(new Set<(response: ConfirmResponse) => void>())
  const actorKey = app.actor ? `${app.actor.role}:${app.actor.id}` : null
  const seenActor = useRef<string | null>(null)

  const dispatch = useCallback((event: Parameters<typeof reduceVoice>[1]) => {
    setState((current) => reduceVoice(current, event))
  }, [])

  const haltSpeech = useCallback(() => {
    recognitionRef.current?.stop()
    recognitionRef.current = null
    stopSpeaking()
  }, [])

  useEffect(() => {
    if (seenActor.current === null) {
      seenActor.current = actorKey
      return
    }
    if (seenActor.current !== actorKey) {
      seenActor.current = actorKey
      haltSpeech()
      confirmKeyRef.current = null
      confirmRetryRef.current = false
      prepareRef.current = null
      dispatch({ type: 'clear' })
    }
  }, [actorKey, dispatch, haltSpeech])

  useEffect(() => {
    dispatch({ type: 'offline', offline: !app.online })
  }, [app.online, dispatch])

  const announce = useCallback(
    (text: string) => {
      if (!text.trim()) return
      speak(text, stateRef.current.locale, {
        onstart: () => dispatch({ type: 'speaking' }),
        onend: () => dispatch({ type: 'speak-stop' }),
      })
    },
    [dispatch],
  )

  const applyProposal = useCallback(
    (proposal: Proposal) => {
      dispatch({ type: 'proposal', proposal })
      announce(proposal.summary)
    },
    [announce, dispatch],
  )

  const setScreen = useCallback((screen: ScreenContext) => dispatch({ type: 'screen', screen }), [dispatch])

  const onCommitted = useCallback((listener: (response: ConfirmResponse) => void) => {
    listenersRef.current.add(listener)
    return () => listenersRef.current.delete(listener)
  }, [])

  const submitTranscript = useCallback(async () => {
    const current = stateRef.current
    const plan = planTranscriptSubmit(current.transcript)
    if (plan.action === 'ignore') return
    if (!app.online || app.readiness !== 'ready') {
      dispatch({
        type: 'error',
        message: 'Interpretation needs a connection to KaamSetu. Typing is saved in the box, and nothing was changed.',
      })
      return
    }
    haltSpeech()
    dispatch({ type: 'processing' })
    const context = buildInterpretContext({
      screen: current.screen,
      followUp: current.followUp,
      profileInput: current.profileInput,
      proposalId: current.proposal?.id ?? null,
    })
    const fingerprint = JSON.stringify({ text: plan.text, context, locale: current.locale })
    const same = prepareRef.current?.fingerprint === fingerprint
    const key = resolveIdempotencyKey(same ? (prepareRef.current?.key ?? null) : null, Boolean(same && prepareRef.current?.retry))
    prepareRef.current = { fingerprint, key, retry: false }
    try {
      const response = await app.client.interpret(
        { text: plan.text, locale: current.locale, context },
        key,
      )
      if (response.type === 'clarification') {
        dispatch({
          type: 'clarification',
          field: response.field,
          prompt: response.prompt,
          profileInput: profileInputFromPartial(current.screen.intent, response.partial_payload),
        })
        announce(response.prompt)
        return
      }
      if (response.type === 'read_result') {
        dispatch({
          type: 'read',
          speechText: response.speech_text,
          outstandingPaise: response.data.outstanding_paise,
        })
        announce(response.speech_text)
        return
      }
      applyProposal(response.proposal)
    } catch (error) {
      if (prepareRef.current?.fingerprint === fingerprint) {
        prepareRef.current = { ...prepareRef.current, retry: isRetryableError(error) }
      }
      dispatch({ type: 'error', message: humanApiError(error) })
    }
  }, [announce, app.client, app.online, app.readiness, applyProposal, dispatch, haltSpeech])

  const confirmProposal = useCallback(async () => {
    const current = stateRef.current
    const proposal = current.proposal
    const actor = app.actor
    if (!proposal || !actor) return
    haltSpeech()
    const same = confirmKeyRef.current?.proposalId === proposal.id
    const key = resolveIdempotencyKey(same ? (confirmKeyRef.current?.key ?? null) : null, same && confirmRetryRef.current)
    confirmKeyRef.current = { proposalId: proposal.id, key }
    confirmRetryRef.current = false
    const cash = cashDetails(proposal)
    if (cash && !navigator.onLine) {
      try {
        await app.saveQueuedReceipt(
          cashOutboxEntry({
            actor,
            proposalId: proposal.id,
            idempotencyKey: key,
            summary: proposal.summary,
            amountPaise: cash.amountPaise,
            jobId: cash.jobId,
            expiresAt: proposal.expires_at,
            transmissionAttempted: false,
          }),
        )
        dispatch({
          type: 'queued',
          message: 'Receipt saved on this phone. It is not part of the balance until sync finishes.',
        })
      } catch (error) {
        dispatch({ type: 'error', message: humanApiError(error) })
      }
      return
    }
    try {
      const response = await app.client.confirm(proposal.id, key)
      dispatch({ type: 'confirmed', message: describeConfirm(response.kind, response.result) })
      confirmKeyRef.current = null
      app.bumpData()
      await app.refreshClock()
      listenersRef.current.forEach((listener) => listener(response))
    } catch (error) {
      if (cash && isRetryableError(error)) {
        try {
          await app.saveQueuedReceipt(
            cashOutboxEntry({
              actor,
              proposalId: proposal.id,
              idempotencyKey: key,
              summary: proposal.summary,
              amountPaise: cash.amountPaise,
              jobId: cash.jobId,
              expiresAt: proposal.expires_at,
              transmissionAttempted: true,
            }),
          )
          dispatch({
            type: 'queued',
            message: 'The connection dropped after the receipt was sent. It will retry with the same confirmation and is not in the balance yet.',
          })
          return
        } catch (saveError) {
          confirmRetryRef.current = true
          dispatch({ type: 'error', message: humanApiError(saveError) })
          return
        }
      }
      confirmRetryRef.current = isRetryableError(error)
      dispatch({ type: 'error', message: humanApiError(error) })
    }
  }, [app, dispatch, haltSpeech])

  const prepare = useCallback(
    async (body: ActionRequest) => {
      if (!app.online || app.readiness !== 'ready') {
        const message = 'Connect to KaamSetu before preparing this. Nothing was changed.'
        dispatch({ type: 'error', message })
        throw new Error(message)
      }
      haltSpeech()
      const fingerprint = JSON.stringify(body)
      const same = prepareRef.current?.fingerprint === fingerprint
      const key = resolveIdempotencyKey(same ? (prepareRef.current?.key ?? null) : null, Boolean(same && prepareRef.current?.retry))
      prepareRef.current = { fingerprint, key, retry: false }
      dispatch({ type: 'processing' })
      try {
        const envelope = await app.client.propose(body, key)
        applyProposal(envelope.proposal)
      } catch (error) {
        if (prepareRef.current?.fingerprint === fingerprint) {
          prepareRef.current = { ...prepareRef.current, retry: isRetryableError(error) }
        }
        dispatch({ type: 'error', message: humanApiError(error) })
        throw error
      }
    },
    [app.client, app.online, app.readiness, applyProposal, dispatch, haltSpeech],
  )

  const value = useMemo<VoiceContextValue>(
    () => ({
      state,
      setTranscript: (transcript) => {
        haltSpeech()
        dispatch({ type: 'transcript', transcript })
      },
      setLocale: (locale) => dispatch({ type: 'locale', locale }),
      setScreen,
      startListening: () => {
        if (!app.online) {
          dispatch({
            type: 'error',
            message: 'Speech recognition needs a connection. Type or dictate into the box. Nothing was changed.',
          })
          return
        }
        if (!recognitionAvailable()) {
          dispatch({
            type: 'error',
            message: 'Speech recognition is not available in this browser. Type or dictate into the box.',
          })
          return
        }
        haltSpeech()
        dispatch({ type: 'listening' })
        const session = startRecognition(stateRef.current.locale, {
          onPartial: (transcript) => dispatch({ type: 'transcript', transcript }),
          onFinal: (transcript) => dispatch({ type: 'transcript', transcript }),
          onError: (message) => dispatch({ type: 'error', message }),
          onEnd: () => dispatch({ type: 'listen-stop' }),
        })
        recognitionRef.current = session
      },
      stopListening: () => {
        recognitionRef.current?.stop()
        recognitionRef.current = null
        dispatch({ type: 'listen-stop' })
      },
      stopSpeaking: () => {
        stopSpeaking()
        dispatch({ type: 'speak-stop' })
      },
      submitTranscript,
      confirmProposal,
      rejectProposal: () => {
        haltSpeech()
        confirmKeyRef.current = null
        confirmRetryRef.current = false
        dispatch({ type: 'reject' })
      },
      prepare,
      onCommitted,
    }),
    [app.online, confirmProposal, dispatch, haltSpeech, onCommitted, prepare, setScreen, state, submitTranscript],
  )

  return <VoiceContext.Provider value={value}>{children}</VoiceContext.Provider>
}

export function useVoice(): VoiceContextValue {
  const value = useContext(VoiceContext)
  if (!value) throw new Error('useVoice must be used inside VoiceProvider.')
  return value
}

export function useScreenVoice(screen: ScreenContext): void {
  const { setScreen } = useVoice()
  const intent = screen.intent
  const jobId = screen.jobId
  useEffect(() => {
    setScreen({
      ...(intent ? { intent } : {}),
      ...(jobId ? { jobId } : {}),
    })
    return () => setScreen({})
  }, [intent, jobId, setScreen])
}

function cashDetails(proposal: Proposal): { jobId: string; amountPaise: number } | null {
  if (proposal.kind !== 'record_cash') return null
  const payload = proposal.payload
  if (!('job_id' in payload) || !('amount_paise' in payload)) return null
  if (typeof payload.job_id !== 'string' || typeof payload.amount_paise !== 'number') return null
  return { jobId: payload.job_id, amountPaise: payload.amount_paise }
}
