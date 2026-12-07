import { afterEach } from 'vitest'

// Provide deterministic in-memory storage in every jsdom worker. Node 26 also
// exposes a process-level localStorage global that requires --localstorage-file.
if (typeof window !== 'undefined') {
  class TestStorage implements Storage {
    private readonly values = new Map<string, string>()

    get length() {
      return this.values.size
    }

    clear() {
      this.values.clear()
    }

    getItem(key: string) {
      return this.values.get(String(key)) ?? null
    }

    key(index: number) {
      return Array.from(this.values.keys())[index] ?? null
    }

    removeItem(key: string) {
      this.values.delete(String(key))
    }

    setItem(key: string, value: string) {
      this.values.set(String(key), String(value))
    }
  }

  const localStorage = new TestStorage()
  const sessionStorage = new TestStorage()
  for (const target of [window, globalThis]) {
    Object.defineProperty(target, 'localStorage', {
      configurable: true,
      value: localStorage,
    })
    Object.defineProperty(target, 'sessionStorage', {
      configurable: true,
      value: sessionStorage,
    })
  }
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
