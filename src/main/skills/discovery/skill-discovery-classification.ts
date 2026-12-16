import { createHash } from 'node:crypto'
import type {
  DiscoveredSkill,
  SkillDiscoverySource,
  SkillLocation,
  SkillSourceKind
} from '../../../shared/skills/discovery/skills'
import type { SkillScanRoot } from './skill-discovery-sources'

export function stablePathId(pathValue: string): string {
  return createHash('sha1').update(pathValue).digest('hex').slice(0, 16)
}

// Native/WSL share classification/order; inject host-specific path arithmetic.
type SkillRelativePathApi = { relative: (from: string, to: string) => string; sep: string }

export function sourceKindForSkill(
  root: SkillScanRoot,
  skillFilePath: string,
  pathApi: SkillRelativePathApi
): SkillSourceKind {
  if (
    root.sourceKind === 'home' &&
    pathApi.relative(root.path, skillFilePath).split(pathApi.sep)[0] === '.system'
  ) {
    return 'bundled'
  }
  return root.sourceKind
}

export function sourceLabelForSkill(root: SkillScanRoot, sourceKind: SkillSourceKind): string {
  return sourceKind === 'bundled' ? `${root.label} bundled` : root.label
}

function skillLocation({ rootPath, directoryPath, skillFilePath }: SkillLocation): SkillLocation {
  return { rootPath, directoryPath, skillFilePath }
}

export function mergeSkillLocations(existing: DiscoveredSkill, skill: DiscoveredSkill): void {
  const roots = (existing.rootPaths ??= [existing.rootPath])
  for (const root of skill.rootPaths ?? [skill.rootPath]) {
    if (!roots.includes(root)) {
      roots.push(root)
    }
  }
  const locations = (existing.locations ??= [skillLocation(existing)])
  if (
    !locations.some(
      (entry) => entry.rootPath === skill.rootPath && entry.skillFilePath === skill.skillFilePath
    )
  ) {
    locations.push(skillLocation(skill))
  }
}

export function sortDiscoveredSkills(skills: DiscoveredSkill[]): DiscoveredSkill[] {
  if (skills.length < 2) {
    return skills
  }
  const compare = new Intl.Collator(undefined, { sensitivity: 'base' }).compare
  return skills.sort(
    (a, b) =>
      compare(a.name, b.name) ||
      compare(a.sourceLabel, b.sourceLabel) ||
      a.skillFilePath.localeCompare(b.skillFilePath)
  )
}

export function sortSkillDiscoverySources(sources: SkillDiscoverySource[]): SkillDiscoverySource[] {
  if (sources.length < 2) {
    return sources
  }
  const compare = new Intl.Collator(undefined, { sensitivity: 'base' }).compare
  return sources.sort((a, b) => compare(a.label, b.label))
}
