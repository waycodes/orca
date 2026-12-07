import { EventEmitter } from 'node:events'
import type { WebContents } from 'electron'
import { expect, it } from 'vitest'
import { trackWorkbenchDocument, committedWorkbenchDocument } from './workbench-window-document'

it('only admits a committed workbench document, including after a genuine reload', () => {
  const expected = new URL('http://localhost:5173/web.html')
  const frame = { url: expected.href, frameToken: 'first' }
  const emitter = Object.assign(new EventEmitter(), { mainFrame: frame, isDestroyed: () => false })
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: model only the frame, navigation events and lifetime read by the workbench document guard.
  const contents = emitter as unknown as WebContents
  trackWorkbenchDocument(contents, expected)
  expect(committedWorkbenchDocument(contents)).toBeUndefined()
  emitter.emit('did-navigate', {}, frame.url, 200)
  const first = committedWorkbenchDocument(contents)
  expect(first?.token).toBe('first')
  emitter.emit('did-start-navigation', { isMainFrame: true, isSameDocument: false })
  const link = {
    isMainFrame: true,
    url: 'https://example.org/',
    defaultPrevented: false,
    preventDefault() {
      this.defaultPrevented = true
    }
  }
  emitter.emit('will-navigate', link)
  expect(link.defaultPrevented).toBe(true)
  expect(committedWorkbenchDocument(contents)).toBe(first)
  emitter.emit('did-start-navigation', { isMainFrame: true, isSameDocument: false })
  expect(committedWorkbenchDocument(contents)).toBeUndefined()
  frame.frameToken = 'second'
  frame.url = new URL('other.html', expected).href
  emitter.emit('did-navigate', {}, frame.url, 200)
  frame.url = expected.href
  emitter.emit('did-navigate-in-page', {}, frame.url, true)
  expect(committedWorkbenchDocument(contents)).toBeUndefined()
  frame.frameToken = 'reload'
  emitter.emit('did-navigate', {}, frame.url, 200)
  expect(committedWorkbenchDocument(contents)?.token).toBe('reload')
  emitter.emit('render-process-gone')
  expect(committedWorkbenchDocument(contents)).toBeUndefined()
})
