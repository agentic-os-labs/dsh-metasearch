import { PROVIDER_NAMES } from '../../providers.js'

/** Provider choices that the bundled profile adjustment understands. */
export interface ProfileRuntimeSettings {
  readonly providerOrder: readonly string[]
  readonly disabledProviders: readonly string[]
  readonly providerWeights: Readonly<Record<string, number>>
  readonly providerTimeouts: Readonly<Record<string, number>>
}

function tomlString(value: string): string {
  return JSON.stringify(value)
}

function assign(
  lines: string[],
  pattern: RegExp,
  replacement: string,
): void {
  const index = lines.findIndex(line => pattern.test(line))
  if (index !== -1) {
    lines[index] = replacement
    return
  }
  let insert = lines.length
  while (insert > 0 && lines[insert - 1]?.trim() === '') insert -= 1
  lines.splice(insert, 0, replacement)
}

function numberText(label: string, value: number): string {
  if (!Number.isFinite(value) || value <= 0) throw new Error(`metasearch profile: ${label} must be a positive number`)
  return String(value)
}

/**
 * Apply user provider ordering, enablement, weights and timeouts to the base
 * TOML overlay. The bundled overlay is controlled here, so the engine blocks
 * keep a stable shape and can be adjusted without a full TOML round trip.
 */
export function renderRuntimeProfile(base: string, settings: ProfileRuntimeSettings): string {
  const lines = base.split(/\r?\n/)
  const priorityStart = lines.findIndex(line => /^\s*engine_priority\s*=\s*\[/.test(line))
  if (priorityStart === -1) throw new Error('metasearch profile has no engine_priority setting')
  const priorityLine = lines[priorityStart] ?? ''
  const open = priorityLine.indexOf('[')
  const closingOnStart = priorityLine.indexOf(']', open + 1)
  let priorityEnd = priorityStart
  if (closingOnStart === -1) {
    priorityEnd = priorityStart + 1
    while (priorityEnd < lines.length && !lines[priorityEnd]?.includes(']')) priorityEnd += 1
    if (priorityEnd >= lines.length) throw new Error('metasearch profile has an unterminated engine_priority list')
  }
  const priorityLines = settings.providerOrder.length === 0
    ? ['engine_priority = []']
    : [
        'engine_priority = [',
        ...settings.providerOrder.map(name => `  ${tomlString(name)},`),
        ']',
      ]
  lines.splice(priorityStart, priorityEnd - priorityStart + 1, ...priorityLines)

  const disabled = new Set(settings.disabledProviders)
  interface EngineBlock {
    readonly start: number
    readonly end: number
    readonly name: string | undefined
  }
  const blocks: EngineBlock[] = []
  for (let index = 0; index < lines.length; index += 1) {
    if (!/^\s*\[\[engines\]\]\s*(?:#.*)?$/.test(lines[index] ?? '')) continue
    let end = index + 1
    while (end < lines.length && !/^\s*\[/.test(lines[end] ?? '')) end += 1
    let name: string | undefined
    for (let line = index + 1; line < end; line += 1) {
      const match = /^\s*name\s*=\s*"([^"]+)"/.exec(lines[line] ?? '')
      if (match !== null) {
        name = match[1]
        break
      }
    }
    blocks.push({ start: index, end, name })
    index = end - 1
  }

  for (const block of [...blocks].reverse()) {
    if (block.name === undefined || !PROVIDER_NAMES.has(block.name)) continue
    const blockLines = lines.slice(block.start, block.end)
    assign(blockLines, /^\s*disabled\s*=/, `disabled = ${disabled.has(block.name) ? 'true' : 'false'}`)
    if (Object.hasOwn(settings.providerWeights, block.name)) {
      assign(
        blockLines,
        /^\s*weight\s*=/,
        `weight = ${numberText(`${block.name} weight`, settings.providerWeights[block.name] as number)}`,
      )
    }
    if (Object.hasOwn(settings.providerTimeouts, block.name)) {
      assign(
        blockLines,
        /^\s*timeout\s*=/,
        `timeout = ${numberText(`${block.name} timeout`, settings.providerTimeouts[block.name] as number)}`,
      )
    }
    lines.splice(block.start, block.end - block.start, ...blockLines)
  }
  return lines.join('\n')
}
