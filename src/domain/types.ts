import type { ISODate } from '../lib/dates'

export type Source = 'health_connect' | 'ios_shortcut' | 'garmin' | 'manual'

export interface Profile {
  id: string
  username: string
  avatar_color: string
  avatar_url: string | null
  /** Null = default hero color. */
  cover_color: string | null
  cover_url: string | null
  timezone: string
  bedtime_goal?: string
  sleep_goal_minutes?: number
  /** Special settings, changed only by an admin in the database. Steps for 4★; null = default goal. */
  step_goal?: number | null
  /** Ask twice a day about the Gurudwara visit. */
  gurudwara_prompts?: boolean
  created_at: string
}

export interface Group {
  id: string
  name: string
  invite_code: string
  created_by: string
  created_at: string
}

export interface Member {
  group_id: string
  user_id: string
  role: 'owner' | 'member'
  joined_at: string
  profile: Profile
}

/** One row per user per day. The sleep night belongs to the wake-up date. */
export interface DailyStat {
  user_id: string
  date: ISODate
  steps: number | null
  steps_source: Source | null
  flights: number | null
  flights_source: Source | null
  /** Raw values behind `steps`/`flights` (the higher one counts). Absent in older records. */
  steps_manual?: number | null
  steps_synced?: number | null
  flights_manual?: number | null
  flights_synced?: number | null
  /** Which automatic source (Apple Health, Health Connect, Garmin) wrote the synced values. */
  synced_source?: Source | null
  sleep_start: string | null
  sleep_end: string | null
  sleep_minutes: number | null
  sleep_source: Source | null
  /** Total manual nap duration for this date. Absent in older local records. */
  nap_minutes?: number
  updated_at: string
}

/** Partial write: only the provided fields change (idempotent upsert on user + date). */
export interface StatsInput {
  date: ISODate
  steps?: number | null
  flights?: number | null
  sleep_start?: string | null
  sleep_end?: string | null
  sleep_minutes?: number | null
  nap_minutes?: number
  source: Source
}

export interface Workout {
  id: string
  user_id: string
  date: ISODate
  type: string
  duration_min: number
  note: string | null
  created_at: string
}

export interface ApiToken {
  id: string
  label: string
  created_at: string
  last_used_at: string | null
}

/** Private optional measurements. Never exposed in friends' rankings. */
export interface HealthDaily {
  date: ISODate
  distance_km: number | null
  active_energy_kcal: number | null
  exercise_minutes: number | null
  resting_heart_rate_bpm: number | null
  weight_kg: number | null
  updated_at: string
}

/** Garmin Connect link status. The API key itself stays encrypted on the server. */
export interface GarminLink {
  key_hint: string
  connected_at: string
  last_sync_at: string | null
  last_error: string | null
}

export interface ChatMessage {
  id: string
  conversation_id: string
  /** Null once the author's account is deleted. */
  author_id: string | null
  /** Mentions are tagged in the text as @[name](u:<uuid>) (see domain/chat.ts). */
  body: string
  mentions: string[]
  reply_to: string | null
  /** Emoji → ids of the people who reacted. */
  reactions: Record<string, string[]>
  edited_at: string | null
  created_at: string
  /** Deleted messages stay, emptied. */
  deleted_at: string | null
  /** Optimistic copy, not yet confirmed. */
  sending?: boolean
}

/** One row of the chat list: a group chat (everyone in the group) or a direct chat. */
export interface ChatSummary {
  id: string
  kind: 'group' | 'direct'
  group_id: string | null
  /** My read mark. */
  read_until: string
  last_message_at: string
  members: { user_id: string; read_until: string }[]
  last: { id: string; author_id: string | null; body: string; deleted: boolean; created_at: string } | null
  unread: number
  unread_mentions: number
}

/** A new or changed message, or "something else changed, reload". */
export type ChatEvent = { type: 'message'; message: ChatMessage; inserted: boolean } | { type: 'refresh' }
