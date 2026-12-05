// src/utils/deviceSig.js
// A short signature of THIS device (screen, graphics card, CPU cores, time zone, …).
// It is the same in normal and incognito windows of the same device, but different on
// another phone or computer, so a sign-in lock stays on the device where it happened.
// Nothing personal is collected and nothing is stored.
let cached = null

function canvasMark() {
  try {
    const c = document.createElement('canvas'); c.width = 220; c.height = 40
    const g = c.getContext('2d')
    g.textBaseline = 'top'; g.font = "16px 'Arial'"; g.fillStyle = '#047857'; g.fillRect(0, 0, 220, 40)
    g.fillStyle = '#fef3c7'; g.fillText('SkillConnect ✓ 2026', 4, 10)
    return c.toDataURL()
  } catch { return '' }
}

function gpu() {
  try {
    const gl = document.createElement('canvas').getContext('webgl')
    const ext = gl && gl.getExtension('WEBGL_debug_renderer_info')
    return ext ? `${gl.getParameter(ext.UNMASKED_VENDOR_WEBGL)}|${gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)}` : ''
  } catch { return '' }
}

export function getDeviceSig() {
  if (cached) return cached
  cached = (async () => {
    const s = window.screen || {}
    const parts = [
      `${Math.max(s.width || 0, s.height || 0)}x${Math.min(s.width || 0, s.height || 0)}x${s.colorDepth || 0}`,
      window.devicePixelRatio || 1,
      Intl.DateTimeFormat().resolvedOptions().timeZone || '',
      navigator.hardwareConcurrency || 0,
      navigator.deviceMemory || 0,
      navigator.platform || '',
      navigator.maxTouchPoints || 0,
      gpu(),
      canvasMark(),
    ].join('§')
    try {
      const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(parts))
      return Array.from(new Uint8Array(buf)).map(b => b.toString(16).padStart(2, '0')).join('').slice(0, 40)
    } catch {
      let h = 0; for (let i = 0; i < parts.length; i++) h = (h * 31 + parts.charCodeAt(i)) | 0
      return 'h' + (h >>> 0).toString(16)
    }
  })()
  return cached
}