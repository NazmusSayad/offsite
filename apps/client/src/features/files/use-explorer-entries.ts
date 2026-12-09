import { useEffect, useState } from 'react'
import { call } from '@/api/connection'
import { errorMessage } from '@/lib/utils'

const ENTRIES_REFRESH = 3000

export function useExplorerEntries(
  machine: string,
  projectId: string,
  worktreeId: string | null
) {
  const [entries, setEntries] = useState<{
    files: string[]
    folders: string[]
  } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [version, setVersion] = useState(0)

  useEffect(() => {
    let live = true
    let loading = false
    async function load() {
      if (loading) {
        return
      }
      loading = true
      try {
        const result = await call(machine, 'files.entries', {
          projectId,
          worktreeId,
        })
        if (live) {
          setEntries(result)
          setError(null)
        }
      } catch (caught) {
        if (live) {
          setError(errorMessage(caught))
        }
      } finally {
        loading = false
      }
    }
    function poll() {
      if (!document.hidden) {
        void load()
      }
    }
    void load()
    const timer = window.setInterval(poll, ENTRIES_REFRESH)
    window.addEventListener('focus', poll)
    return () => {
      live = false
      window.clearInterval(timer)
      window.removeEventListener('focus', poll)
    }
  }, [machine, projectId, worktreeId, version])

  return {
    entries,
    error,
    refresh: () => setVersion((value) => value + 1),
  }
}
