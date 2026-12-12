import { readFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { isPlainObject } from '../agent-hooks/installation/configuration/hooks-json-read'
import { getFreehandHomeDir } from './workspace-trust'

/** The servers under `mcp_servers` in Freehand's `config.json`, as Freehand lists them. */
export async function readFreehandOwnMcpServerNames(
  env: Readonly<Record<string, string | undefined>>
): Promise<string[]> {
  let config: unknown
  try {
    const home = env.HOME ?? env.USERPROFILE ?? homedir()
    // Strict JSON, as Freehand reads it: a file it cannot parse gives it no servers of its own.
    config = JSON.parse(await readFile(join(getFreehandHomeDir(env, home), 'config.json'), 'utf8'))
  } catch {
    return []
  }
  const servers = isPlainObject(config) ? config.mcp_servers : undefined
  return isPlainObject(servers)
    ? Object.entries(servers).flatMap(([name, spec]) =>
        isPlainObject(spec) && (pythonTruthy(spec.command) || pythonTruthy(spec.url)) ? [name] : []
      )
    : []
}

/** Freehand's filter is Python's: an empty list or object is no command or address. */
function pythonTruthy(value: unknown): boolean {
  if (Array.isArray(value)) {
    return value.length > 0
  }
  return isPlainObject(value) ? Object.keys(value).length > 0 : Boolean(value)
}
