import { onMounted, onBeforeUnmount, shallowRef } from 'vue'
import type { Message } from '../types'
import { getMessageActions, type MessageAction } from '../utils/messageActions'

export type MenuAnchor = {
  left: number; top: number; right: number; bottom: number; x: number
}
export type MessageMenuState = {
  message: Message
  actions: MessageAction[]
  anchor: MenuAnchor
  trigger: HTMLElement
  keyboard: boolean
}

const HOLD_MS = 500
const MOVE_PX = 10
const SYNTHETIC_CLICK_MS = 700

type Press = {
  pointerId: number
  element: HTMLElement
  message: Message
  x: number
  y: number
  startedAt: number
  timer: ReturnType<typeof setTimeout>
}

/** Shared by both chat routes. Only a stationary primary touch/pen press
 * triggers the menu. Mouse clicks remain ordinary selection/activation. */
export function useMessageContextMenu() {
  const menu = shallowRef<MessageMenuState | null>(null)
  let press: Press | null = null
  let recentTouch: { element: HTMLElement; until: number } | null = null
  let suppressed: { pointerId: number; element: HTMLElement; until: number } | null = null

  function cancelPress() {
    if (!press) return
    clearTimeout(press.timer)
    press.element.classList.remove('message-context-pressing')
    recentTouch = { element: press.element, until: Date.now() + SYNTHETIC_CLICK_MS }
    press = null
  }

  function close() {
    cancelPress()
    menu.value = null
  }

  function available(message: Message) {
    return getMessageActions(message).length > 0
  }
  function canAct(action: MessageAction) {
    const current = menu.value
    return !!current && current.actions.includes(action) && getMessageActions(current.message).includes(action)
  }

  function show(element: HTMLElement, message: Message, x: number, keyboard = false) {
    const actions = getMessageActions(message)
    if (!element.isConnected || actions.length === 0) return
    const r = element.getBoundingClientRect()
    menu.value = {
      message, actions, trigger: element, keyboard,
      anchor: { left: r.left, top: r.top, right: r.right, bottom: r.bottom,
        x: Number.isFinite(x) ? Math.min(r.right, Math.max(r.left, x)) : (r.left + r.right) / 2 },
    }
  }

  function triggerHold(current: Press) {
    if (press !== current || !current.element.isConnected) {
      cancelPress()
      return
    }
    cancelPress()
    if (!available(current.message)) return
    // The browser's synthetic click after lifting a held finger must not
    // play, navigate, quote, retry or accidentally select a menu action.
    // A new deliberate pointerdown clears this exact gesture immediately.
    suppressed = { pointerId: current.pointerId, element: current.element, until: Infinity }
    show(current.element, current.message, current.x)
  }

  function pointerDown(event: PointerEvent, message: Message) {
    if ((event.pointerType !== 'touch' && event.pointerType !== 'pen') ||
        !event.isPrimary || event.button !== 0 || !available(message)) return
    const element = event.currentTarget
    if (!(element instanceof HTMLElement)) return
    // Do not take over an existing text selection.
    const selection = window.getSelection()
    if (selection && !selection.isCollapsed && selection.anchorNode && element.contains(selection.anchorNode)) return
    cancelPress()
    const current: Press = {
      pointerId: event.pointerId, element, message, x: event.clientX, y: event.clientY, startedAt: Date.now(),
      timer: setTimeout(() => triggerHold(current), HOLD_MS),
    }
    press = current
    // Only during this stationary gesture, not on the whole row/page.
    // Re-enable selection on movement, cancellation or release.
    element.classList.add('message-context-pressing')
  }

  function onAnyPointerDown(event: PointerEvent) {
    if (press && event.pointerId !== press.pointerId) cancelPress()
    if (suppressed && event.isPrimary) suppressed = null
  }

  function onPointerMove(event: PointerEvent) {
    if (press && event.pointerId === press.pointerId &&
        Math.hypot(event.clientX - press.x, event.clientY - press.y) > MOVE_PX) cancelPress()
  }

  function onPointerEnd(event: PointerEvent) {
    if (press?.pointerId === event.pointerId) cancelPress()
    if (suppressed?.pointerId === event.pointerId) suppressed.until = Date.now() + SYNTHETIC_CLICK_MS
  }

  function onClick(event: MouseEvent) {
    if (!suppressed || Date.now() > suppressed.until) return
    // Keyboard-generated clicks are not the held pointer's activation.
    if (event.detail === 0 && !(event as PointerEvent).pointerType) return
    const target = event.target
    if (target instanceof Node &&
        (suppressed.element.contains(target) || target === document.body ||
         (target instanceof Element && target.closest('.message-action-menu')))) {
      event.preventDefault()
      event.stopImmediatePropagation()
      suppressed = null
    }
  }

  function contextMenu(event: MouseEvent, message: Message) {
    if (!available(message)) return
    const element = event.currentTarget
    if (!(element instanceof HTMLElement)) return
    // Native long-press menus differ across engines. Suppress only the
    // actionable bubble; a cancelled scroll cannot resurrect a touch menu.
    const pe = event as PointerEvent
    const touch = pe.pointerType === 'touch' || pe.pointerType === 'pen' ||
      (event as MouseEvent & { sourceCapabilities?: { firesTouchEvents?: boolean } }).sourceCapabilities?.firesTouchEvents ||
      press?.element === element || suppressed?.element === element ||
      (event.button !== 2 && recentTouch?.element === element && Date.now() < recentTouch.until)
    event.preventDefault()
    if (touch) {
      if (press?.element === element && Date.now() - press.startedAt >= HOLD_MS - 40) triggerHold(press)
      return
    }
    close()
    show(element, message, event.clientX)
  }

  function keydown(event: KeyboardEvent, message: Message) {
    if (!(event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) || !available(message)) return
    const element = event.currentTarget
    if (!(element instanceof HTMLElement)) return
    event.preventDefault()
    event.stopPropagation()
    close()
    show(element, message, NaN, true)
  }

  function onScroll(event: Event) {
    // A real gesture/programmatic movement of the message viewport invalidates
    // a virtualized bubble's old position. No scroll is ever caused by the menu.
    if (event.target instanceof HTMLElement && event.target.closest('.message-action-menu')) return
    close()
  }

  function onBlur() {
    close()
    suppressed = null
    recentTouch = null
  }

  onMounted(() => {
    document.addEventListener('pointerdown', onAnyPointerDown, true)
    document.addEventListener('pointermove', onPointerMove, true)
    document.addEventListener('pointerup', onPointerEnd, true)
    document.addEventListener('pointercancel', onPointerEnd, true)
    document.addEventListener('click', onClick, true)
    document.addEventListener('scroll', onScroll, true)
    window.addEventListener('blur', onBlur)
    document.addEventListener('visibilitychange', onBlur)
  })
  onBeforeUnmount(() => {
    onBlur()
    document.removeEventListener('pointerdown', onAnyPointerDown, true)
    document.removeEventListener('pointermove', onPointerMove, true)
    document.removeEventListener('pointerup', onPointerEnd, true)
    document.removeEventListener('pointercancel', onPointerEnd, true)
    document.removeEventListener('click', onClick, true)
    document.removeEventListener('scroll', onScroll, true)
    window.removeEventListener('blur', onBlur)
    document.removeEventListener('visibilitychange', onBlur)
  })

  return { menu, available, canAct, close, pointerDown, contextMenu, keydown }
}
