// @vitest-environment happy-dom
import { Editor } from '@tiptap/core'
import { undo } from '@tiptap/pm/history'
import { afterEach, describe, expect, it } from 'vitest'
import { nativeChatPromptExtensions } from '../native-chat-prompt-extensions'
import { promptText } from '../native-chat-prompt-document'
import { promptTextContent } from '../native-chat-prompt-document-text'
import { promptTextIndex } from './native-chat-composer-text-index'

let editor: Editor | undefined
afterEach(() => editor?.destroy())

/** A draft with the caret where `|` is. */
function draft(withCaret: string): Editor {
  const caret = withCaret.indexOf('|')
  editor = new Editor({
    extensions: nativeChatPromptExtensions(),
    content: promptTextContent(withCaret.replace('|', ''))
  })
  const position = promptTextIndex(editor.state.doc)!.position(caret)
  editor.commands.setTextSelection(position)
  return editor
}

function type(target: Editor, text: string): void {
  for (const char of text) {
    const { view } = target
    view.dispatch(view.state.tr.insertText(char))
  }
}

/** The text with `|` at the caret. */
function shown(target: Editor): string {
  const { doc, selection } = target.state
  const text = promptText(doc)
  const caret = promptTextIndex(doc)!.offset(selection.head)
  return `${text.slice(0, caret)}|${text.slice(caret)}`
}

describe('composer code fence auto-close', () => {
  it('closes a fence typed at the end and puts the caret inside', () => {
    const target = draft('look at this\n|')
    type(target, '```')
    expect(shown(target)).toBe('look at this\n```\n|\n```')
    type(target, 'ts')
    expect(shown(target)).toBe('look at this\n```\nts|\n```')
  })

  it('lines code and the closing fence up under a list item fence', () => {
    const target = draft('- |')
    type(target, '```')
    expect(shown(target)).toBe('- ```\n  |\n  ```')
  })

  it('leaves a fence that a later fence already closes', () => {
    const target = draft('|\ncode\n```')
    type(target, '```')
    expect(shown(target)).toBe('```|\ncode\n```')
  })

  it('leaves a typed closing fence alone', () => {
    const target = draft('```\ncode\n|')
    type(target, '```')
    expect(shown(target)).toBe('```\ncode\n```|')
  })

  it('leaves a fence with an info string or a longer run', () => {
    const target = draft('|')
    type(target, '``')
    target.view.dispatch(target.state.tr.insertText('`ts'))
    expect(shown(target)).toBe('```ts|')
  })

  it('leaves a fence completed inside an IME or dead-key composition alone', () => {
    const target = draft('|')
    type(target, '``')
    const { view } = target
    view.dispatch(view.state.tr.insertText('`').setMeta('composition', 1))
    expect(shown(target)).toBe('```|')
  })

  it('undoes the closing fence on its own', () => {
    const target = draft('|')
    type(target, '```')
    undo(target.state, target.view.dispatch)
    expect(shown(target)).toBe('```|')
  })
})
