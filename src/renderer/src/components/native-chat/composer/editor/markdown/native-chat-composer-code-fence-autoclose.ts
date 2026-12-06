import { Extension } from '@tiptap/core'
import { closeHistory, isHistoryTransaction } from '@tiptap/pm/history'
import { Plugin, TextSelection, type EditorState, type Transaction } from '@tiptap/pm/state'
import {
  fencedLines,
  lineAt,
  openingFence,
  type FencedBlock,
  type Line
} from '../../../../../../../shared/native-chat/input/composer/native-chat-markdown-lines'
import { promptTextIndex } from './native-chat-composer-text-index'

/** The caret's line, when the selection is a caret at the end of it. */
function caretLine(state: EditorState): { text: string; line: Line } | null {
  const { selection } = state
  const { $head } = selection
  if (!selection.empty || $head.parentOffset !== $head.parent.content.size) {
    return null
  }
  const index = promptTextIndex(state.doc)
  if (!index) {
    return null
  }
  const offset = index.offset($head.pos)
  const line = lineAt(index.text, offset)
  return line.end === offset ? { text: index.text, line } : null
}

/** The block the line opens, when no later fence closes it. */
function unclosedBlockOpenedAt(text: string, start: number): FencedBlock | null {
  let opened: FencedBlock | null = null
  for (const { line, block, closes } of fencedLines(text)) {
    if (!opened) {
      if (line.start === start) {
        if (block?.open.start !== start) {
          return null
        }
        opened = block
      }
    } else if (block !== opened) {
      // A list item's block ends with the item, unclosed.
      return opened
    } else if (closes) {
      return null
    }
  }
  return opened
}

/** One typed character; paste, drop, undo and adopted drafts keep their text. An IME or dead key's
 *  preedit is left alone too: splitting its paragraph would break the composition. */
function typedOneCharacter(transactions: readonly Transaction[]): boolean {
  return (
    transactions.some((tr) => tr.docChanged) &&
    !transactions.some(
      (tr) =>
        isHistoryTransaction(tr) ||
        tr.getMeta('uiEvent') !== undefined ||
        tr.getMeta('preventUpdate') === true ||
        tr.getMeta('composition') !== undefined
    )
  )
}

/** Typing the third backtick or tilde of a fence that nothing closes adds its closing fence two
 *  lines down, with the caret on the line between. */
export const NativeChatComposerCodeFenceAutoclose = Extension.create({
  name: 'nativeChatComposerCodeFenceAutoclose',
  addProseMirrorPlugins() {
    return [
      new Plugin({
        appendTransaction: (transactions, oldState, state) => {
          if (!typedOneCharacter(transactions)) {
            return null
          }
          const caret = caretLine(state)
          const fence = caret && openingFence(caret.line.text)
          // A bare three-character fence, just completed: an info string or a longer run says the
          // fence was already there.
          if (
            !caret ||
            fence?.marker.length !== 3 ||
            !caret.line.text.endsWith(fence.marker) ||
            caretLine(oldState)?.line.text !== caret.line.text.slice(0, -1)
          ) {
            return null
          }
          const block = unclosedBlockOpenedAt(caret.text, caret.line.start)
          if (!block) {
            return null
          }
          // Code and its closing fence line up under the opening fence, past a list item's marker.
          const indent = ' '.repeat(block.fence.column)
          const end = state.selection.head
          const tr = state.tr.split(end).split(end + 2)
          tr.insertText(`${indent}${block.fence.marker}`, end + 4)
          if (indent) {
            tr.insertText(indent, end + 2)
          }
          tr.setSelection(TextSelection.create(tr.doc, end + 2 + indent.length)).scrollIntoView()
          // Why: its own undo step, between the typed fence and the code typed next; time 0 makes
          // that code start a new one.
          return closeHistory(tr).setTime(0)
        }
      })
    ]
  }
})
