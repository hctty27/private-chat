import { afterEach } from 'vitest'

// Node 26 exposes a process-level localStorage global that is disabled unless
// --localstorage-file is supplied. Tests use jsdom's in-memory Storage instead.
if (typeof window !== 'undefined') {
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: window.localStorage,
  })
  Object.defineProperty(globalThis, 'sessionStorage', {
    configurable: true,
    value: window.sessionStorage,
  })
}

if (typeof globalThis.PointerEvent === 'undefined') {
  class TestPointerEvent extends MouseEvent {}
  Object.defineProperty(globalThis, 'PointerEvent', {
    configurable: true,
    value: TestPointerEvent,
  })
}

afterEach(() => {
  document.body.innerHTML = ''
  window.history.replaceState({}, '', '/')
})
