// src/utils/tabSession.js
// Each browser tab keeps its OWN sign-in, so an admin can be signed in on one tab
// and a client on another tab at the same time.
//
// Every file in the app reads the sign-in with localStorage.getItem('sc_user').
// This file makes that key (and 'sc_worker_session') belong to the tab:
//   • read  → this tab's copy (sessionStorage). A brand-new tab starts from the
//             most recent sign-in on this browser, like before.
//   • write → this tab's copy, and also saved as "most recent sign-in" for new tabs.
//   • remove (sign out) → this tab's copy; the shared copy is cleared only if it
//             belongs to the same account, so other accounts in other tabs stay signed in.
// Import this file first (AuthContext does), before anything reads the sign-in.

const KEYS = new Set(['sc_user', 'sc_worker_session'])
export const TAB_OUT = 'sc_tab_signed_out'   // this tab was signed out: don't pick up another tab's sign-in

export const accountOf = raw => {
  try { const u = JSON.parse(raw || 'null'); return u ? `${u.loginRole || u.type || ''}:${u.id ?? ''}` : '' } catch { return '' }
}

if (typeof window !== 'undefined' && typeof Storage !== 'undefined' && !Storage.prototype.__scTabSession) {
  const P = Storage.prototype
  const get = P.getItem, set = P.setItem, remove = P.removeItem
  const isShared = s => { try { return s === window.localStorage } catch { return false } }
  const tab = () => window.sessionStorage
  const signedOutHere = () => { try { return get.call(tab(), TAB_OUT) === '1' } catch { return false } }

  P.getItem = function (k) {
    if (!isShared(this) || !KEYS.has(k)) return get.call(this, k)
    try {
      let v = get.call(tab(), k)
      if (v === null && !signedOutHere()) {
        v = get.call(this, k)                       // new tab: start from the latest sign-in
        if (v !== null) set.call(tab(), k, v)
      }
      return v
    } catch { return get.call(this, k) }
  }

  P.setItem = function (k, v) {
    if (isShared(this) && KEYS.has(k)) {
      try { set.call(tab(), k, String(v)); remove.call(tab(), TAB_OUT) } catch { /* ignore */ }
    }
    return set.call(this, k, v)
  }

  P.removeItem = function (k) {
    if (!isShared(this) || !KEYS.has(k)) return remove.call(this, k)
    let mine = null
    try { mine = get.call(tab(), k); remove.call(tab(), k); if (k === 'sc_user') set.call(tab(), TAB_OUT, '1') } catch { /* ignore */ }
    const shared = get.call(this, k)
    // Clear the shared copy only when it is this tab's account (or this tab had none)
    if (shared !== null && (mine === null || mine === shared || (k === 'sc_user' && accountOf(mine) === accountOf(shared)))) {
      remove.call(this, k)
    }
  }

  Object.defineProperty(P, '__scTabSession', { value: true })
}