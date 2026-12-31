import { onBeforeUnmount, onMounted, ref, type Ref } from 'vue'

interface ObserverPool { observer: IntersectionObserver; entries: Map<Element, () => void> }
const pools = new WeakMap<Element, ObserverPool>()

/** One observer per scroll viewport, not one observer per message. */
export function useNearMediaViewport(element: Ref<HTMLElement | null>) {
  const near = ref(false)
  let unsubscribe = () => {}
  onMounted(() => {
    const target = element.value
    const root = target?.closest('.msg-scroll')
    if (!target || !root || typeof IntersectionObserver === 'undefined') {
      near.value = true
      return
    }
    let pool = pools.get(root)
    if (!pool) {
      const entries = new Map<Element, () => void>()
      pool = {
        entries,
        observer: new IntersectionObserver(records => {
          for (const entry of records) {
            if (entry.isIntersecting) entries.get(entry.target)?.()
          }
        }, { root, rootMargin: '240px 0px', threshold: 0 }),
      }
      pools.set(root, pool)
    }
    const current = pool
    unsubscribe = () => {
      current.entries.delete(target)
      current.observer.unobserve(target)
      if (!current.entries.size) {
        current.observer.disconnect()
        if (pools.get(root) === current) pools.delete(root)
      }
    }
    current.entries.set(target, () => {
      near.value = true
      unsubscribe()
    })
    current.observer.observe(target)
  })
  onBeforeUnmount(() => unsubscribe())
  return near
}
