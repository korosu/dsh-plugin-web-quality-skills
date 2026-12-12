// Quick check without dsh: npm test
// The tool-registration part runs only if @deepseek-ai/dsh-tools (with its peers) can be imported:
//   npm install --no-save @deepseek-ai/dsh-tools@0.3.0-rc.1 && npm test
import assert from 'node:assert/strict'
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { execFile } from 'node:child_process'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { BUNDLED_ROOT, getDocs, listText, loadCatalog, skillHints } from '../lib/skills.js'

const run = promisify(execFile)
const CORE = ['accessibility', 'best-practices', 'core-web-vitals', 'performance', 'seo', 'web-quality-audit']

// --- catalog ---------------------------------------------------------------
const cat = loadCatalog()
const ids = cat.skills.map((s) => s.id)
for (const id of CORE) assert.ok(ids.includes(id), `skill missing: ${id}`)
for (const s of cat.skills) assert.ok(s.description.length > 20, `${s.id}: empty description`)
console.log('catalog ->', ids.length, 'skills,', cat.docs.size, 'docs')

const list = listText()
for (const id of CORE) assert.ok(list.includes(`- ${id}:`), `list lacks ${id}`)
assert.match(list, /upstream v\d/, 'list should show the upstream version')
assert.equal(skillHints().length, ids.length)

// --- get: content, front matter, links ---------------------------------------
const perf = getDocs('performance')
assert.ok(perf.length > 2000, 'performance skill too short')
assert.ok(!/^---\s*$/m.test(perf.split('\n').slice(0, 3).join('\n')), 'front matter leaked')
assert.match(perf, /^<!-- web-quality-skills: performance v2/, 'missing header')

const outsideFences = (text) => {
  let fenced = false
  return text.split('\n').filter((l) => {
    if (/^\s*(```|~~~)/.test(l)) { fenced = !fenced; return false }
    return !fenced
  }).join('\n')
}
for (const id of [...cat.docs.values()].map((d) => d.id)) {
  const text = outsideFences(getDocs(id))
  assert.ok(!/\]\((\.\.\/|references\/)/.test(text), `${id}: relative link left unrewritten`)
}
assert.match(getDocs('web-quality-audit'), /web_quality_get id="performance"/, 'cross-skill link not rewritten')
assert.match(getDocs('performance'), /web_quality_get id="performance\/references\/MEASUREMENT"/, 'reference link not rewritten')
assert.match(getDocs('accessibility'), /section "#modal-focus-trap"/, 'anchor not kept')
console.log('get -> links rewritten in', cat.docs.size, 'docs')

// --- get: id handling ---------------------------------------------------------
const two = getDocs('core-web-vitals, performance/references/MEASUREMENT')
assert.ok(two.includes('======') && two.includes('core-web-vitals') && two.includes('MEASUREMENT'))
assert.equal(getDocs('seo,seo,SEO.md').split('======').length, 1, 'duplicates should collapse')
for (const alias of ['Performance/SKILL.md', 'skills/performance', '`performance`', 'performance#lcp']) {
  assert.equal(getDocs(alias), getDocs('performance'), `alias failed: ${alias}`)
}
assert.equal(getDocs('seo/references/structured-data.md#x'), getDocs('seo/references/STRUCTURED-DATA'))

for (const bad of ['nope', '../../package.json', '/etc/passwd', 'performance/../../LICENSE', '']) {
  assert.throws(() => getDocs(bad), /Valid ids:|Unknown id/, `should reject: ${JSON.stringify(bad)}`)
}
console.log('get -> aliases ok, bad ids rejected')

// --- helper script footer -----------------------------------------------------
const audit = getDocs('web-quality-audit')
const script = audit.match(/^- (.+analyze\.sh)$/m)?.[1]
assert.ok(script && existsSync(script), 'analyze.sh footer path missing or wrong')

// --- local override via WEB_QUALITY_SKILLS_DIR ----------------------------------
const tmp = await mkdtemp(join(tmpdir(), 'wqs-test-'))
try {
  await cp(join(BUNDLED_ROOT, 'skills'), join(tmp, 'skills'), { recursive: true })
  const f = join(tmp, 'skills', 'seo', 'SKILL.md')
  await writeFile(f, (await readFile(f, 'utf8')) + '\nLOCAL-OVERRIDE-MARKER\n')
  process.env.WEB_QUALITY_SKILLS_DIR = tmp
  assert.match(getDocs('seo'), /LOCAL-OVERRIDE-MARKER/, 'env override ignored')
  assert.match(listText(), /local checkout/)
  process.env.WEB_QUALITY_SKILLS_DIR = join(tmp, 'does-not-exist')
  assert.throws(() => getDocs('seo'), /missing folder/)
  delete process.env.WEB_QUALITY_SKILLS_DIR
  assert.ok(!/LOCAL-OVERRIDE-MARKER/.test(getDocs('seo')), 'override leaked after unset')

  // --- sync script against a tiny fake upstream --------------------------------
  const fake = join(tmp, 'fake-upstream')
  await cp(join(BUNDLED_ROOT, 'skills', 'seo'), join(fake, 'skills', 'seo'), { recursive: true })
  await cp(join(BUNDLED_ROOT, 'LICENSE'), join(fake, 'LICENSE'))
  const out = join(tmp, 'synced')
  await run(process.execPath, ['scripts/sync.mjs', '--from', fake, '--out', out])
  const up = JSON.parse(await readFile(join(out, 'UPSTREAM.json'), 'utf8'))
  assert.deepEqual(up.skills, ['seo'])
  assert.ok(existsSync(join(out, 'skills', 'seo', 'SKILL.md')) && existsSync(join(out, 'LICENSE')))
  await assert.rejects(run(process.execPath, ['scripts/sync.mjs', '--from', join(tmp, 'nothing'), '--out', out]), /sync failed/)
  console.log('sync -> ok (fake upstream accepted, missing source rejected)')
} finally {
  delete process.env.WEB_QUALITY_SKILLS_DIR
  await rm(tmp, { recursive: true, force: true })
}

// --- tool registration with the real defineTool -------------------------------
let plugin
try {
  plugin = await import('../lib/index.js')
} catch (err) {
  if (err.code !== 'ERR_MODULE_NOT_FOUND') throw err
  console.log('tools -> SKIPPED (install @deepseek-ai/dsh-tools to run this part)')
}
if (plugin) {
  const tools = new Map()
  plugin.apply({ tools: { register: (t) => tools.set(t.name, t) } })
  assert.deepEqual([...tools.keys()].sort(), ['web_quality_get', 'web_quality_list'])
  assert.equal(plugin.name, 'web-quality-skills')
  const get = tools.get('web_quality_get')
  for (const id of CORE) assert.ok(get.description.includes(id), `description lacks ${id}`)
  assert.ok(get.host === 'independent' && tools.get('web_quality_list').host === 'independent')
  assert.equal(await get.execute({ ids: 'seo' }, {}), getDocs('seo'))
  assert.equal(await tools.get('web_quality_list').execute({}, {}), listText())
  assert.deepEqual(get.output.render({}, 'x'), [{ type: 'text', text: 'x' }])
  await assert.rejects(get.execute({ ids: 'nope' }, {}), /Valid ids/)
  console.log('tools ->', [...tools.keys()].join(', '))
}
console.log('OK')
