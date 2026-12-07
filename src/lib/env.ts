import { z } from 'zod'

/**
 * Worldkin isolation guard: the app may only ever talk to the Worldkin
 * Supabase projects: production, or the isolated staging copy used by
 * Preview builds. A wrong URL (e.g. another project's) is rejected at
 * startup instead of silently sending data elsewhere. Exact match only.
 */
export const WORLDKIN_SUPABASE_URL = 'https://ekkvwgohpzliwbmjnrth.supabase.co'
export const WORLDKIN_STAGING_SUPABASE_URL = 'https://grwjytlgqgvulwhhmenp.supabase.co'
export const ALLOWED_SUPABASE_URLS = [WORLDKIN_SUPABASE_URL, WORLDKIN_STAGING_SUPABASE_URL] as const

const EnvSchema = z.object({
  VITE_SUPABASE_URL: z.enum(ALLOWED_SUPABASE_URLS, {
    error: `VITE_SUPABASE_URL must be one of: ${ALLOWED_SUPABASE_URLS.join(', ')}`,
  }),
  VITE_SUPABASE_PUBLISHABLE_KEY: z
    .string({ error: 'VITE_SUPABASE_PUBLISHABLE_KEY is missing' })
    // One message for an empty line in .env.local; the format checks below would only confuse.
    .min(1, { error: 'VITE_SUPABASE_PUBLISHABLE_KEY is empty: paste the publishable key after the = sign and save the file', abort: true })
    .min(20, 'VITE_SUPABASE_PUBLISHABLE_KEY looks invalid')
    .refine((k) => !k.startsWith('sb_secret_'), 'A SECRET key must never be used in the browser')
    // Catches placeholder text, quotes or stray whitespace pasted into the
    // hosting dashboard, which otherwise surface only as "Invalid API key".
    .refine(
      (k) => /^sb_publishable_[A-Za-z0-9_-]+$/.test(k) || /^eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(k),
      'VITE_SUPABASE_PUBLISHABLE_KEY must be the project publishable key (sb_publishable_…) with no spaces or quotes',
    ),
})

export type AppEnv = z.infer<typeof EnvSchema>

export function parseEnv(raw: Record<string, unknown>):
  | { ok: true; env: AppEnv }
  | { ok: false; problems: string[] } {
  const result = EnvSchema.safeParse(raw)
  if (result.success) return { ok: true, env: result.data }
  return { ok: false, problems: result.error.issues.map((i) => i.message) }
}

export const envResult = parseEnv(import.meta.env)
