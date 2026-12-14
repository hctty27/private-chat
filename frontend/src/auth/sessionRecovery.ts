import { checkSession } from '../api'
import { useUserStore } from '../stores/user'

const CHECK_INTERVAL_MS = 60_000
let inFlightCheck: Promise<void> | null = null
let cleanupRecovery: (() => void) | null = null

function shouldVerifyCurrentSession() {
  if (typeof window === 'undefined') return false
  // Initial protected-route entry is verified by the router guard.
  return useUserStore().isLoggedIn()
}

export function verifyCurrentSession(): Promise<void> {
  if (!shouldVerifyCurrentSession()) return Promise.resolve()
  if (inFlightCheck) return inFlightCheck

  const userStore = useUserStore()
  const checkedUserId = userStore.userId
  inFlightCheck = Promise.resolve().then(() => checkSession())
    .then((res) => {
      if (res.data.code !== 200 || !userStore.isLoggedIn() || userStore.userId !== checkedUserId) return
      const { userId, nickname } = res.data.data
      if (userId === checkedUserId) userStore.login(userId, nickname)
    })
    .catch(() => undefined)
    .finally(() => {
      inFlightCheck = null
    })

  return inFlightCheck
}

export function installSessionRecovery() {
  if (cleanupRecovery || typeof window === 'undefined') return cleanupRecovery || undefined

  const verifyWhenVisible = () => {
    if (document.visibilityState === 'visible') void verifyCurrentSession()
  }
  const intervalId = window.setInterval(verifyWhenVisible, CHECK_INTERVAL_MS)

  document.addEventListener('visibilitychange', verifyWhenVisible)
  window.addEventListener('pageshow', verifyWhenVisible)
  window.addEventListener('online', verifyWhenVisible)

  cleanupRecovery = () => {
    document.removeEventListener('visibilitychange', verifyWhenVisible)
    window.removeEventListener('pageshow', verifyWhenVisible)
    window.removeEventListener('online', verifyWhenVisible)
    window.clearInterval(intervalId)
    cleanupRecovery = null
  }

  void verifyCurrentSession()
  return cleanupRecovery
}
