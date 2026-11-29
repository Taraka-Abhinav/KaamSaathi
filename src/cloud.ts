import type { SupabaseClient } from '@supabase/supabase-js'
import type { VoiceEdgeRequest } from './voice'

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined
export const cloudConfigured = Boolean(url && key)
let client: Promise<SupabaseClient> | undefined

export function cloud() {
  if (!url || !key) throw new Error('cloudUnavailable')
  client ??= import('@supabase/supabase-js').then(({ createClient }) => createClient(url, key))
  return client
}

export async function invokeVoice(userId: string, body: VoiceEdgeRequest) {
  const client = await cloud()
  const { data: { session }, error: sessionError } = await client.auth.getSession()
  if (sessionError || session?.user.id !== userId) throw new Error('cloudUnavailable')
  const { data, error } = await client.functions.invoke('voice', {
    body,
    headers: { Authorization: `Bearer ${session.access_token}` },
  })
  if (error) throw error
  return data as unknown
}
