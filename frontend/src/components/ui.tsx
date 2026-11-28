import { forwardRef, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from 'react'
import { cn } from '../lib/cn'

export function Mark({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 48 48" aria-hidden="true">
      <rect width="48" height="48" rx="12" fill="#102848" />
      <path d="M8 34V18h6v16H8zm26 0V18h6v16h-6z" fill="#F0B429" />
      <path d="M14 20c0-6 4.5-10 10-10s10 4 10 10" fill="none" stroke="#F3EEE6" strokeWidth="4" />
    </svg>
  )
}

type ButtonVariant = 'primary' | 'accent' | 'quiet' | 'danger'

const buttonStyles: Record<ButtonVariant, string> = {
  primary: 'bg-navy text-white hover:bg-indigo',
  accent: 'bg-saffron text-ink hover:bg-saffron/90',
  quiet: 'border border-line bg-white text-ink hover:bg-paper2',
  danger: 'border border-clay bg-white text-clay hover:bg-red-50',
}

export const Button = forwardRef<
  HTMLButtonElement,
  ButtonHTMLAttributes<HTMLButtonElement> & { variant?: ButtonVariant }
>(function Button({ variant = 'primary', className, type = 'button', ...props }, ref) {
  return (
    <button
      ref={ref}
      type={type}
      className={cn(
        'inline-flex min-h-12 items-center justify-center gap-2 rounded-xl px-4 py-2 text-base font-semibold transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-saffron disabled:cursor-not-allowed disabled:opacity-50',
        buttonStyles[variant],
        className,
      )}
      {...props}
    />
  )
})

export function Card({
  children,
  className,
  emphasis = false,
}: {
  children: ReactNode
  className?: string
  emphasis?: boolean
}) {
  return (
    <section
      className={cn(
        'rounded-2xl border bg-surface p-4 shadow-card',
        emphasis ? 'border-saffron' : 'border-line',
        className,
      )}
    >
      {children}
    </section>
  )
}

export function Field({
  label,
  hint,
  children,
}: {
  label: string
  hint?: string
  children: ReactNode
}) {
  return (
    <label className="block">
      <span className="mb-1 block font-semibold">{label}</span>
      {children}
      {hint ? <span className="mt-1 block text-base text-muted">{hint}</span> : null}
    </label>
  )
}

const controlClass =
  'min-h-12 w-full rounded-xl border border-line bg-white px-3 py-2 text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-saffron'

export function TextInput(props: InputHTMLAttributes<HTMLInputElement>) {
  return <input {...props} className={cn(controlClass, props.className)} />
}

export function TextArea(props: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea {...props} className={cn(controlClass, 'min-h-24 py-3', props.className)} />
}

export function SelectInput(props: SelectHTMLAttributes<HTMLSelectElement>) {
  return <select {...props} className={cn(controlClass, props.className)} />
}

export function StatusPill({
  children,
  tone = 'neutral',
}: {
  children: ReactNode
  tone?: 'neutral' | 'pending' | 'active' | 'good'
}) {
  const tones = {
    neutral: 'bg-paper2 text-ink',
    pending: 'bg-amber-50 text-amberInk',
    active: 'bg-indigo/10 text-navy',
    good: 'bg-emerald-50 text-grove',
  }
  return (
    <span className={cn('inline-flex min-h-8 items-center rounded-full px-3 py-1 text-base font-semibold', tones[tone])}>
      {children}
    </span>
  )
}

export function Notice({ tone = 'info', children }: { tone?: 'info' | 'warn' | 'good'; children: ReactNode }) {
  const toneClass =
    tone === 'warn' ? 'border-saffron bg-amber-50 text-ink' : tone === 'good' ? 'border-grove bg-emerald-50 text-ink' : 'border-line bg-paper text-ink'
  return <p className={cn('rounded-xl border px-3 py-3 text-base', toneClass)}>{children}</p>
}

export function ErrorBlock({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <Card className="border-clay">
      <h2 className="text-xl font-semibold text-clay">Something needs attention</h2>
      <p className="mt-2 text-lg">{message}</p>
      {onRetry ? (
        <Button className="mt-4" onClick={onRetry}>
          Try again
        </Button>
      ) : null}
    </Card>
  )
}

export function LoadingBlock({ label }: { label: string }) {
  return (
    <p className="rounded-xl border border-line bg-white px-3 py-3 text-lg" role="status">
      {label}
    </p>
  )
}

export function Metric({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <section className="rounded-2xl border border-line bg-surface p-4 shadow-card">
      <h2 className="text-base font-semibold text-muted">{label}</h2>
      <p className="mt-1 text-3xl font-semibold tracking-tight text-navy">{value}</p>
      {hint ? <p className="mt-1 text-base text-muted">{hint}</p> : null}
    </section>
  )
}

export function EmptyState({ title, suggestion }: { title: string; suggestion?: string }) {
  return (
    <div className="rounded-2xl border border-dashed border-line bg-white px-4 py-4">
      <p className="font-semibold">{title}</p>
      {suggestion ? <p className="mt-1 text-muted">You can say: {suggestion}</p> : null}
    </div>
  )
}
