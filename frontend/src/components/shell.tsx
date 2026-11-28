import { useCallback, useState, type ReactNode } from 'react'
import { NavLink, useNavigate } from 'react-router-dom'
import { Briefcase, Home, Plus, RefreshCw, UserRound, Wallet, Wifi, WifiOff } from 'lucide-react'
import { useApp } from '../context/AppProvider'
import { cn } from '../lib/cn'
import { formatBusinessTime } from '../lib/time'
import { roleLabel } from '../lib/labels'
import { formatInr } from '../lib/money'
import { isPendingReceipt, isSyncingReceipt, sumPaise } from '../lib/offline/policy'
import { VoiceDock } from './VoiceDock'
import { Button, Mark } from './ui'

export function AppShell({ children }: { children: ReactNode }) {
  const { actor } = useApp()
  const [voiceCollapsed, setVoiceCollapsed] = useState(false)
  const onCollapsedChange = useCallback((next: boolean) => setVoiceCollapsed(next), [])
  const voiceMode = !actor ? 'off' : voiceCollapsed ? 'collapsed' : 'open'

  return (
    <div className="min-h-dvh bg-paper font-sans text-base text-ink antialiased" data-voice={voiceMode}>
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-50 focus:rounded-xl focus:bg-white focus:px-3 focus:py-2"
      >
        Skip to content
      </a>
      <ClockBanner />
      <div
        className={cn(
          'mx-auto grid w-full max-w-[1720px] grid-cols-1',
          actor
            ? 'lg:grid-cols-[232px_minmax(0,1fr)] xl:grid-cols-[232px_minmax(0,1fr)_360px] min-[1440px]:grid-cols-[240px_minmax(0,1fr)_380px]'
            : 'lg:grid-cols-[280px_minmax(0,1fr)]',
        )}
      >
        <aside className="bg-navy text-white lg:sticky lg:top-16 lg:col-start-1 lg:row-start-1 lg:max-h-[calc(100dvh-4.5rem)] lg:self-start lg:overflow-y-auto lg:border-r lg:border-white/10">
          <div className="flex items-center gap-3 px-4 py-4">
            <span className="inline-flex shrink-0 rounded-xl bg-white p-1">
              <Mark className="h-10 w-10" />
            </span>
            <div className="min-w-0">
              <p className="text-xl font-semibold leading-tight">KaamSetu</p>
              <p className="font-devanagari text-base text-saffron">आवाज़ से रोज़गार</p>
            </div>
          </div>
          <div className="px-4 pb-4">
            <ConnectionStatus />
            <IdentitySwitcher />
            {actor ? <PrimaryNav /> : null}
          </div>
        </aside>
        <div className="min-w-0 lg:col-start-2 lg:row-start-1">
          <ReadyBanner />
          <main id="main" className="px-4 py-5 lg:px-6">
            {children}
          </main>
        </div>
        {actor ? (
          <VoiceDock collapsed={voiceCollapsed} onCollapsedChange={onCollapsedChange} />
        ) : null}
      </div>
    </div>
  )
}

function ClockBanner() {
  const { clock, clockSource } = useApp()
  const when = clock ? formatBusinessTime(clock.business_now) : 'Unavailable'
  const qualifier = clockSource === 'cached' ? 'Cached on this phone' : clockSource === 'unavailable' ? 'Unavailable' : 'Live demo clock'
  return (
    <div className="sticky top-0 z-40 border-b border-white/10 bg-navy text-paper" data-testid="clock-banner">
      <div className="mx-auto flex max-w-[1720px] flex-wrap items-center justify-between gap-x-4 gap-y-1 px-4 py-2.5">
        <p className="text-base font-semibold">Simulated business time</p>
        <p className="text-base font-semibold text-saffron">{when}</p>
        <p className="text-base text-paper/85">{qualifier}</p>
      </div>
    </div>
  )
}

function ConnectionStatus() {
  const { online, syncState, outbox, syncNow } = useApp()
  const pendingEntries = outbox.filter(isPendingReceipt)
  const syncingEntries = outbox.filter(isSyncingReceipt)
  const pending = sumPaise(pendingEntries)
  const syncing = sumPaise(syncingEntries)
  return (
    <div className="mb-4 rounded-xl bg-white/10 px-3 py-2 text-base">
      <p className="inline-flex items-center gap-2 font-semibold">
        {online ? <Wifi aria-hidden="true" size={18} /> : <WifiOff aria-hidden="true" size={18} />}
        <span>{online ? 'Online' : 'Offline'}</span>
      </p>
      {syncingEntries.length > 0 ? (
        <p className="mt-1 font-semibold text-amber-100">{formatInr(syncing)} syncing, not in the balance yet</p>
      ) : null}
      {pendingEntries.length > 0 ? (
        <button type="button" className="mt-1 block text-left font-semibold text-saffron underline" onClick={syncNow}>
          {formatInr(pending)} waiting to sync
        </button>
      ) : syncState === 'syncing' ? (
        <p className="mt-1 font-semibold text-amber-100">Updating the confirmed balance</p>
      ) : syncState === 'blocked' ? (
        <span className="mt-1 block font-semibold text-amber-100">Sync needs attention</span>
      ) : syncingEntries.length === 0 ? (
        <p className="mt-1 text-white/75">Synthetic demo · not a login</p>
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
        <p className="mb-2 text-base text-amber-100">
          {identitiesError}{' '}
          <button type="button" className="font-semibold underline" onClick={retryReady}>
            Retry
          </button>
        </p>
      ) : null}
      {readiness === 'checking' && identities.length === 0 ? <p className="text-base">Loading demo identities…</p> : null}
      <div className="grid grid-cols-2 gap-2 lg:grid-cols-1">
        {identities.map((identity) => {
          const checked = actor?.id === identity.id
          return (
            <label
              key={identity.id}
              className={cn(
                'flex min-h-12 cursor-pointer items-center gap-2 rounded-xl border px-3 py-2',
                checked ? 'border-saffron bg-white text-navy' : 'border-white/20 bg-white/10 text-white',
              )}
            >
              <input
                className="h-5 w-5 shrink-0 accent-saffron"
                type="radio"
                name="demo-identity"
                value={identity.id}
                checked={checked}
                onChange={() => {
                  chooseActor(identity)
                  navigate('/')
                }}
              />
              <span className="min-w-0">
                <span className="block font-semibold">{identity.display_name}</span>
                <span className={cn('block', checked ? 'text-indigo' : 'text-saffron')}>{roleLabel(identity.role)}</span>
              </span>
            </label>
          )
        })}
      </div>
      <p className="mt-2 text-base text-white/80">Demo only. These are synthetic people, not accounts. Switching is not a login.</p>
    </fieldset>
  )
}

function PrimaryNav() {
  const { actor } = useApp()
  if (!actor) return null
  const items =
    actor.role === 'worker'
      ? [
          { to: '/', label: 'Home', end: true, icon: Home },
          { to: '/onboarding', label: 'Profile', end: false, icon: UserRound },
          { to: '/earnings', label: 'Earnings', end: false, icon: Wallet },
        ]
      : [
          { to: '/', label: 'Home', end: true, icon: Home },
          { to: '/jobs/new', label: 'New request', end: false, icon: Plus },
        ]
  return (
    <nav aria-label="Primary" className="mt-4 flex gap-2 overflow-x-auto pb-1 lg:flex-col lg:overflow-visible">
      {items.map((item) => {
        const Icon = item.icon
        return (
          <NavLink
            key={item.to}
            to={item.to}
            end={item.end}
            className={({ isActive }) =>
              cn(
                'inline-flex min-h-11 shrink-0 items-center gap-2 rounded-xl px-3 font-semibold',
                isActive ? 'bg-saffron text-ink' : 'text-white hover:bg-white/10',
              )
            }
          >
            <Icon aria-hidden="true" size={18} />
            {item.label}
          </NavLink>
        )
      })}
      {actor.role === 'worker' ? (
        <p className="hidden items-start gap-2 px-1 pt-2 text-white/70 lg:flex">
          <Briefcase aria-hidden="true" size={16} className="mt-1 shrink-0" />
          <span>Jobs, cash, and your public profile stay on this side of the demo.</span>
        </p>
      ) : null}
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
  if (readiness !== 'unavailable' && !syncMessage && blocked.length === 0) return null
  return (
    <div className="flex flex-col gap-2 px-4 pt-4 lg:px-6">
      {readiness === 'unavailable' ? (
        <div className="flex flex-col gap-3 rounded-2xl border border-clay bg-white p-4 sm:flex-row sm:items-center sm:justify-between">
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
      {syncMessage ? <p className="rounded-xl border border-saffron bg-amber-50 px-3 py-3">{syncMessage}</p> : null}
      {blocked.map((entry) => (
        <div key={entry.key} className="rounded-xl border border-saffron bg-amber-50 px-3 py-3">
          <p>{entry.blockedReason}</p>
          <Button variant="quiet" className="mt-2" onClick={() => void dismissBlocked(entry.key)}>
            Dismiss notice
          </Button>
        </div>
      ))}
    </div>
  )
}
