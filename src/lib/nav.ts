import type { IconName } from '../components/Icon'
import { ATTENDANCE_V2_LIVE } from './attendance'
import { SAFETY_V2_LIVE } from './safety'
import { DONOR_V2_LIVE } from './donor'

/** Dashboard section links (data only; rendered by DashboardNav and WorkspaceLayout). */
export type NavItem = { to: string; label: string; end?: boolean; badge?: number; icon?: IconName }

export const VOLUNTEER_NAV: NavItem[] = [
  { to: '/me', label: 'Overview & shifts', end: true, icon: 'home' },
  { to: '/me/applications', label: 'Applications & offers', icon: 'briefcase' },
  { to: '/me/calendar', label: 'Calendar', icon: 'calendar' },
  { to: '/me/record', label: 'Hours & certificates', icon: 'award' },
  { to: '/me/notifications', label: 'Notifications', icon: 'bell' },
  ...(DONOR_V2_LIVE ? [{ to: '/me/donor', label: 'Blood donor requests', icon: 'heart' as const }] : []),
  { to: '/me/complaints', label: 'Complaints', icon: 'flag' },
  { to: '/me/profile', label: 'Profile & settings', icon: 'user' },
]

export function orgNav(orgId: string, isAdmin: boolean): NavItem[] {
  return [
    { to: `/org/${orgId}`, label: 'Overview', end: true, icon: 'home' },
    { to: `/org/${orgId}/applications`, label: 'Applicants & offers', icon: 'inbox' },
    ...(isAdmin ? [
      { to: `/org/${orgId}/settings`, label: 'Profile & verification', icon: 'shield-check' as const },
      { to: `/org/${orgId}/team`, label: 'Team', icon: 'users' as const },
      { to: `/org/${orgId}/audit`, label: 'Audit log', icon: 'list' as const },
    ] : []),
  ]
}

export const ADMIN_NAV: NavItem[] = [
  { to: '/admin', label: 'Overview', end: true, icon: 'home' },
  { to: '/admin/organizations', label: 'Organization verification', icon: 'shield-check' },
  { to: '/admin/users', label: 'User management', icon: 'users' },
  { to: '/admin/opportunities', label: 'Content moderation', icon: 'briefcase' },
  { to: '/admin/complaints', label: 'Complaints', icon: 'flag' },
  { to: '/admin/feedback', label: 'Feedback & reviews', icon: 'heart' },
  ...(ATTENDANCE_V2_LIVE ? [{ to: '/admin/attendance', label: 'Attendance review', icon: 'clock' as const }] : []),
  ...(SAFETY_V2_LIVE ? [{ to: '/admin/safety', label: 'Safety & appeals', icon: 'alert' as const }] : []),
  { to: '/admin/audit', label: 'Audit log', icon: 'list' },
  { to: '/admin/security', label: 'Security', icon: 'lock' },
]
