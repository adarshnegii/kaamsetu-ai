import type { CreateJobPayload, Locale, ProfileInput, Proposal } from '../../types/api'
import type { ScreenContext } from './context'

export type VoicePhase = 'idle' | 'listening' | 'processing' | 'speaking' | 'confirmation' | 'offline'

export type VoiceState = {
  phase: VoicePhase
  transcript: string
  locale: Locale
  screen: ScreenContext
  followUp: boolean
  profileInput: ProfileInput | null
  requestInput: Partial<CreateJobPayload> | null
  clarification: { field: string; prompt: string } | null
  proposal: Proposal | null
  read: { speechText: string; outstandingPaise: number } | null
  announcement: string
  error: string | null
  offline: boolean
}

export const initialVoiceState: VoiceState = {
  phase: 'idle',
  transcript: '',
  locale: 'hi-Latn',
  screen: {},
  followUp: false,
  profileInput: null,
  requestInput: null,
  clarification: null,
  proposal: null,
  read: null,
  announcement: '',
  error: null,
  offline: false,
}

export type VoiceEvent =
  | { type: 'screen'; screen: ScreenContext }
  | { type: 'locale'; locale: Locale }
  | { type: 'transcript'; transcript: string }
  | { type: 'listening' }
  | { type: 'listen-stop' }
  | { type: 'processing' }
  | { type: 'clarification'; field: string; prompt: string; profileInput: ProfileInput | null; followUp?: boolean; requestInput?: Partial<CreateJobPayload> | null }
  | { type: 'proposal'; proposal: Proposal }
  | { type: 'read'; speechText: string; outstandingPaise: number }
  | { type: 'speaking' }
  | { type: 'speak-stop' }
  | { type: 'error'; message: string }
  | { type: 'reject' }
  | { type: 'queued'; message: string }
  | { type: 'confirmed'; message: string }
  | { type: 'offline'; offline: boolean }
  | { type: 'clear' }

function restingPhase(state: VoiceState): VoicePhase {
  if (state.proposal) return 'confirmation'
  if (state.offline) return 'offline'
  return 'idle'
}

export function reduceVoice(state: VoiceState, event: VoiceEvent): VoiceState {
  switch (event.type) {
    case 'clear':
      return { ...initialVoiceState, locale: state.locale, offline: state.offline, phase: state.offline ? 'offline' : 'idle' }
    case 'offline': {
      const offline = event.offline
      const phase: VoicePhase = offline
        ? state.phase === 'listening' || state.phase === 'processing'
          ? state.proposal
            ? 'confirmation'
            : 'offline'
          : state.proposal
            ? 'confirmation'
            : state.phase === 'speaking'
              ? 'speaking'
              : 'offline'
        : state.phase === 'offline'
          ? 'idle'
          : state.phase
      return { ...state, offline, phase }
    }
    case 'screen': {
      const same = state.screen.intent === event.screen.intent && state.screen.jobId === event.screen.jobId
      if (same) return { ...state, screen: event.screen }
      return { ...state, screen: event.screen, followUp: false, profileInput: null, requestInput: null, clarification: null }
    }
    case 'locale':
      return { ...state, locale: event.locale }
    case 'transcript':
      return { ...state, transcript: event.transcript }
    case 'listening':
      return { ...state, phase: 'listening', error: null, announcement: 'Listening' }
    case 'listen-stop':
      return { ...state, phase: restingPhase(state) }
    case 'processing':
      return { ...state, phase: 'processing', error: null, announcement: 'Preparing' }
    case 'clarification': {
      const keepProposal = event.field === 'intent' && state.proposal !== null
      return {
        ...state,
        clarification: { field: event.field, prompt: event.prompt },
        proposal: keepProposal ? state.proposal : null,
        followUp: keepProposal ? false : (event.followUp ?? true),
        requestInput: keepProposal ? state.requestInput : (event.requestInput ?? null),
        profileInput: keepProposal ? state.profileInput : event.profileInput,
        read: null,
        error: null,
        announcement: event.prompt,
        phase: keepProposal ? 'confirmation' : state.offline ? 'offline' : 'idle',
      }
    }
    case 'proposal':
      return {
        ...state,
        proposal: event.proposal,
        clarification: null,
        followUp: false,
        read: null,
        error: null,
        announcement: event.proposal.summary,
        phase: 'confirmation',
      }
    case 'read':
      return {
        ...state,
        read: { speechText: event.speechText, outstandingPaise: event.outstandingPaise },
        proposal: null,
        clarification: null,
        followUp: false,
        error: null,
        announcement: event.speechText,
        phase: state.offline ? 'offline' : 'idle',
      }
    case 'speaking':
      return { ...state, phase: 'speaking' }
    case 'speak-stop':
      return { ...state, phase: restingPhase(state) }
    case 'error':
      return { ...state, error: event.message, announcement: event.message, phase: restingPhase(state) }
    case 'reject':
      return {
        ...state,
        proposal: null,
        clarification: null,
        followUp: false,
        error: null,
        announcement: 'Proposal dismissed. Nothing was saved.',
        phase: state.offline ? 'offline' : 'idle',
      }
    case 'queued':
      return {
        ...state,
        proposal: null,
        error: null,
        announcement: event.message,
        phase: 'offline',
      }
    case 'confirmed':
      return {
        ...state,
        proposal: null,
        clarification: null,
        followUp: false,
        error: null,
        announcement: event.message,
        phase: state.offline ? 'offline' : 'idle',
      }
    default:
      return state
  }
}
