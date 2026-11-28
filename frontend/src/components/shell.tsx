import type { ReactNode } from 'react'
import { NavLink, useNavigate } from 'react-router-dom'
import { RefreshCw, Wifi, WifiOff } from 'lucide-react'
import { useApp } from '../context/AppProvider'
import { cn } from '../lib/cn'
import { formatBusinessTime } from '../lib/time'
import { roleLabel } from '../lib/labels'
import { formatInr } from '../lib/money'
import { Button, Mark } from './ui'

export function AppShell({ children }: { children: ReactNode }) {
  const { actor } = useApp()
  return (
    <div className="min-h-dvh bg-paper text-ink">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-50 focus:rounded-xl focus:bg-white focus:px-3 focus:py-2"
      >
        Skip to content
      </a>
      <ClockBanner />
      <header className="border-b border-line bg-paper">
        <div className="mx-auto flex max-w-3xl flex-col gap-4 px-4 py-4">
          <div className="flex items-center gap-3">
            <Mark className="h-12 w-12 shrink-0" />
            <div className="min-w-0">
              <p className="text-xl font-semibold leading-tight">KaamSetu</p>
              <p className="font-devanagari text-base text-muted">आवाज़ से रोज़गार</p>
            </div>
            <ConnectionStatus />
          </div>
          <IdentitySwitcher />
          {actor ? <PrimaryNav /> : null}
        </div>
      </header>
      <ReadyBanner />
      <main id="main" className={cn('mx-auto w-full max-w-3xl px-4 py-5', actor ? 'pb-96' : 'pb-10')}>
        {children}
      </main>
    </div>
  )
}

function ClockBanner() {
  const { clock, clockSource } = useApp()
  const when = clock ? formatBusinessTime(clock.business_now) : 'Unavailable'
  const qualifier = clockSource === 'cached' ? 'Cached on this phone' : clockSource === 'unavailable' ? 'Unavailable' : 'Live demo clock'
  return (
    <div className="sticky top-0 z-40 bg-navy text-paper" data-testid="clock-banner">
      <div className="mx-auto flex max-w-3xl items-center justify-between gap-3 px-4 py-3">
        <p className="text-base font-semibold">Simulated business time</p>
        <p className="text-right text-base font-semibold text-saffron">{when}</p>
      </div>
      <p className="px-4 pb-2 text-center text-base text-paper/80">{qualifier}</p>
    </div>
  )
}

function ConnectionStatus() {
  const { online, syncState, outbox, syncNow } = useApp()
  const waiting = outbox.filter((entry) => entry.status === 'queued')
  const pending = waiting.reduce((sum, entry) => sum + entry.amountPaise, 0)
  return (
    <div className="ml-auto flex flex-col items-end gap-1 text-base">
      <p className="inline-flex items-center gap-1 font-semibold">
        {online ? <Wifi aria-hidden="true" size={18} /> : <WifiOff aria-hidden="true" size={18} />}
        <span>{online ? 'Online' : 'Offline'}</span>
      </p>
      {waiting.length > 0 ? (
        <button type="button" className="text-left font-semibold text-navy underline" onClick={syncNow}>
          {formatInr(pending)} waiting to sync
        </button>
      ) : syncState === 'blocked' ? (
        <span className="font-semibold text-clay">Sync needs attention</span>
      ) : null}
    </div>
  )
}

function IdentitySwitcher() {
  const { identities, identitiesError, actor, chooseActor, readiness, retryReady } = useApp()
  const navigate = useNavigate()
  return (
    <fieldset>
      <legend className="mb-2 text-base font-semibold">Who is using the demo?</legend>
      {identitiesError ? (
        <p className="mb-2 text-base text-clay">
          {identitiesError}{' '}
          <button type="button" className="font-semibold underline" onClick={retryReady}>
            Retry
          </button>
        </p>
      ) : null}
      {readiness === 'checking' && identities.length === 0 ? <p className="text-base">Loading demo identities…</p> : null}
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {identities.map((identity) => {
          const checked = actor?.id === identity.id
          return (
            <label
              key={identity.id}
              className={cn(
                'flex min-h-16 cursor-pointer items-center gap-2 rounded-2xl border px-3 py-2 focus-within:outline focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-navy',
                checked ? 'border-navy bg-navy text-white' : 'border-line bg-white text-ink',
              )}
            >
              <input
                className="h-5 w-5 shrink-0"
                type="radio"
                name="demo-identity"
                value={identity.id}
                checked={checked}
                onChange={() => {
                  chooseActor(identity)
                  navigate('/')
                }}
              />
              <span>
                <span className="block font-semibold">{identity.display_name}</span>
                <span className={cn('block', checked ? 'text-saffron' : 'text-muted')}>{roleLabel(identity.role)}</span>
              </span>
            </label>
          )
        })}
      </div>
      <p className="mt-2 text-base text-muted">Demo only. These are synthetic people, not accounts. Switching is not a login.</p>
    </fieldset>
  )
}

function PrimaryNav() {
  const { actor } = useApp()
  if (!actor) return null
  const items =
    actor.role === 'worker'
      ? [
          { to: '/', label: 'Home', end: true },
          { to: '/onboarding', label: 'Profile', end: false },
          { to: '/earnings', label: 'Earnings', end: false },
        ]
      : [
          { to: '/', label: 'Home', end: true },
          { to: '/jobs/new', label: 'New request', end: false },
        ]
  return (
    <nav aria-label="Primary" className="flex flex-wrap gap-2">
      {items.map((item) => (
        <NavLink
          key={item.to}
          to={item.to}
          end={item.end}
          className={({ isActive }) =>
            cn(
              'inline-flex min-h-12 items-center rounded-full px-4 font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-navy',
              isActive ? 'bg-navy text-white' : 'border border-line bg-white text-ink',
            )
          }
        >
          {item.label}
        </NavLink>
      ))}
    </nav>
  )
}

function ReadyBanner() {
  const { readiness, readinessError, retryReady, syncMessage, outbox, dismissBlocked } = useApp()
  const blocked = outbox.filter((entry) => entry.status === 'blocked')
  if (readiness === 'checking') {
    return (
      <p className="bg-paper2 px-4 py-3 text-center text-base" role="status">
        Connecting to KaamSetu…
      </p>
    )
  }
  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-2 px-4 pt-4">
      {readiness === 'unavailable' ? (
        <div className="flex flex-col gap-3 rounded-3xl border border-clay bg-white p-4 sm:flex-row sm:items-center sm:justify-between">
          <p>
            <span className="font-semibold">KaamSetu is not reachable.</span> {readinessError} The app stays open. Private
            actions wait until the server is ready. Nothing is being simulated.
          </p>
          <Button onClick={retryReady} className="shrink-0">
            <RefreshCw aria-hidden="true" size={18} />
            Retry
          </Button>
        </div>
      ) : null}
      {syncMessage ? <p className="rounded-2xl border border-saffron bg-amber-50 px-3 py-3">{syncMessage}</p> : null}
      {blocked.map((entry) => (
        <div key={entry.key} className="rounded-2xl border border-saffron bg-amber-50 px-3 py-3">
          <p>{entry.blockedReason}</p>
          <Button variant="quiet" className="mt-2" onClick={() => void dismissBlocked(entry.key)}>
            Dismiss notice
          </Button>
        </div>
      ))}
    </div>
  )
}
