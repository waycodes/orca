import { EventEmitter } from 'node:events'
import type { WebContents } from 'electron'
import { expect, it } from 'vitest'
import {
  admitWorkbenchDocument,
  trackWorkbenchDocument,
  committedWorkbenchDocument
} from './workbench-window-document'

function frameHost(url: string, frameToken: string) {
  const frame = { url, frameToken }
  const emitter = Object.assign(new EventEmitter(), { mainFrame: frame, isDestroyed: () => false })
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: model only the frame, navigation events and lifetime read by the workbench document guard.
  const contents = emitter as unknown as WebContents
  return { contents, frame, emitter }
}

it('only admits a committed workbench document, including after a genuine reload', () => {
  const expected = new URL('http://localhost:5173/web.html')
  const { contents, frame, emitter } = frameHost(expected.href, 'first')
  const other = frameHost(expected.href, 'other').contents
  const invoke = { sender: contents, senderFrame: contents.mainFrame }
  trackWorkbenchDocument(contents, expected)
  expect(committedWorkbenchDocument(contents)).toBeUndefined()
  expect(() => admitWorkbenchDocument(contents, invoke)).toThrow()
  emitter.emit('did-navigate', {}, frame.url, 200)
  const first = committedWorkbenchDocument(contents)
  expect(first?.token).toBe('first')
  const assertFirstDocument = admitWorkbenchDocument(contents, invoke)
  expect(() => admitWorkbenchDocument(contents, { ...invoke, senderFrame: null })).toThrow()
  expect(() =>
    admitWorkbenchDocument(contents, { ...invoke, senderFrame: other.mainFrame })
  ).toThrow()
  expect(() => admitWorkbenchDocument(contents, { ...invoke, sender: other })).toThrow()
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
  assertFirstDocument()
  emitter.emit('did-start-navigation', { isMainFrame: true, isSameDocument: false })
  expect(committedWorkbenchDocument(contents)).toBeUndefined()
  expect(assertFirstDocument).toThrow()
  frame.frameToken = 'second'
  frame.url = new URL('other.html', expected).href
  emitter.emit('did-navigate', {}, frame.url, 200)
  frame.url = expected.href
  emitter.emit('did-navigate-in-page', {}, frame.url, true)
  expect(committedWorkbenchDocument(contents)).toBeUndefined()
  // Even reuse of the original frame host cannot revive admission across a new commit.
  frame.frameToken = 'first'
  emitter.emit('did-navigate', {}, frame.url, 200)
  const assertReloadedDocument = admitWorkbenchDocument(contents, invoke)
  expect(assertFirstDocument).toThrow()
  emitter.emit('render-process-gone')
  expect(committedWorkbenchDocument(contents)).toBeUndefined()
  expect(assertReloadedDocument).toThrow()
})
