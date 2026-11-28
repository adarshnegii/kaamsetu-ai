import { Link } from 'react-router-dom'

export function NotFoundPage() {
  return (
    <div className="flex flex-col gap-3">
      <h1 className="text-3xl font-semibold">This page is not part of KaamSetu</h1>
      <Link className="inline-flex min-h-12 items-center font-semibold text-navy underline" to="/">
        Back home
      </Link>
    </div>
  )
}
