import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv } from 'vite'

/** The isolated staging Supabase project (same value as WORLDKIN_STAGING_SUPABASE_URL in src/lib/env.ts). */
const STAGING_SUPABASE_URL = 'https://grwjytlgqgvulwhhmenp.supabase.co'

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), 'VITE_')
  return {
    plugins: [react(), tailwindcss()],
    define: {
      // Build-time constant: true only for builds connected to the staging project (Vercel Preview). In every other
      // build it is the literal `false`, so preview-only demo content is removed from the bundle entirely.
      __WK_PREVIEW_DEMO__: JSON.stringify(env.VITE_SUPABASE_URL === STAGING_SUPABASE_URL),
    },
  }
})
