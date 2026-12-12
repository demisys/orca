import { useAppStore } from '@/store/index'
import {
  dispatchWorkspaceTabCommand,
  focusedWorkspaceTab
} from '@/lib/workspace/tabs/workspace-tab-commands'
import { captureWorkspaceEmptiedReaction } from '@/lib/workspace/tabs/close/workspace-emptied-reaction'
import { editorTabNeedsSavePrompt } from '@/store/slices/editor/tabs/editor-tab-close-target'
import { discardEditorFileChangesAndClose } from '../save/flush/discard-editor-file-changes'
import { isEditorModelDirty } from '../save/queue/editor-save-disk-precondition'

/** The adapter an Ex command ran in; `save` is the one `attachVim` gave it. */
type VimEditor = {
  save?: () => unknown
  openNotification: (text: string) => void
}

export type VimApi = {
  defineEx: (
    name: string,
    prefix: string,
    run: (cm: VimEditor, params: { argString?: string }) => void
  ) => void
}

type FocusedTab = NonNullable<ReturnType<typeof focusedWorkspaceTab>>

const NOT_CLOSABLE = 'Vim cannot close this kind of tab'

// The prompt is typed in the editor it closes, so its tab is the one the close shortcut would take.
// Only tabs that are the edited file itself: a conflict review tab holds other files' editors.
function focusedEditorTab(): FocusedTab | null {
  const focused = focusedWorkspaceTab()
  const type = focused?.tab.contentType
  return focused && (type === 'editor' || type === 'diff') ? focused : null
}

// By tab id, as the tab's close button does: pin guard, unsaved prompt and emptied-workspace handling apply.
function closeTab({ worktreeId, tab }: FocusedTab): void {
  dispatchWorkspaceTabCommand({ type: 'close', target: { kind: 'tab', worktreeId, tabId: tab.id } })
}

function quit(cm: VimEditor, forced: boolean): void {
  const target = focusedEditorTab()
  if (!target) {
    cm.openNotification(NOT_CLOSABLE)
    return
  }
  const unsaved = editorTabNeedsSavePrompt(useAppStore.getState(), target.tab)
  if (unsaved && !forced) {
    // Untranslated, as monaco-vim's own messages on this line are.
    cm.openNotification('E37: No write since last change (add ! to override)')
    return
  }
  // A pinned tab keeps its confirmation, so `!` there closes as the close button does.
  if (unsaved && !target.tab.isPinned) {
    const whenEmptied = captureWorkspaceEmptiedReaction(target.worktreeId)
    void discardEditorFileChangesAndClose(target.tab.entityId, target.tab.id)
      .then(whenEmptied)
      .catch((error) => console.error('Vim discard before close failed', error))
    return
  }
  // Deferred: closing unmounts this adapter while monaco-vim is still dispatching the command.
  queueMicrotask(() => closeTab(target))
}

function writeThenQuit(cm: VimEditor): void {
  // Taken before the save: another tab may be focused by the time it lands.
  const target = focusedEditorTab()
  if (!target) {
    cm.openNotification(NOT_CLOSABLE)
  }
  void Promise.resolve(cm.save?.()).then(
    (saved) => {
      // Only a save that reports success closes; a refused or failed one keeps the tab.
      if (saved === true && target) {
        closeTab(target)
      }
    },
    (error) => console.error('Vim save before close failed', error)
  )
}

// `:x` writes only a modified buffer, as Vim does.
function exit(cm: VimEditor): void {
  const state = useAppStore.getState()
  const fileId = focusedEditorTab()?.tab.entityId
  const file = state.openFiles.find((candidate) => candidate.id === fileId)
  if (file && !isEditorModelDirty(state, file)) {
    quit(cm, false)
    return
  }
  writeThenQuit(cm)
}

/** Adds `:q`, `:q!`, `:wq` and `:x` to monaco-vim's process-wide Vim. */
export function defineVimExCommands(vim: VimApi): void {
  // monaco-vim ends the command name at `!` and passes the rest on as the argument.
  const command =
    (run: (cm: VimEditor, forced: boolean) => void) =>
    (cm: VimEditor, params: { argString?: string }): void => {
      const argument = params.argString?.trim() ?? ''
      // None of these takes a file name here; saying so beats saving under the wrong one.
      if (argument && argument !== '!') {
        cm.openNotification(`E488: Trailing characters: ${argument}`)
        return
      }
      run(cm, argument === '!')
    }
  vim.defineEx('quit', 'q', command(quit))
  vim.defineEx('wq', 'wq', command(writeThenQuit))
  vim.defineEx('xit', 'x', command(exit))
}
