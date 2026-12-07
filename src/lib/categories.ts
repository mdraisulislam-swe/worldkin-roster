import type { Enums } from './database.types'
import type { IconName } from './iconPaths'

/**
 * The one place that decides a category's icon and colour. Screens ask by the stored cause, never by looks.
 * The colours are few on purpose: green, clay, rose, blue and neutral, all soft backgrounds with a dark line.
 */
const TONE = {
  green: { bg: '#e5f1ea', ink: '#0f5e57' },
  clay: { bg: '#fbeee4', ink: '#a9531c' },
  rose: { bg: '#faeeec', ink: '#8f3330' },
  blue: { bg: '#e8eff4', ink: '#2c5a78' },
  neutral: { bg: '#eceeea', ink: '#333b47' },
} as const

export type CategoryKey = 'food' | 'education' | 'health' | 'blood' | 'environment' | 'shelter' | 'community' | 'disaster' | 'animals' | 'skills' | 'volunteering' | 'events' | 'general'
export type Category = { icon: IconName; bg: string; ink: string }
export const CATEGORIES: Record<CategoryKey, Category> = {
  food: { icon: 'utensils', ...TONE.clay },
  education: { icon: 'graduation-cap', ...TONE.blue },
  health: { icon: 'heart-pulse', ...TONE.rose },
  blood: { icon: 'droplet', ...TONE.rose },
  environment: { icon: 'leaf', ...TONE.green },
  shelter: { icon: 'house', ...TONE.blue },
  community: { icon: 'heart-handshake', ...TONE.green },
  disaster: { icon: 'shield-check', ...TONE.clay },
  animals: { icon: 'paw-print', ...TONE.green },
  skills: { icon: 'briefcase-business', ...TONE.blue },
  volunteering: { icon: 'users', ...TONE.green },
  events: { icon: 'calendar-heart', ...TONE.clay },
  /** No reliable match, or not known: says nothing about the subject. */
  general: { icon: 'tag', ...TONE.neutral },
}

/** Stored cause to category. Humanitarian, conflict relief and other have no honest match among the twelve. */
const BY_CAUSE: Record<Enums<'cause_category'>, CategoryKey> = {
  food_security: 'food', education: 'education', health: 'health', environment: 'environment', climate: 'environment',
  refugee_support: 'shelter', community_development: 'community', social_welfare: 'community', disaster_response: 'disaster',
  humanitarian: 'general', conflict_relief: 'general', other: 'general',
}
export const categoryOf = (cause: string | null | undefined): Category => CATEGORIES[BY_CAUSE[cause as Enums<'cause_category'>] ?? 'general']
