import '@testing-library/jest-dom/vitest'

const createMemoryStorage = () => {
  let store = {}
  return {
    getItem: (key) => (Object.prototype.hasOwnProperty.call(store, key) ? store[key] : null),
    setItem: (key, value) => {
      store[key] = String(value)
    },
    removeItem: (key) => {
      delete store[key]
    },
    clear: () => {
      store = {}
    }
  }
}

if (typeof window !== 'undefined' && (!window.localStorage || typeof window.localStorage.clear !== 'function')) {
  const mem = createMemoryStorage()
  Object.defineProperty(window, 'localStorage', { value: mem, writable: true })
  Object.defineProperty(globalThis, 'localStorage', { value: mem, writable: true })
}
