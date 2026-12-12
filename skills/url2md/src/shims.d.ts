declare module '@mixmark-io/domino' {
  export function createDocument(html: string): Document
}

declare module '@joplin/turndown-plugin-gfm' {
  import type TurndownService from 'turndown'
  export function gfm(service: TurndownService): void
}
