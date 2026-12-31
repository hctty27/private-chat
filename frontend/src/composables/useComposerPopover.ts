import { onBeforeUnmount, watch, type Ref } from 'vue'

/** Keep the picker outside normal layout; measure only while it is open. */
export function useComposerPopover(options: {
  open: Ref<boolean>
  composer: Ref<HTMLElement | null>
  list: Ref<HTMLElement | null>
  input: Ref<HTMLTextAreaElement | null>
  close: () => void
}) {
  let cleanup: (() => void) | undefined
  watch([options.open, options.composer, options.list], ([open, composer, list]) => {
    cleanup?.()
    cleanup = undefined
    if (!open || !composer || !list) return
    const measure = () => {
      const available = composer.getBoundingClientRect().top - list.getBoundingClientRect().top - 10
      composer.style.setProperty('--emoji-available', `${Math.max(0, Math.floor(available))}px`)
    }
    const observer = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(measure)
    observer?.observe(composer)
    observer?.observe(list)
    measure()
    const onPointer = (event: PointerEvent) => {
      if (event.target instanceof Node && !composer.contains(event.target)) options.close()
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      event.stopPropagation()
      closeEmojiPicker()
    }
    window.addEventListener('resize', measure)
    window.visualViewport?.addEventListener('resize', measure)
    document.addEventListener('pointerdown', onPointer, true)
    document.addEventListener('keydown', onKey, true)
    cleanup = () => {
      observer?.disconnect()
      window.removeEventListener('resize', measure)
      window.visualViewport?.removeEventListener('resize', measure)
      document.removeEventListener('pointerdown', onPointer, true)
      document.removeEventListener('keydown', onKey, true)
      composer.style.removeProperty('--emoji-available')
    }
  }, { flush: 'post' })
  onBeforeUnmount(() => cleanup?.())

  function closeEmojiPicker() {
    const composer = options.composer.value
    if (composer?.querySelector('.emoji-box')?.contains(document.activeElement)) {
      composer.querySelector<HTMLButtonElement>('button[aria-label="表情"]')?.focus({ preventScroll: true })
    }
    options.close()
  }
  function preserveEmojiFocus(event: MouseEvent) {
    if (event.button === 0 && document.activeElement === options.input.value) event.preventDefault()
  }
  return { preserveEmojiFocus, closeEmojiPicker }
}
