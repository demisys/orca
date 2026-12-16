import { relativePathInsideRoot } from '../../../file-access/cross-platform-path'
import { freehandSkillCommandName } from '../../../skills/discovery/freehand-skill-name'
import type { DiscoveredSkill, SkillDiscoverySource } from '../../../skills/discovery/skills'
import { readsSkillSource, type NativeChatAgentProfile } from './native-chat-agent-profiles'

export function freehandSkillLocations(
  profile: NativeChatAgentProfile,
  skill: DiscoveredSkill,
  sources: readonly SkillDiscoverySource[]
): DiscoveredSkill[] {
  if (skill.freehandName === null) {
    return []
  }
  const skills: DiscoveredSkill[] = []
  for (const location of skill.locations ?? [skill]) {
    const source = sources.find(
      (entry) => entry.path === location.rootPath && readsSkillSource(profile, entry, skill)
    )
    if (!source) {
      continue
    }
    // FreeHand checks one folder below each root, including symlinks.
    const folder = relativePathInsideRoot(location.rootPath, location.directoryPath)
    if (!folder || folder.includes('/')) {
      continue
    }
    const name = freehandSkillCommandName(skill.freehandName ?? folder)
    if (!name) {
      continue
    }
    skills.push({
      ...skill,
      rootPath: location.rootPath,
      directoryPath: location.directoryPath,
      skillFilePath: location.skillFilePath,
      name,
      description: skill.inferredDescription ? null : skill.description,
      sourceKind: source.sourceKind,
      sourceLabel: source.label
    })
  }
  return skills
}
