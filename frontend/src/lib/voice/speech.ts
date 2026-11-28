import type { Locale } from '../../types/api'

export function recognitionAvailable(): boolean {
  return typeof window !== 'undefined' && Boolean(window.SpeechRecognition ?? window.webkitSpeechRecognition)
}

export function synthesisAvailable(): boolean {
  return typeof window !== 'undefined' && 'speechSynthesis' in window && typeof SpeechSynthesisUtterance !== 'undefined'
}

function recognitionLang(locale: Locale): string {
  return locale === 'en-IN' ? 'en-IN' : 'hi-IN'
}

export type RecognitionSession = { stop: () => void }

export function startRecognition(
  locale: Locale,
  handlers: {
    onPartial: (text: string) => void
    onFinal: (text: string) => void
    onError: (message: string) => void
    onEnd: () => void
  },
): RecognitionSession | null {
  const Ctor = window.SpeechRecognition ?? window.webkitSpeechRecognition
  if (!Ctor) return null
  const recognition = new Ctor()
  recognition.lang = recognitionLang(locale)
  recognition.interimResults = true
  recognition.continuous = false
  recognition.maxAlternatives = 1
  let finalText = ''
  recognition.onresult = (event) => {
    let interim = ''
    for (let index = event.resultIndex; index < event.results.length; index += 1) {
      const result = event.results[index]
      const alternative = result?.[0]
      if (!result || !alternative) continue
      if (result.isFinal) finalText += ` ${alternative.transcript}`
      else interim += ` ${alternative.transcript}`
    }
    if (interim) handlers.onPartial(`${finalText} ${interim}`.trim())
    if (finalText) handlers.onFinal(finalText.trim())
  }
  recognition.onerror = (event) => {
    if (event.error === 'aborted') return
    if (event.error === 'not-allowed' || event.error === 'service-not-allowed') {
      handlers.onError('Microphone permission is blocked. Type or dictate into the box instead.')
      return
    }
    if (event.error === 'network') {
      handlers.onError('Speech recognition needs a connection. Type or dictate into the box instead.')
      return
    }
    if (event.error === 'no-speech') {
      handlers.onError('No speech was heard. Try again or type.')
      return
    }
    handlers.onError('Speech recognition stopped. You can type instead.')
  }
  recognition.onend = () => handlers.onEnd()
  try {
    recognition.start()
  } catch {
    handlers.onError('Microphone could not start. Type or dictate into the box instead.')
    return null
  }
  return {
    stop: () => {
      try {
        recognition.stop()
      } catch {
        /* already stopped */
      }
    },
  }
}

export function stopSpeaking(): void {
  if (!synthesisAvailable()) return
  window.speechSynthesis.cancel()
}

export function speak(
  text: string,
  locale: Locale,
  hooks: { onstart: () => void; onend: () => void },
): void {
  if (!synthesisAvailable()) {
    hooks.onend()
    return
  }
  window.speechSynthesis.cancel()
  const utterance = new SpeechSynthesisUtterance(text)
  utterance.lang = recognitionLang(locale)
  const voices = window.speechSynthesis.getVoices()
  const preferred = voices.find((voice) => voice.lang.toLowerCase() === utterance.lang.toLowerCase())
  if (preferred) utterance.voice = preferred
  utterance.onstart = () => hooks.onstart()
  utterance.onend = () => hooks.onend()
  utterance.onerror = () => hooks.onend()
  try {
    window.speechSynthesis.speak(utterance)
  } catch {
    hooks.onend()
  }
}
