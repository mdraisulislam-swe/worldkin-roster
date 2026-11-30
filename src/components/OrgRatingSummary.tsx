import { useQuery } from '@tanstack/react-query'
import { toAppError } from '../lib/errors'
import { MIN_REVIEWERS, getOrgRating } from '../lib/reviews'
import { ErrorState, LoadingState } from './ui'

/** The average only. Comments, names and single ratings are private (wk23). */
export function OrgRatingSummary({ orgId }: { orgId: string }) {
  const q = useQuery({ queryKey: ['org-rating', orgId], queryFn: () => getOrgRating(orgId) })
  if (q.isPending) return <LoadingState label="Loading feedback" />
  if (q.isError) return <ErrorState message={toAppError(q.error).message} onRetry={() => void q.refetch()} />
  return (
    <div className="text-sm text-ink-700">
      {q.data
        ? <p className="font-medium">Average {q.data.average} out of 5 from {q.data.reviewers} volunteers whose participation was verified.</p>
        : <p>An average appears when at least {MIN_REVIEWERS} volunteers with verified participation have given feedback.</p>}
      <p className="mt-1 text-xs text-ink-500">Comments and names are private. The average is updated after every {MIN_REVIEWERS} new reviewers.</p>
    </div>
  )
}
