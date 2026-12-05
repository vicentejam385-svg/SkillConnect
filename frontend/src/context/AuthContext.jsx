// src/context/AuthContext.jsx
import { TAB_OUT, accountOf } from '../utils/tabSession'   // must be first: each tab keeps its own sign-in
import { createContext, useContext, useState, useEffect } from 'react'
import { apiGet, apiPost, BASE_URL } from '../utils/api'
import { getDeviceSig } from '../utils/deviceSig'

const AuthContext = createContext(null)
const SESSION_CHECK_MS = 5000    // how often to check that this is still the active sign-in (5 seconds)

// ── One tab at a time, per account ─────────────────────────────
// The newest tab with the SAME account open is the active one. An older tab with that
// account is sent to the login page. A different account (e.g. admin in one tab and
// client in another) is not affected: each tab keeps its own sign-in (utils/tabSession.js).
const TAB_ID  = Math.random().toString(36).slice(2) + Date.now().toString(36)
const TAB_KEY = 'sc_active_tab'
// Pages anyone can open without signing in (they never take over the signed-in tab)
const PUBLIC_PATHS = ['/', '/login', '/forgot-password', '/inquiry-response']
export const TAB_REASON_KEY = 'sc_tab_reason'
const tabSignedOut = () => { try { return sessionStorage.getItem(TAB_OUT) === '1' } catch { return false } }
const keyOf = u => (u ? `${u.loginRole || u.type || ''}:${u.id ?? ''}` : '')
function claimTab(acct) {
  try { localStorage.setItem(TAB_KEY, JSON.stringify({ id: TAB_ID, acct, at: Date.now() })) } catch { /* ignore */ }
}

export function AuthProvider({ children }) {
  const [user, setUser]       = useState(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    const stored = localStorage.getItem('sc_user')
    // This tab was signed out because the account was opened in a newer tab
    if (stored && !tabSignedOut()) {
      try {
        const parsed = JSON.parse(stored)
        setUser(parsed)
      } catch {
        localStorage.removeItem('sc_user')
      }
    }
    setLoading(false)
  }, [])

  /**
   * Unified login — one endpoint handles all roles.
   * Detection logic (done server-side):
   *   credential contains '@'  → client  (contacts table)
   *   credential is a username → super_admin / admin (users table)
   *   credential is a username → worker (workers table)  ← checked last
   */

    /** Merge changes into the current user and keep localStorage in sync (e.g. a new profile photo). */
  const updateUser = (patch) => {
    setUser(prev => {
      if (!prev) return prev
      const next = { ...prev, ...patch }
      localStorage.setItem('sc_user', JSON.stringify(next))
      return next
    })
  }

  // Workers: load their profile photo once per session if the login response did not include it
  useEffect(() => {
    if (!user || user.loginRole !== 'worker' || user.profile_photo !== undefined) return
    apiGet('/api/workers/list.php', { search: user.username || '', per_page: 20 })
      .then(d => {
        const me = (d.workers || []).find(w => String(w.id) === String(user.id))
        updateUser({ profile_photo: me?.profile_photo ?? null })
      })
      .catch(() => {})
  }, [user?.id, user?.loginRole, user?.profile_photo])

  // One tab at a time: this tab takes over when it opens; an older tab goes to the login page.
  // Public pages (e.g. the "Yes, proceed / No, cancel" page opened from an email, the landing page)
  // don't take over, so opening them in a new tab doesn't sign the account out in the other tab.
  useEffect(() => {
    if (!user?.token) return
    const path = window.location.pathname
    if (PUBLIC_PATHS.some(p => p === '/' ? path === '/' : path.startsWith(p))) return
    const mine = keyOf(user)
    claimTab(mine)
    const onStorage = e => {
      if (e.key === TAB_KEY && e.newValue) {
        try {
          const other = JSON.parse(e.newValue)
          // Only a newer tab with the SAME account takes over this tab
          if (other.id !== TAB_ID && other.acct === mine) {
            try { sessionStorage.setItem(TAB_OUT, '1'); sessionStorage.setItem(TAB_REASON_KEY, 'other_tab') } catch { /* ignore */ }
            setUser(null)
            window.location.replace('/login')
          }
        } catch { /* ignore */ }
      }
      // The same account signed out in another tab → signed out here too
      if (e.key === 'sc_user' && !e.newValue && accountOf(e.oldValue) === mine) {
        try { sessionStorage.removeItem('sc_user'); sessionStorage.setItem(TAB_OUT, '1') } catch { /* ignore */ }
        setUser(null)
      }
    }
    window.addEventListener('storage', onStorage)
    return () => window.removeEventListener('storage', onStorage)
  }, [user?.token])

  // One active sign-in per account: check every 5 seconds (and when the tab is opened again).
  // If the account was signed in on another device, the server answers "session_replaced"
  // and utils/api.js signs this device out and opens the login page.
  useEffect(() => {
    if (!user?.token) return
    const check = () => { if (!document.hidden) apiGet('/api/auth/session-check.php').catch(() => {}) }
    const id = setInterval(check, SESSION_CHECK_MS)
    const onVisible = () => { if (!document.hidden) check() }
    document.addEventListener('visibilitychange', onVisible)
    window.addEventListener('focus', check)
    return () => {
      clearInterval(id)
      document.removeEventListener('visibilitychange', onVisible)
      window.removeEventListener('focus', check)
    }
  }, [user?.token])
  const login = async (credential, password) => {
    // Single unified endpoint — replaces both login.php and worker-login.php
    const data = await apiPost('/api/auth/login.php', {
      username: credential,
      password,
      device_sig: await getDeviceSig(),   // the sign-in lock is per device
    })

    // Backend always returns { success, token, user: { ..., type: 'client'|'worker'|'admin'|'super_admin' } }
    if (!data?.success || !data?.token || !data?.user) {
      throw new Error(data?.error ?? 'Unexpected response from server.')
    }

    const loginRole = data.user.type  // 'client' | 'worker' | 'admin' | 'super_admin'

    const userData = {
      ...data.user,
      token:     data.token,
      loginRole,
    }

    localStorage.setItem('sc_user', JSON.stringify(userData))
    try { sessionStorage.removeItem(TAB_OUT) } catch { /* ignore */ }   // this tab is active again
    setUser(userData)

    return userData
  }
  /**
   * Swap the current worker session into their linked admin session.
   * Requires the worker's token to already be attached to outgoing requests
   * (handled by apiPost via Authorization header).
   */
    const adminAccess = async () => {
    const data = await apiPost('/api/auth/admin-access.php', {})

    if (!data?.success || !data?.token || !data?.user) {
      throw new Error(data?.error ?? 'Unable to switch to admin access.')
    }

    // Stash the current (worker) session so "Back to Worker" can restore it
    const currentWorkerSession = localStorage.getItem('sc_user')
    if (currentWorkerSession) {
      localStorage.setItem('sc_worker_session', currentWorkerSession)
    }

    const loginRole = data.user.type // 'admin' | 'super_admin'

    const userData = {
      ...data.user,
      token:     data.token,
      loginRole,
    }

    localStorage.setItem('sc_user', JSON.stringify(userData))
    setUser(userData)

    return userData
  }

  /**
   * Restore the worker session that was active before adminAccess() was called.
   * Returns the restored worker user object, or null if there's nothing to restore.
   */
  const backToWorker = () => {
    const stored = localStorage.getItem('sc_worker_session')
    if (!stored) return null

    let workerData
    try { workerData = JSON.parse(stored) } catch { return null }

    localStorage.setItem('sc_user', JSON.stringify(workerData))
    localStorage.removeItem('sc_worker_session')
    setUser(workerData)

    return workerData
  }

  const logout = () => {
    // Tell the server so the logout is recorded in the audit log
    let token = user?.token
    if (!token) {
      try { token = JSON.parse(localStorage.getItem('sc_user') || '{}').token } catch {}
    }
    if (token) {
      fetch(`${BASE_URL}/api/auth/logout.php`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: '{}',
        keepalive: true,
      }).catch(() => {})
    }

    setUser(null)
    localStorage.removeItem('sc_user')
    localStorage.removeItem('sc_worker_session')
  }

     return (
    <AuthContext.Provider value={{ user, login, logout, adminAccess, backToWorker, updateUser, loading }}>
      {children}
    </AuthContext.Provider>
  )
}

export const useAuth = () => {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used within AuthProvider')
  return ctx
}