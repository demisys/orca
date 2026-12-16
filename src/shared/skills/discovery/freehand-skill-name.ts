// FreeHand reads 8,000 characters in text mode, counting CRLF and each Unicode code point once.
const SKILL_PREFIX = /^(?:\r\n|.){0,8000}/su
// oxlint-disable-next-line no-control-regex -- Match Python str.splitlines().
const LINE_BREAK = /\r\n|[\n\r\v\f\u001c-\u001e\u0085\u2028\u2029]/u

// oxlint-disable-next-line no-control-regex -- Python str.strip() keeps the BOM and removes U+001C-U+001F.
const WHITESPACE = /[\p{White_Space}\u001c-\u001f]/u
const QUOTE = /["']/

function strip(text: string, characters = WHITESPACE): string {
  let start = 0
  let end = text.length
  while (start < end && characters.test(text[start])) {
    start++
  }
  while (end > start && characters.test(text[end - 1])) {
    end--
  }
  return text.slice(start, end)
}

export function freehandSkillCommandName(value: string): string | null {
  const name = value.toLowerCase()
  return name !== 'compact' && /^[a-z0-9][a-z0-9_-]{0,39}$/.test(name) ? name : null
}

// Mirror session.front_matter before YAML processing can discard comments or decode escapes.
export function declaredFreehandSkillName(markdown: string): string | null | undefined {
  const lines = SKILL_PREFIX.exec(markdown)![0].split(LINE_BREAK)
  if (strip(lines[0]) !== '---') {
    return undefined
  }
  let key = ''
  let nameParts: string[] = []
  for (let i = 1; i < lines.length; i++) {
    const line = lines[i]
    const trimmed = strip(line)
    if (trimmed === '---') {
      break
    }
    if (key && (line.startsWith(' ') || line.startsWith('\t'))) {
      if (key === 'name') {
        nameParts.push(trimmed)
      }
      continue
    }
    const colon = trimmed.indexOf(':')
    if (colon <= 0 || trimmed.startsWith('#')) {
      continue
    }
    key = strip(trimmed.slice(0, colon))
    if (key === 'name') {
      const value = strip(trimmed.slice(colon + 1))
      nameParts = [/^[>|]-?$/.test(value) ? '' : strip(value, QUOTE)]
    }
  }
  const name = nameParts.length > 1 ? strip(nameParts.join(' ')) : nameParts[0]
  return name ? freehandSkillCommandName(name) : undefined
}
