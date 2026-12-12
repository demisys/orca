import type { editor } from 'monaco-editor'
import { StatusBar, VimMode } from 'monaco-vim'
import { defineVimExCommands, type VimApi } from './vim-ex-commands'

// oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: monaco-vim 0.4.4 hangs CodeMirror's Vim API on the adapter class at import; its published types omit it.
const vimApi = (VimMode as unknown as { Vim?: VimApi }).Vim
// Once per process: Ex commands live on that one Vim, and each runs in the adapter that typed it.
if (vimApi) {
  defineVimExCommands(vimApi)
}

export function attachVim(
  editor: editor.IStandaloneCodeEditor,
  status: HTMLElement,
  /** `:w` runs it; `:wq` and `:x` close the tab only when it resolves `true`. */
  save: () => unknown
): () => void {
  // The bundled initializer refocuses the editor on disposal, even from another pane.
  const bar = new StatusBar(status, editor)
  const vim = Object.assign(new VimMode(editor), { save })
  const detach = (): void => {
    vim.dispose()
    bar.toggleVisibility(false)
    bar.clear()
  }
  let pending = ''
  const showKeys = (keys: string): void => {
    pending = keys
    bar.setKeyBuffer(keys)
  }
  vim.setStatusBar(bar)
  vim.on('vim-keypress', (key: string) =>
    showKeys([':', '/', '?', '<Esc>'].includes(key) ? '' : pending + key)
  )
  vim.on('vim-command-done', () => showKeys(''))
  vim.on('vim-mode-change', bar.setMode.bind(bar))
  bar.toggleVisibility(true)
  try {
    vim.attach()
    return detach
  } catch (error) {
    detach()
    throw error
  }
}
