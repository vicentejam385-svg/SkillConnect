// src/utils/useAutoRefresh.js
// Reloads a page's data quietly in the background (no loading screen), so new data
// shows up without refreshing the tab. Pauses while the tab is hidden and reloads
// right away when you come back. Change AUTO_REFRESH_MS to make it faster or slower.
import { useEffect, useRef } from 'react'

export const AUTO_REFRESH_MS = 3000

/** Start the background refresh outside React; returns a stop function. */
export function startAutoRefresh(fn, ms = AUTO_REFRESH_MS) {
  let busy = false
  const tick = async () => {
    if (busy || document.hidden) return
    busy = true
    try { await fn() } catch { /* keep the data on screen */ }
    busy = false
  }
  const id = setInterval(tick, ms)
  const onShow = () => { if (!document.hidden) tick() }
  document.addEventListener('visibilitychange', onShow)
  window.addEventListener('focus', onShow)
  return () => {
    clearInterval(id)
    document.removeEventListener('visibilitychange', onShow)
    window.removeEventListener('focus', onShow)
  }
}

/** React hook: useAutoRefresh(() => load(true)) */
export function useAutoRefresh(fn, ms = AUTO_REFRESH_MS, enabled = true) {
  const ref = useRef(fn)
  ref.current = fn
  useEffect(() => {
    if (!enabled) return undefined
    return startAutoRefresh(() => ref.current(), ms)
  }, [ms, enabled])
}