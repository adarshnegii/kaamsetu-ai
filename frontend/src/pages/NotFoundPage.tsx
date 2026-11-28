import { Link } from 'react-router-dom'

export function NotFoundPage() {
  return (
    <div className="mx-auto flex max-w-xl flex-col gap-3 rounded-2xl border border-line bg-surface p-5 shadow-card">
      <h1 className="text-3xl font-semibold">This page is not part of KaamSetu</h1>
      <p>The demo stays on the home, profile, request, job, and earnings screens.</p>
      <Link className="inline-flex min-h-12 items-center font-semibold text-navy underline" to="/">
        Back home
      </Link>
    </div>
  )
}
