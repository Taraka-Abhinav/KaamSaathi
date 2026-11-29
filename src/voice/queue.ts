import type { Locale } from '../i18n'

const databaseName = 'kaamsaathi-voice'
const storeName = 'recordings'
const expiryMs = 7 * 24 * 60 * 60 * 1000
const maximumRecordings = 5

export interface QueuedRecording {
  id: string
  scope: string
  locale: Locale
  audio: Blob
  createdAt: number
}

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(databaseName, 1)
    request.onupgradeneeded = () => {
      const store = request.result.createObjectStore(storeName, { keyPath: 'id' })
      store.createIndex('scope', 'scope')
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

export async function listRecordings(scope: string): Promise<QueuedRecording[]> {
  const database = await open()
  try {
    return await new Promise((resolve, reject) => {
      const store = database.transaction(storeName, 'readwrite').objectStore(storeName)
      const request = store.index('scope').getAll(scope)
      const now = Date.now()
      const active: QueuedRecording[] = []
      request.onsuccess = () => {
        for (const recording of request.result as QueuedRecording[]) {
          if (now - recording.createdAt >= expiryMs) store.delete(recording.id)
          else active.push(recording)
        }
      }
      store.transaction.oncomplete = () => resolve(active.sort((a, b) => a.createdAt - b.createdAt))
      store.transaction.onabort = () => reject(store.transaction.error)
    })
  } finally {
    database.close()
  }
}

export async function saveRecording(scope: string, locale: Locale, audio: Blob) {
  if (!audio.size || audio.size > 1_000_000) throw new Error('Invalid recording')
  const database = await open()
  try {
    await new Promise<void>((resolve, reject) => {
      const store = database.transaction(storeName, 'readwrite').objectStore(storeName)
      const request = store.index('scope').getAll(scope)
      request.onsuccess = () => {
        const now = Date.now()
        const recordings = request.result as QueuedRecording[]
        const recent = recordings.filter(recording => now - recording.createdAt < expiryMs)
        if (recent.length >= maximumRecordings) {
          store.transaction.abort()
          return
        }
        recordings.filter(recording => now - recording.createdAt >= expiryMs).forEach(recording => store.delete(recording.id))
        const recording = { id: crypto.randomUUID(), scope, locale, audio, createdAt: now }
        store.add(recording)
      }
      store.transaction.oncomplete = () => resolve()
      store.transaction.onabort = () => reject(store.transaction.error ?? new Error('Recording queue is full'))
    })
  } finally {
    database.close()
  }
}

async function removeRecordings(scope: string, id?: string) {
  const database = await open()
  try {
    await new Promise<void>((resolve, reject) => {
      const store = database.transaction(storeName, 'readwrite').objectStore(storeName)
      const request = store.index('scope').getAllKeys(scope)
      request.onsuccess = () => {
        for (const key of request.result) if (!id || key === id) store.delete(key)
      }
      store.transaction.oncomplete = () => resolve()
      store.transaction.onabort = () => reject(store.transaction.error)
    })
  } finally {
    database.close()
  }
}

export function deleteRecording(scope: string, id: string) {
  return removeRecordings(scope, id)
}

export function clearVoiceQueue(scope: string) {
  return removeRecordings(scope)
}
