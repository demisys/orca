import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { nativeChatSkillsForAgent } from '../../../shared/native-chat/input/commands/native-chat-skill-visibility'
import { discoverSkills } from './skill-native-discovery'

let dir: string

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'orca-freehand-skills-'))
})

afterEach(async () => {
  await rm(dir, { recursive: true, force: true })
})

it('keeps every direct FreeHand alias regardless of which link the walk encounters first', async () => {
  const root = join(dir, '.freehand', 'skills')
  const target = join(dir, 'library')
  await mkdir(target)
  await writeFile(join(target, 'SKILL.md'), '# Other title')
  await mkdir(join(root, 'aaa'), { recursive: true })
  await symlink(target, join(root, 'aaa', 'nested'), 'junction')
  await symlink(target, join(root, 'first'), 'junction')
  await symlink(target, join(root, 'second'), 'junction')
  const result = await discoverSkills({ cwd: dir, sourceKinds: ['repo'] })
  const skills = nativeChatSkillsForAgent('freehand', result)
  expect(skills.map((skill) => [skill.name, skill.skillFilePath]).sort()).toEqual([
    ['first', join(root, 'first', 'SKILL.md')],
    ['second', join(root, 'second', 'SKILL.md')]
  ])
})

it.each([
  { header: 'name : review # owner', yamlName: 'review', freehandNames: [] },
  { header: 'name:\n\n  review # owner', yamlName: 'review', freehandNames: [] },
  { header: '  name : review # owner', yamlName: 'fallback', freehandNames: [] },
  { header: '  name : "Verify-Fix"', yamlName: 'fallback', freehandNames: ['verify-fix'] }
])(
  'reads $header literally for FreeHand without changing YAML discovery',
  async ({ header, yamlName, freehandNames }) => {
    const folder = join(dir, '.agents', 'skills', 'fallback')
    await mkdir(folder, { recursive: true })
    await writeFile(join(folder, 'SKILL.md'), `---\n${header}\n---\n`)
    const result = await discoverSkills({ cwd: dir, sourceKinds: ['repo'] })
    expect(nativeChatSkillsForAgent('codex', result).map((skill) => skill.name)).toEqual([yamlName])
    expect(nativeChatSkillsForAgent('freehand', result).map((skill) => skill.name)).toEqual(
      freehandNames
    )
  }
)
