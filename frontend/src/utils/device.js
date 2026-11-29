// src/utils/device.js
// A random ID for this browser, saved in localStorage. The login sends it so a
// wrong-password lock only affects this browser (not everyone on the same Wi-Fi).
const KEY = 'sc_device_id'

export function getDeviceId() {
  try {
    let id = localStorage.getItem(KEY)
    if (!id || !/^[A-Za-z0-9-]{16,64}$/.test(id)) {
      id = (crypto?.randomUUID?.() ||
        'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => {
          const r = Math.random() * 16 | 0
          return (c === 'x' ? r : (r & 0x3 | 0x8)).toString(16)
        }))
      localStorage.setItem(KEY, id)
    }
    return id
  } catch {
    return ''   // private mode etc.: the server falls back to the IP address
  }
}