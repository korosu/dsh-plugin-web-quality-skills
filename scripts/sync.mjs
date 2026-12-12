#!/usr/bin/env node
// Vendors addyosmani/web-quality-skills into vendor/web-quality-skills/.
//
//   node scripts/sync.mjs                    # latest default branch
//   node scripts/sync.mjs --ref v2.0.0       # tag, branch or full commit sha
//   node scripts/sync.mjs --from ../web-quality-skills   # local checkout, no network
//   node scripts/sync.mjs --out <dir>        # write somewhere else (used by tests)
//
// The upstream project is not published to npm, so the plugin ships a pinned copy of its skills
// (skills/ + LICENSE) and records the exact upstream commit in UPSTREAM.json.
import { execFile } from 'node:child_process'
import { cp, mkdtemp, mkdir, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'

const run = promisify(execFile)
const here = dirname(fileURLToPath(import.meta.url))
const DEFAULT_REPO = 'https://github.com/addyosmani/web-quality-skills.git'

function parseArgs(argv) {
  const opts = { repo: DEFAULT_REPO, ref: null, from: null, out: resolve(here, '..', 'vendor', 'web-quality-skills') }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    const next = () => {
      const v = argv[++i]
      if (!v) throw new Error(`${a} needs a value`)
      return v
    }
    if (a === '--ref') opts.ref = next()
    else if (a === '--repo') opts.repo = next()
    else if (a === '--from') opts.from = resolve(next())
    else if (a === '--out') opts.out = resolve(next())
    else if (a === '-h' || a === '--help') opts.help = true
    else throw new Error(`unknown argument: ${a}`)
  }
  return opts
}

const git = (cwd, ...args) => run('git', args, { cwd, windowsHide: true, maxBuffer: 16 * 1024 * 1024 })

async function exists(p) {
  try { await stat(p); return true } catch { return false }
}

/** Shallow-fetch any ref (branch, tag or sha) into a temp dir. */
async function fetchUpstream(repo, ref) {
  const dir = await mkdtemp(join(tmpdir(), 'wqs-sync-'))
  await git(dir, 'init', '-q')
  await git(dir, 'remote', 'add', 'origin', repo)
  await git(dir, 'fetch', '-q', '--depth', '1', 'origin', ref ?? 'HEAD')
  await git(dir, 'checkout', '-q', 'FETCH_HEAD')
  return dir
}

async function gitInfo(dir) {
  try {
    const commit = (await git(dir, 'rev-parse', 'HEAD')).stdout.trim()
    const commitDate = (await git(dir, 'log', '-1', '--format=%cI')).stdout.trim()
    return { commit, commitDate }
  } catch {
    return { commit: null, commitDate: null }
  }
}

/** Every skill must be a folder with a SKILL.md that has name + description front matter. */
async function validateSkills(skillsDir) {
  const names = []
  for (const e of await readdir(skillsDir, { withFileTypes: true })) {
    if (!e.isDirectory()) continue
    const file = join(skillsDir, e.name, 'SKILL.md')
    if (!(await exists(file))) continue
    const text = await readFile(file, 'utf8')
    const fm = text.replace(/\r\n/g, '\n').match(/^---\n([\s\S]*?)\n---/)
    if (!fm || !/^name:\s*\S/m.test(fm[1]) || !/^description:\s*\S/m.test(fm[1])) {
      throw new Error(`${file}: missing name/description front matter`)
    }
    names.push(e.name)
  }
  if (!names.length) throw new Error(`no skills found in ${skillsDir}`)
  return names.sort()
}

async function main() {
  const opts = parseArgs(process.argv.slice(2))
  if (opts.help) {
    console.log('usage: node scripts/sync.mjs [--ref <tag|branch|sha>] [--repo <url>] [--from <local checkout>] [--out <dir>]')
    return
  }

  let src = opts.from
  let tmp = null
  if (!src) {
    console.log(`fetching ${opts.repo} @ ${opts.ref ?? 'default branch'} ...`)
    tmp = src = await fetchUpstream(opts.repo, opts.ref)
  }
  try {
    const skillsDir = join(src, 'skills')
    if (!(await exists(skillsDir))) throw new Error(`${src} has no skills/ directory`)
    // MIT requires the copyright notice to travel with the copy.
    if (!(await exists(join(src, 'LICENSE')))) throw new Error(`${src} has no LICENSE file`)
    const names = await validateSkills(skillsDir)

    let version = null
    try {
      version = JSON.parse(await readFile(join(src, '.claude-plugin', 'plugin.json'), 'utf8')).version ?? null
    } catch {}
    const { commit, commitDate } = await gitInfo(src)

    await rm(opts.out, { recursive: true, force: true })
    await mkdir(opts.out, { recursive: true })
    const skip = (p) => !/(^|[\\/])(\.git|node_modules|\.DS_Store)([\\/]|$)/.test(p)
    await cp(skillsDir, join(opts.out, 'skills'), { recursive: true, filter: skip })
    await cp(join(src, 'LICENSE'), join(opts.out, 'LICENSE'))
    await writeFile(
      join(opts.out, 'UPSTREAM.json'),
      JSON.stringify({ repo: opts.repo.replace(/\.git$/, ''), ref: opts.ref ?? 'HEAD', commit, commitDate, version, skills: names }, null, 2) + '\n',
    )
    console.log(`vendored ${names.length} skills (${names.join(', ')})`)
    console.log(`upstream version ${version ?? 'unknown'}, commit ${commit ?? 'unknown'}`)
    console.log(`-> ${opts.out}`)
  } finally {
    if (tmp) await rm(tmp, { recursive: true, force: true })
  }
}

main().catch((err) => {
  console.error(`sync failed: ${err.message}`)
  process.exit(1)
})
