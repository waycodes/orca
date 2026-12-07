import type { WebContents } from 'electron'
import { isRendererDocumentNavigation } from './security/renderer-document-navigation'

type WorkbenchDocument = { token: string; matches: (url: string) => boolean }
const committed = new WeakMap<WebContents, WorkbenchDocument>()

export function trackWorkbenchDocument(contents: WebContents, expected: URL): void {
  const { href, pathname } = expected
  const matches = (url: string) =>
    isRendererDocumentNavigation(href, url) && new URL(url).pathname === pathname
  let departing: WorkbenchDocument | undefined
  contents.on('did-start-navigation', ({ isSameDocument, isMainFrame }) => {
    if (isMainFrame && !isSameDocument) {
      departing = committed.get(contents)
      committed.delete(contents)
    }
  })
  const limitNavigation = (event: Electron.Event<{ isMainFrame: boolean; url: string }>) => {
    if (!event.isMainFrame) {
      return
    }
    if (!matches(event.url)) {
      event.preventDefault()
    }
    // A canceled link leaves the previously committed document in place.
    if (event.defaultPrevented && departing && contents.mainFrame.frameToken === departing.token) {
      committed.set(contents, departing)
      departing = undefined
    }
  }
  contents.on('will-navigate', limitNavigation)
  contents.on('will-redirect', limitNavigation)
  contents.on('render-process-gone', () => {
    departing = undefined
    committed.delete(contents)
  })
  contents.on('did-navigate', (_event, url, status) => {
    committed.delete(contents)
    departing = undefined
    if (matches(url) && (status === -1 || (status >= 200 && status < 300) || status === 304)) {
      const token = contents.mainFrame.frameToken
      if (token) {
        committed.set(contents, { token, matches })
      }
    }
  })
}

/** Only a full navigation commit can pin a document; history edits can never mint this identity. */
export function committedWorkbenchDocument(contents: WebContents) {
  const document = committed.get(contents)
  try {
    if (
      document &&
      !contents.isDestroyed() &&
      contents.mainFrame.frameToken === document.token &&
      document.matches(contents.mainFrame.url)
    ) {
      return document
    }
  } catch {
    // A disposed frame can throw even before render-process-gone is delivered.
  }
  return undefined
}
