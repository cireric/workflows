export class ExtractError extends Error {
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options)
    this.name = 'ExtractError'
  }
}

export class NavigationError extends Error {
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options)
    this.name = 'NavigationError'
  }
}

export function isAccessRestricted(status: number): boolean {
  return status === 403 || status === 429
}

export class SiteBlockedError extends NavigationError {
  readonly origin: string

  constructor(status: number, origin: string) {
    super(`HTTP ${status} for ${origin}`)
    this.name = 'SiteBlockedError'
    this.origin = origin
  }
}
