/**
 * What an organization's status may be presented as. `status = 'verified'` in the database is the permission to
 * publish; it does not record a check of registration, authorization or safeguarding, so it is shown as "Approved".
 */
export const APPROVAL_NOTE = 'Approved to publish by a Worldkin administrator. Worldkin has not confirmed registration or safeguarding.'
/** Visible next to lists that use the short "Approved" label (a title attribute is not available on touch screens). */
export const APPROVED_SHORT = '“Approved” means allowed to publish. Registration and safeguarding are not confirmed.'
export const DEMO_NOTE = 'Demo organization with sample content. It is not a real organization.'

/**
 * TEMPORARY until a database flag exists: demo organizations are recognized by a name ending in "(Demo)".
 * A name is editable by the organization's admin, so renaming removes this label (and can imitate it).
 */
export const isDemoOrg = (name: string | null | undefined) => /\(demo\)\s*$/i.test(name ?? '')

export type OrgTrust = 'demo' | 'approved' | null
export function orgTrust(name: string | null | undefined, status: string | null | undefined): OrgTrust {
  if (isDemoOrg(name)) return 'demo'
  return status === 'verified' ? 'approved' : null
}
