import type { Role } from '../types/api'

/** Identity captured when a request starts. Later actor switches must not rewrite it. */
export type ActorSnapshot = {
  readonly role: Role
  readonly id: string
}

export function snapshotActor(actor: { role: Role; id: string } | null | undefined): ActorSnapshot | null {
  if (!actor) return null
  return { role: actor.role, id: actor.id }
}

export function sameActor(
  left: { role: Role; id: string } | null | undefined,
  right: { role: Role; id: string } | null | undefined,
): boolean {
  if (!left || !right) return false
  return left.role === right.role && left.id === right.id
}
