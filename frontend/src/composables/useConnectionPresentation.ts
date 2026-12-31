import { computed, onMounted, onUnmounted, ref, type Ref } from 'vue'
import type { ConnectionStatus } from '../types'

export type PresentedConnectionStatus = ConnectionStatus | 'offline' | 'checking'

/** Browser offline indication and authenticated socket state are distinct from
 * a peer's last known presence. No network/session behavior is changed here. */
export function useConnectionPresentation(status: Ref<ConnectionStatus>, socketConnected: Ref<boolean>) {
  const browserOnline = ref(typeof navigator === 'undefined' || navigator.onLine !== false)
  const syncOnline = () => { browserOnline.value = navigator.onLine !== false }
  onMounted(() => {
    syncOnline()
    window.addEventListener('online', syncOnline)
    window.addEventListener('offline', syncOnline)
  })
  onUnmounted(() => {
    window.removeEventListener('online', syncOnline)
    window.removeEventListener('offline', syncOnline)
  })
  const state = computed<PresentedConnectionStatus>(() => {
    if (!browserOnline.value) return 'offline'
    if (status.value === 'connected' && !socketConnected.value) return 'checking'
    return status.value
  })
  return { state, canShowPresence: computed(() => state.value === 'connected'), browserOnline }
}
