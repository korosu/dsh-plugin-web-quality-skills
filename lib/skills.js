// Reads the bundled copy of addyosmani/web-quality-skills and serves it as plain text.
// No dependency on dsh, so it can be tested on its own (npm test).
//
// Where the skills come from, in order:
//   1. $WEB_QUALITY_SKILLS_DIR  - your own checkout of the upstream repo (or its skills/ folder)
//   2. vendor/web-quality-skills - the pinned copy shipped in this package (see scripts/sync.mjs)
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { dirname, join, posix, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
export const BUNDLED_ROOT = resolve(here, '..', 'vendor', 'web-quality-skills')

const catalogs = new Map()

/** Folder that holds the skill directories, honouring the env override. */
export function resolveSkillsDir(root) {
  const override = root ?? process.env.WEB_QUALITY_SKILLS_DIR
  if (!override) return join(BUNDLED_ROOT, 'skills')
  const dir = resolve(override)
  const nested = join(dir, 'skills')
  const skillsDir = existsSync(nested) ? nested : dir
  if (!existsSync(skillsDir)) {
    throw new Error(`WEB_QUALITY_SKILLS_DIR points to a missing folder: ${dir}`)
  }
  return skillsDir
}

function splitFrontMatter(text) {
  const t = text.replace(/\r\n/g, '\n')
  const m = t.match(/^---\n([\s\S]*?)\n---\n?/)
  return m ? { meta: m[1], body: t.slice(m[0].length) } : { meta: '', body: t }
}

function metaValue(meta, key) {
  const m = meta.match(new RegExp(`^${key}:\\s*(.+)$`, 'm'))
  return m ? m[1].trim().replace(/^["']|["']$/g, '') : ''
}

/** Scan the skills folder once and index every skill and reference document. */
export function loadCatalog(root) {
  const skillsDir = resolveSkillsDir(root)
  const cached = catalogs.get(skillsDir)
  if (cached) return cached

  const skills = []
  const docs = new Map() // lower-case id -> { id, file, kind, skill }
  for (const e of readdirSync(skillsDir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    if (!e.isDirectory()) continue
    const dir = join(skillsDir, e.name)
    const skillFile = join(dir, 'SKILL.md')
    if (!existsSync(skillFile)) continue

    const { meta } = splitFrontMatter(readFileSync(skillFile, 'utf8'))
    const skill = {
      id: e.name,
      name: metaValue(meta, 'name') || e.name,
      description: metaValue(meta, 'description'),
      version: (meta.match(/^\s+version:\s*"?([^"\n]+)"?/m) ?? [])[1]?.trim() ?? '',
      dir,
      references: [],
      scripts: [],
    }
    docs.set(skill.id.toLowerCase(), { id: skill.id, file: skillFile, kind: 'skill', skill: skill.id })

    const refDir = join(dir, 'references')
    if (existsSync(refDir)) {
      for (const f of readdirSync(refDir).filter((n) => n.toLowerCase().endsWith('.md')).sort()) {
        const id = `${skill.id}/references/${f.replace(/\.md$/i, '')}`
        skill.references.push(id)
        docs.set(id.toLowerCase(), { id, file: join(refDir, f), kind: 'reference', skill: skill.id })
      }
    }
    const scriptDir = join(dir, 'scripts')
    if (existsSync(scriptDir)) skill.scripts = readdirSync(scriptDir).sort().map((n) => join(scriptDir, n))
    skills.push(skill)
  }
  if (!skills.length) throw new Error(`no skills found in ${skillsDir}`)

  let upstream = null
  try {
    upstream = JSON.parse(readFileSync(join(dirname(skillsDir), 'UPSTREAM.json'), 'utf8'))
  } catch {}

  const catalog = { skillsDir, skills, docs, upstream }
  catalogs.set(skillsDir, catalog)
  return catalog
}

/** Turn whatever the model typed into a catalog key: "Skills/SEO/SKILL.md#x" -> "seo". */
function normalizeId(raw) {
  return String(raw)
    .trim()
    .replace(/^[`"']+|[`"']+$/g, '')
    .replace(/\\/g, '/')
    .replace(/#.*$/, '')
    .replace(/^\.?\/?(vendor\/web-quality-skills\/)?skills\//i, '')
    .replace(/\/skill(\.md)?$/i, '')
    .replace(/\.md$/i, '')
    .replace(/\/+$/, '')
    .toLowerCase()
}

export function splitIds(ids) {
  return String(ids)
    .split(/[,\n]/)
    .map((s) => s.trim())
    .filter(Boolean)
}

/** First sentence of an upstream description, e.g. "Optimize Core Web Vitals (LCP, INP, CLS) ...". */
export function shortDescription(description) {
  const cut = description.split(/\.\s+Use when/i)[0]
  return cut.replace(/\.$/, '')
}

/**
 * Rewrite relative markdown links into instructions the model can follow with this plugin's tool:
 * [text](../performance/SKILL.md) -> text (web_quality_get id="performance").
 * Links inside fenced code blocks, external links and same-file anchors are left alone.
 */
function rewriteLinks(body, fromDoc, catalog) {
  const fromRel = posix.relative(
    catalog.skillsDir.replace(/\\/g, '/'),
    fromDoc.file.replace(/\\/g, '/'),
  )
  let fenced = false
  return body
    .split('\n')
    .map((line) => {
      if (/^\s*(```|~~~)/.test(line)) {
        fenced = !fenced
        return line
      }
      if (fenced) return line
      return line.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (whole, text, target) => {
        if (/^[a-z][a-z0-9+.-]*:/i.test(target) || target.startsWith('#')) return whole
        const [path, frag] = target.split('#')
        const resolved = posix.normalize(posix.join(posix.dirname(fromRel), path))
        if (resolved.startsWith('..')) return whole
        const doc = catalog.docs.get(normalizeId(resolved))
        if (!doc) return whole
        const section = frag ? `, section "#${frag}"` : ''
        return `${text} (web_quality_get id="${doc.id}"${section})`
      })
    })
    .join('\n')
}

function render(doc, catalog) {
  const { body } = splitFrontMatter(readFileSync(doc.file, 'utf8'))
  const skill = catalog.skills.find((s) => s.id === doc.skill)
  const version = skill?.version ? ` v${skill.version}` : ''
  let out = `<!-- web-quality-skills: ${doc.id}${version} (addyosmani/web-quality-skills, MIT) -->\n\n`
  out += rewriteLinks(body, doc, catalog).trim() + '\n'
  if (doc.kind === 'skill' && skill?.scripts.length) {
    out +=
      '\n---\n' +
      'Bundled helper script(s) for this skill (read-only; run them with your shell tool, they need bash and jq):\n' +
      skill.scripts.map((p) => `- ${p}`).join('\n') +
      '\n'
  }
  return out
}

/** Full text of one or more skills / reference docs. Throws with the valid ids on a miss. */
export function getDocs(ids, root) {
  const catalog = loadCatalog(root)
  const wanted = splitIds(ids)
  if (!wanted.length) throw new Error('ids is empty. ' + validIdsHint(catalog))

  const unknown = []
  const seen = new Set()
  const found = []
  for (const raw of wanted) {
    const doc = catalog.docs.get(normalizeId(raw))
    if (!doc) {
      unknown.push(raw)
      continue
    }
    if (seen.has(doc.id)) continue
    seen.add(doc.id)
    found.push(doc)
  }
  if (unknown.length) {
    throw new Error(`Unknown id(s): ${unknown.join(', ')}. ${validIdsHint(catalog)}`)
  }
  return found.map((d) => render(d, catalog)).join('\n\n======\n\n')
}

function validIdsHint(catalog) {
  const ids = [...catalog.docs.values()].map((d) => d.id)
  return `Valid ids: ${ids.join(', ')}.`
}

/** Short menu of everything available. */
export function listText(root) {
  const { skills, upstream } = loadCatalog(root)
  const src = process.env.WEB_QUALITY_SKILLS_DIR
    ? `local checkout (${process.env.WEB_QUALITY_SKILLS_DIR})`
    : upstream
      ? `bundled copy, upstream v${upstream.version ?? '?'} @ ${String(upstream.commit ?? '').slice(0, 7) || 'unknown'}`
      : 'bundled copy'
  const lines = [`Web Quality Skills (addyosmani/web-quality-skills) - ${src}`, '', 'Call web_quality_get with an id:', '']
  for (const s of skills) {
    lines.push(`- ${s.id}: ${s.description}`)
    if (s.references.length) lines.push(`    references: ${s.references.join(', ')}`)
    if (s.scripts.length) lines.push(`    scripts: ${s.scripts.join(', ')}`)
  }
  return lines.join('\n')
}

/** "id (what it covers)" fragments used to build the tool description. */
export function skillHints(root) {
  return loadCatalog(root).skills.map((s) => `${s.id} (${shortDescription(s.description)})`)
}
