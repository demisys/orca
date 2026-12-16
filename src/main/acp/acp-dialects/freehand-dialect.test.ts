import { expect, it } from 'vitest'
import { acpSessionSlashCommand } from '../options/acp-session-slash-command'
import { FREEHAND_ACP_DIALECT } from './freehand-dialect'

it('uses the FreeHand winner, not matching command text, and keeps its source out of the send path', () => {
  const row = { name: 'review', description: 'Review code' }
  const command = (source: unknown) =>
    acpSessionSlashCommand(
      { ...row, _meta: { 'freehand/command': source } },
      FREEHAND_ACP_DIALECT,
      false
    )
  expect(
    command({ kind: 'skill', scope: 'personal', path: '/home/u/skills/review/SKILL.md' })
  ).toEqual({
    name: 'review',
    description: 'Review code',
    kind: 'skill',
    skillSource: { sourceKind: 'home', skillFilePath: '/home/u/skills/review/SKILL.md' }
  })
  expect(command(undefined)).toEqual({ ...row, kind: 'command' })
  expect(command({ kind: 'file' })).toEqual({ ...row, kind: 'command' })
  expect(command({ kind: 'builtin' })).toEqual({ ...row, kind: 'command', builtin: true })
})
