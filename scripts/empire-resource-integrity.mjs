import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { extname } from 'node:path'

const unity = 'apps/buklod-empire-unity/'
const assets = unity + 'Assets/'
const tracked = new Set(execFileSync('git', ['ls-files', '-z', '--', assets], { encoding: 'utf8' }).split('\0').filter(Boolean))
const resources = new Map()
const faults = []
const guids = new Map()
const read = path => readFileSync(path, 'utf8')
const optional = new Set(['EmpireContentUpdater.cs:EmpireContentTrust'])
const required = ['EmpireDisplay', 'EmpireHud', 'EmpireConfirmedImpact', 'EmpireRelicDrop', 'EmpireVillageAlert']

for (const path of tracked) {
  const anchor = path.lastIndexOf('/Resources/')
  if (anchor < 0 || path.endsWith('.meta')) continue
  const key = path.slice(anchor + '/Resources/'.length, -extname(path).length || undefined)
  if (resources.has(key)) faults.push(`Duplicate resource key: ${key}`)
  resources.set(key, path)
  let folder = path.slice(0, path.lastIndexOf('/'))
  const root = path.slice(0, anchor + '/Resources'.length)
  for (const candidate of [path, ...folders()]) {
    const meta = candidate + '.meta'
    if (!tracked.has(meta)) { faults.push(`Missing tracked meta: ${meta}`); continue }
    const guid = /^guid:\s+([a-f0-9]{32})\s*$/m.exec(read(meta))?.[1]
    if (!guid) { faults.push(`Invalid Unity GUID: ${meta}`); continue }
    if (guids.has(guid) && guids.get(guid) !== meta) faults.push(`Duplicate Unity GUID: ${meta}`)
    guids.set(guid, meta)
  }
  function* folders() {
    while (folder.length >= root.length) {
      yield folder
      folder = folder.slice(0, folder.lastIndexOf('/'))
    }
  }
}

for (const path of tracked) {
  if (!path.startsWith(assets + 'Scripts/') || !path.endsWith('.cs')) continue
  const source = read(path)
  for (const [, key] of source.matchAll(/\bResources\s*\.\s*Load(?:\s*<[^>\r\n]+>)?\s*\(\s*"([^"\r\n]+)"\s*\)/g)) {
    if (!resources.has(key) && !optional.has(path.split('/').at(-1) + ':' + key))
      faults.push(`Missing Resources.Load target "${key}": ${path}`)
  }
}
for (const key of required) {
  if (!resources.has(key)) faults.push(`Missing required resource: ${key}`)
}
for (const key of ['EmpireRelicDrop', 'EmpireVillageAlert']) {
  const path = resources.get(key)
  if (!path || !tracked.has(path + '.meta')) continue
  const override = /Android:\r?\n((?: {6,}[^\r\n]*\r?\n?)*)/.exec(read(path + '.meta'))?.[1] ?? ''
  if (!/^\s+loadType:\s+0\s*$/m.test(override) || !/^\s+compressionFormat:\s+1\s*$/m.test(override))
    faults.push(`Expected Android Vorbis and Decompress On Load: ${path}`)
}
if (faults.length) {
  for (const fault of faults) console.error(fault)
  process.exitCode = 1
} else {
  console.log(`Empire resource source gate passed (${resources.size} assets, ${guids.size} GUIDs).`)
}
