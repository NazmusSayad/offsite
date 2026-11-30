import { clsx, type ClassValue } from 'clsx'
import { twMerge } from 'tailwind-merge'

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

export const isMac = navigator.userAgent.includes('Mac')
export const isWindows = navigator.userAgent.includes('Windows')
export const mod = /Mac|iPhone|iPad/.test(navigator.userAgent) ? '⌘' : 'Ctrl'
export const touch = window.matchMedia('(pointer: coarse)')
export const wide = window.matchMedia('(min-width: 768px)')

export function subscribeWide(listener: () => void) {
  wide.addEventListener('change', listener)
  return () => wide.removeEventListener('change', listener)
}

export function splitAtLimit<T>(
  items: T[],
  limit: number,
  selected: (item: T) => boolean
) {
  const index = items.findIndex(selected)
  if (index === -1 || index < limit) {
    return { shown: items.slice(0, limit), more: items.slice(limit) }
  }
  return {
    shown: [...items.slice(0, limit - 1), items[index]],
    more: [...items.slice(limit - 1, index), ...items.slice(index + 1)],
  }
}

export function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : String(error)
}

export function drag(
  event: React.PointerEvent<HTMLElement>,
  move: (event: PointerEvent) => void
) {
  event.preventDefault()
  const target = event.currentTarget
  target.setPointerCapture(event.pointerId)
  function up() {
    target.removeEventListener('pointermove', move)
    target.removeEventListener('pointerup', up)
  }
  target.addEventListener('pointermove', move)
  target.addEventListener('pointerup', up)
}

export function randomId() {
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  bytes[6] = (bytes[6] & 0x0f) | 0x40
  bytes[8] = (bytes[8] & 0x3f) | 0x80
  const hex = Array.from(bytes, (byte) =>
    byte.toString(16).padStart(2, '0')
  ).join('')
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
}
