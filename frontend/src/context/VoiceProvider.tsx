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
import { snapshotActor } from '../lib/actor'
import { humanApiError } from '../lib/api/errors'
import { resolveIdempotencyKey } from '../lib/idempotency'
import { createSingleFlight } from '../lib/singleFlight'
import { buildInterpretContext, planTranscriptSubmit, type ScreenContext } from '../lib/voice/context'
import { executeConfirm, executeInterpret, executePrepare } from '../lib/voice/flows'
import { initialVoiceState, reduceVoice, type VoiceState } from '../lib/voice/machine'
import { recognitionAvailable, speak, startRecognition, stopSpeaking, type RecognitionSession } from '../lib/voice/speech'
import type { ActionRequest, ConfirmResponse, CreateJobPayload, Locale, ProfileInput } from '../types/api'
import { useApp } from './AppProvider'

type VoiceContextValue = {
  state: VoiceState
  setTranscript: (transcript: string) => void
  setLocale: (locale: Locale) => void
  setScreen: (screen: ScreenContext) => void
  startListening: () => void
  startOnboarding: () => void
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
  const speechGeneration = useRef(0)
  const recognitionRef = useRef<RecognitionSession | null>(null)
  const confirmKeyRef = useRef<{ proposalId: string; key: string } | null>(null)
  const confirmRetryRef = useRef(false)
  const prepareRef = useRef<{ fingerprint: string; key: string; retry: boolean } | null>(null)
  const listenersRef = useRef(new Set<(response: ConfirmResponse) => void>())
  const confirmFlight = useRef(createSingleFlight())
  const [seenEpoch, setSeenEpoch] = useState(app.actorEpoch)

  if (seenEpoch !== app.actorEpoch) {
    setSeenEpoch(app.actorEpoch)
    confirmKeyRef.current = null
    confirmRetryRef.current = false
    prepareRef.current = null
    confirmFlight.current = createSingleFlight()
    setState((current) => reduceVoice(current, { type: 'clear' }))
  }

  const dispatch = useCallback((event: Parameters<typeof reduceVoice>[1]) => {
    setState((current) => reduceVoice(current, event))
  }, [])

  const haltSpeech = useCallback(() => {
    speechGeneration.current += 1
    recognitionRef.current?.stop()
    recognitionRef.current = null
    stopSpeaking()
  }, [])

  useEffect(() => {
    haltSpeech()
  }, [app.actorEpoch, haltSpeech])

  useEffect(() => {
    dispatch({ type: 'offline', offline: !app.online })
  }, [app.online, dispatch])

  const announce = useCallback(
    (text: string) => {
      if (!text.trim()) return
      const token = ++speechGeneration.current
      speak(text, stateRef.current.locale, {
        onstart: () => { if (speechGeneration.current === token) dispatch({ type: 'speaking' }) },
        onend: () => { if (speechGeneration.current === token) dispatch({ type: 'speak-stop' }) },
      })
    },
    [dispatch],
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
    const actor = snapshotActor(app.actor)
    if (!actor) {
      dispatch({ type: 'error', message: 'Choose a demo identity first. Nothing was changed.' })
      return
    }
    haltSpeech()
    const epoch = app.getActorEpoch()
    const isCurrent = () => app.isActorCurrent(epoch, actor)
    setState((currentState) => (isCurrent() ? reduceVoice(currentState, { type: 'processing' }) : currentState))
    const editingProfile = current.screen.intent === 'publish_profile' && current.proposal?.kind === 'publish_profile'
    const editingRequest = current.screen.intent === 'create_job' && current.proposal?.kind === 'create_job'
    const context = buildInterpretContext({
      screen: current.screen,
      followUp: current.followUp || editingProfile || editingRequest,
      profileInput: editingProfile ? current.proposal?.payload as ProfileInput : current.profileInput,
      requestInput: editingRequest ? current.proposal?.payload as CreateJobPayload : current.requestInput,
      proposalId: current.proposal?.id ?? null,
    })
    const fingerprint = JSON.stringify({ text: plan.text, context, locale: current.locale })
    const same = prepareRef.current?.fingerprint === fingerprint
    let key: string
    try {
      key = resolveIdempotencyKey(same ? (prepareRef.current?.key ?? null) : null, Boolean(same && prepareRef.current?.retry))
    } catch (error) {
      dispatch({ type: 'error', message: humanApiError(error) })
      return
    }
    prepareRef.current = { fingerprint, key, retry: false }
    const outcome = await executeInterpret({
      body: { text: plan.text, locale: current.locale, context },
      idempotencyKey: key,
      actor,
      screenIntent: current.screen.intent,
      interpret: (body, idempotencyKey, origin) => app.client.interpret(body, idempotencyKey, origin),
      isCurrent,
      publish: (event) => {
        setState((currentState) => (isCurrent() ? reduceVoice(currentState, event) : currentState))
      },
      announce: (text) => {
        if (isCurrent()) announce(text)
      },
    })
    if (!isCurrent()) return
    if (outcome.retry && prepareRef.current?.fingerprint === fingerprint) {
      prepareRef.current = { ...prepareRef.current, retry: true }
    }
  }, [announce, app, dispatch, haltSpeech])

  const confirmProposal = useCallback(async () => {
    const current = stateRef.current
    const proposal = current.proposal
    const actor = snapshotActor(app.actor)
    if (!proposal || !actor) return
    return confirmFlight.current(proposal.id, async () => {
      const epoch = app.getActorEpoch()
      const isCurrent = () => app.isActorCurrent(epoch, actor)
      haltSpeech()
      setState((currentState) => (isCurrent() ? reduceVoice(currentState, { type: 'processing' }) : currentState))
      const same = confirmKeyRef.current?.proposalId === proposal.id
      let key: string
      try {
        key = resolveIdempotencyKey(same ? (confirmKeyRef.current?.key ?? null) : null, Boolean(same && confirmRetryRef.current))
      } catch (error) {
        if (isCurrent()) dispatch({ type: 'error', message: humanApiError(error) })
        return
      }
      confirmKeyRef.current = { proposalId: proposal.id, key }
      confirmRetryRef.current = false
      const outcome = await executeConfirm({
        proposal,
        actor,
        idempotencyKey: key,
        online: app.online && (typeof navigator === 'undefined' ? true : navigator.onLine),
        isCurrent,
        confirm: (proposalId, idempotencyKey, origin) => app.client.confirm(proposalId, idempotencyKey, origin),
        saveQueuedReceipt: (entry) => app.saveQueuedReceipt(entry),
        publish: (event) => {
          setState((currentState) => (isCurrent() ? reduceVoice(currentState, event) : currentState))
        },
        notify: (response) => {
          if (!isCurrent()) return
          listenersRef.current.forEach((listener) => listener(response))
        },
        onConfirmed: async () => {
          if (!isCurrent()) return
          confirmKeyRef.current = null
          confirmRetryRef.current = false
          app.bumpData()
          await app.refreshClock()
        },
        onStaleBusinessState: () => {
          if (!isCurrent()) return
          app.bumpData()
          void app.refreshClock()
        },
      })
      if (!isCurrent() || outcome.stale) return
      if (outcome.clearKey) confirmKeyRef.current = null
      else confirmRetryRef.current = outcome.retry
    })
  }, [app, dispatch, haltSpeech])

  const prepare = useCallback(
    async (body: ActionRequest) => {
      if (!app.online || app.readiness !== 'ready') {
        const message = 'Connect to KaamSetu before preparing this. Nothing was changed.'
        dispatch({ type: 'error', message })
        throw new Error(message)
      }
      const actor = snapshotActor(app.actor)
      if (!actor) {
        const message = 'Choose a demo identity first. Nothing was changed.'
        dispatch({ type: 'error', message })
        throw new Error(message)
      }
      haltSpeech()
      const fingerprint = JSON.stringify(body)
      const same = prepareRef.current?.fingerprint === fingerprint
      let key: string
      try {
        key = resolveIdempotencyKey(same ? (prepareRef.current?.key ?? null) : null, Boolean(same && prepareRef.current?.retry))
      } catch (error) {
        const message = humanApiError(error)
        dispatch({ type: 'error', message })
        throw error
      }
      prepareRef.current = { fingerprint, key, retry: false }
      const epoch = app.getActorEpoch()
      const isCurrent = () => app.isActorCurrent(epoch, actor)
      setState((currentState) => (isCurrent() ? reduceVoice(currentState, { type: 'processing' }) : currentState))
      const outcome = await executePrepare({
        body,
        idempotencyKey: key,
        actor,
        propose: (action, idempotencyKey, origin) => app.client.propose(action, idempotencyKey, origin),
        isCurrent,
        publish: (event) => {
          setState((currentState) => (isCurrent() ? reduceVoice(currentState, event) : currentState))
        },
        announce: (text) => {
          if (isCurrent()) announce(text)
        },
      })
      if (!isCurrent() || outcome.stale) return
      if (outcome.retry && prepareRef.current?.fingerprint === fingerprint) {
        prepareRef.current = { ...prepareRef.current, retry: true }
      }
      if (outcome.errorMessage) throw new Error(outcome.errorMessage)
    },
    [announce, app, dispatch, haltSpeech],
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
      startOnboarding: () => {
        haltSpeech()
        const locale = stateRef.current.locale
        const prompt = locale === 'hi-IN' ? 'आपका नाम क्या है?' :
          locale === 'hi-Latn' ? 'Aapka naam kya hai?' : 'What name should appear on your profile?'
        dispatch({ type: 'transcript', transcript: '' })
        dispatch({ type: 'clarification', field: 'display_name', prompt, profileInput: null })
        announce(prompt)
        document.querySelector<HTMLTextAreaElement>('[data-testid="voice-transcript"]')?.focus()
      },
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
        const token = speechGeneration.current
        const epoch = app.getActorEpoch()
        const actor = snapshotActor(app.actor)
        const current = () => actor && app.isActorCurrent(epoch, actor) && speechGeneration.current === token
        const session = startRecognition(stateRef.current.locale, {
          onPartial: (transcript) => { if (current()) dispatch({ type: 'transcript', transcript }) },
          onFinal: (transcript) => { if (current()) dispatch({ type: 'transcript', transcript }) },
          onError: (message) => { if (current()) dispatch({ type: 'error', message }) },
          onEnd: () => {
            if (current()) {
              recognitionRef.current = null
              dispatch({ type: 'listen-stop' })
            }
          },
        })
        recognitionRef.current = session
      },
      stopListening: () => {
        speechGeneration.current += 1
        recognitionRef.current?.stop()
        recognitionRef.current = null
        dispatch({ type: 'listen-stop' })
      },
      stopSpeaking: () => {
        speechGeneration.current += 1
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
    [announce, app, confirmProposal, dispatch, haltSpeech, onCommitted, prepare, setScreen, state, submitTranscript],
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

