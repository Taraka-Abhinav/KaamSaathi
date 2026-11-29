import { useCallback, useEffect, useState } from 'react'
import { openDB } from 'idb'
import type { DBSchema } from 'idb'
import { cloud } from './cloud'
import { emptyLedger, id } from './ledger'
import type { Ledger } from './ledger'

export type SyncState = 'local' | 'syncing' | 'synced' | 'queued' | 'conflict' | 'failed'
type Snapshot = { version: number; data: Ledger | null }
type Workspace = { ledger: Ledger; version: number | null; queue: { operation: string; ledger: Ledger }[] }
interface Database extends DBSchema {
  workspaces: { key: string; value: Workspace }
}

const fresh = (): Workspace => ({ ledger: emptyLedger(), version: null, queue: [] })
let database: ReturnType<typeof openDB<Database>> | undefined
const db = () => database ??= openDB<Database>('kaamsaathi', 1, { upgrade: (connection) => connection.createObjectStore('workspaces') })
const isCloud = (scope: string) => scope.startsWith('account:')
const accountId = (scope: string) => scope.slice('account:'.length)
const listeners = new Set<(scope: string) => void>()
const clearGenerations = new Map<string, number>()
const clearGeneration = (scope: string) => clearGenerations.get(scope) ?? 0
const invalidateReads = (scope: string) => clearGenerations.set(scope, clearGeneration(scope) + 1)
const channel = typeof BroadcastChannel === 'undefined' ? undefined : new BroadcastChannel('kaamsaathi-store')
channel?.addEventListener('message', (event) => {
  if (typeof event.data === 'string') listeners.forEach((listener) => listener(event.data))
  else if (typeof event.data?.clearing === 'string') invalidateReads(event.data.clearing)
})
function changed(scope: string) {
  listeners.forEach((listener) => listener(scope))
  channel?.postMessage(scope)
}
const read = async (scope: string) => await (await db()).get('workspaces', scope) ?? fresh()

async function update(scope: string, updater: (current: Workspace) => Workspace) {
  const tx = (await db()).transaction('workspaces', 'readwrite')
  const current = await tx.store.get(scope) ?? fresh()
  let next: Workspace
  try { next = updater(current) } catch (error) { await tx.done; throw error }
  if (next !== current) await tx.store.put(next, scope)
  await tx.done
  if (next !== current) changed(scope)
  return next
}

export async function seedDemo(ledger: Ledger) {
  await update('demo', (current) => current.ledger.profile ? current : { ...current, ledger })
}

const activeSyncs = new Map<string, Promise<SyncState>>()
function sync(scope: string) {
  const task = activeSyncs.get(scope)
  if (task) return task
  const run = syncWorkspace(scope).finally(() => activeSyncs.delete(scope))
  activeSyncs.set(scope, run)
  return run
}

async function syncWorkspace(scope: string): Promise<SyncState> {
  const generation = clearGeneration(scope)
  const cleared = () => clearGeneration(scope) !== generation
  const client = await cloud()
  const userId = accountId(scope)
  const session = (await client.auth.getSession()).data.session
  if (session?.user.id !== userId || cleared()) return 'queued'
  let local = await read(scope)
  if (!local.queue.length || local.version === null) {
    const result = await client.rpc('kaamsaathi_get_snapshot', { p_user_id: userId })
    if (cleared()) return 'queued'
    if (result.error) throw result.error
    const remote = result.data as Snapshot
    local = await update(scope, (current) => {
      if (cleared()) return current
      if (current.version !== null && current.version >= remote.version) return current
      if (current.queue.length && (current.version !== null || remote.data)) return current
      return { ...current, ledger: current.queue.length ? current.ledger : remote.data ?? emptyLedger(), version: remote.version }
    })
    if (cleared()) return 'queued'
    if (local.version === null) return 'conflict'
  }
  while (local.queue.length) {
    if (cleared()) return 'queued'
    const operation = local.queue[0]
    const result = await client.rpc('kaamsaathi_put_snapshot', {
      p_user_id: userId, p_expected_version: local.version, p_operation_id: operation.operation, p_data: operation.ledger,
    })
    if (cleared()) return 'queued'
    if (result.error) throw result.error
    const remote = result.data as Snapshot & { status: 'ok' | 'conflict' }
    if (remote.status === 'conflict') {
      local = await read(scope)
      if (local.queue[0]?.operation === operation.operation) return 'conflict'
      if (local.version === null) return 'queued'
      continue
    }
    local = await update(scope, (current) => cleared() || current.queue[0]?.operation !== operation.operation ? current : {
      ...current, version: remote.version, queue: current.queue.slice(1),
    })
  }
  return cleared() ? 'queued' : 'synced'
}

export function useLedger(scope: string, online: boolean) {
  const [loaded, setLoaded] = useState<{ scope: string; value: Workspace }>()
  const [failedScope, setFailedScope] = useState('')
  const [syncStatus, setSyncStatus] = useState<{ scope: string; state: SyncState }>()
  const [revision, setRevision] = useState(0)
  const current = loaded?.scope === scope ? loaded.value : undefined
  const syncState = !isCloud(scope) ? 'local' : !online ? 'queued' : syncStatus?.scope === scope ? syncStatus.state : 'syncing'

  useEffect(() => {
    let cancelled = false
    const refresh = (changedScope: string) => {
      if (changedScope !== scope) return
      void read(scope).then((value) => {
        if (!cancelled) { setLoaded({ scope, value }); setFailedScope('') }
      }, () => { if (!cancelled) setFailedScope(scope) })
    }
    listeners.add(refresh)
    refresh(scope)
    return () => { cancelled = true; listeners.delete(refresh) }
  }, [scope])

  useEffect(() => {
    if (!isCloud(scope) || !online) return
    let cancelled = false
    const status = (state: SyncState) => { if (!cancelled) setSyncStatus({ scope, state }) }
    const run = () => {
      status('syncing')
      void sync(scope).then(status, () => status('failed'))
    }
    run()
    const interval = window.setInterval(run, 30_000)
    return () => { cancelled = true; window.clearInterval(interval) }
  }, [scope, online, revision])

  const mutate = useCallback(async (transform: (ledger: Ledger) => Ledger) => {
    const generation = clearGeneration(scope)
    let dirty = false
    await update(scope, (value) => {
      if (clearGeneration(scope) !== generation) throw new Error('cloudUnavailable')
      const ledger = transform(value.ledger)
      if (ledger === value.ledger) return value
      dirty = true
      return { ...value, ledger, queue: isCloud(scope) ? [...value.queue, { operation: id(), ledger }] : [] }
    })
    if (dirty) setRevision((value) => value + 1)
  }, [scope])

  const clear = useCallback(async () => {
    invalidateReads(scope)
    channel?.postMessage({ clearing: scope })
    await (await db()).delete('workspaces', scope)
    changed(scope)
  }, [scope])

  const acceptCloud = useCallback(async () => {
    if (!isCloud(scope)) throw new Error('cloudUnavailable')
    const generation = clearGeneration(scope)
    const pending = new Set((await read(scope)).queue.map((entry) => entry.operation))
    const result = await (await cloud()).rpc('kaamsaathi_get_snapshot', { p_user_id: accountId(scope) })
    if (result.error) throw result.error
    const remote = result.data as Snapshot
    await update(scope, (current) => {
      if (clearGeneration(scope) !== generation || (current.version ?? -1) > remote.version ||
        current.queue.some((entry) => !pending.has(entry.operation))) {
        throw new Error('cloudUnavailable')
      }
      return { ledger: remote.data ?? emptyLedger(), version: remote.version, queue: [] }
    })
    setSyncStatus({ scope, state: 'synced' })
  }, [scope])

  return { ledger: current?.ledger, queued: current?.queue.length ?? 0, syncState, failed: failedScope === scope,
    mutate, clear, acceptCloud, retry: () => setRevision((value) => value + 1) }
}

export type Store = ReturnType<typeof useLedger>
