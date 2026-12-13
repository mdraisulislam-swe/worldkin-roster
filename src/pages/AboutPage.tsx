import { Link } from 'react-router'
import { APPROVAL_NOTE } from '../lib/orgTrust'
import { buttonClass } from '../components/ui'

const POINTS: { title: string; body: string }[] = [
  { title: 'Discover', body: 'Browse published opportunities by cause, place, work arrangement and pay type. No account is needed to look.' },
  { title: 'Join or apply', body: 'Some roles have open shifts you can join directly; others ask you to apply so the organization can choose. Either way you sign in first.' },
  { title: 'Build your record', body: 'After a shift, the organization confirms your attendance and hours. Confirmed hours appear on your record and certificate.' },
]

/** About Worldkin Roster: what the platform is and what "approved" means. Plain facts only; no figures. */
export function AboutPage() {
  return (
    <div className="mx-auto max-w-3xl">
      <p className="text-xs font-semibold uppercase tracking-[0.1em] text-brand-700">About</p>
      <h1 className="mt-2 font-display text-4xl font-extrabold leading-tight tracking-tight text-forest-900 sm:text-5xl">Everyone is kin.</h1>
      <p className="mt-4 text-lg leading-relaxed text-ink-700">
        Worldkin Roster is a global volunteer coordination platform. It connects people who want to help with organizations
        that need them, and keeps one honest record of the work done.
      </p>

      <h2 className="mt-10 text-xl font-bold text-ink-900">How it works</h2>
      <ol className="mt-4 flex flex-col gap-4">
        {POINTS.map((p, i) => (
          <li key={p.title} className="flex gap-4 rounded-2xl border border-neutral-100 bg-white p-5">
            <span aria-hidden className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-brand-50 text-sm font-bold text-brand-800">{i + 1}</span>
            <div><h3 className="font-semibold text-ink-900">{p.title}</h3><p className="mt-1 text-[15px] leading-relaxed text-ink-700">{p.body}</p></div>
          </li>
        ))}
      </ol>

      <h2 className="mt-10 text-xl font-bold text-ink-900">Approved organizations</h2>
      <p className="mt-2 text-[15px] leading-relaxed text-ink-700">Only approved organizations can publish opportunities. {APPROVAL_NOTE}</p>

      <div className="mt-10 flex flex-col gap-3 sm:flex-row">
        <Link to="/explore" className={buttonClass({ size: 'lg' })}>Discover opportunities</Link>
        <Link to="/organizations" className={buttonClass({ variant: 'secondary', size: 'lg' })}>See organizations</Link>
      </div>
    </div>
  )
}
