/** Enter submits only when an IME is not composing the current text. */
export function shouldSubmitTranscriptKey(event: {
  key: string
  shiftKey: boolean
  isComposing: boolean
  keyCode?: number
}): boolean {
  if (event.isComposing || event.keyCode === 229) return false
  return event.key === 'Enter' && !event.shiftKey
}
