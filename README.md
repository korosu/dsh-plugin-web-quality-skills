# dsh-plugin-web-quality-skills

[![npm](https://img.shields.io/npm/v/dsh-plugin-web-quality-skills)](https://www.npmjs.com/package/dsh-plugin-web-quality-skills)
[![test](https://github.com/korosu/dsh-plugin-web-quality-skills/actions/workflows/test.yml/badge.svg)](https://github.com/korosu/dsh-plugin-web-quality-skills/actions/workflows/test.yml)
[![license: MIT](https://img.shields.io/badge/license-MIT-yellow.svg)](LICENSE)

A [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) (`dsh`) plugin that gives the agent
Addy Osmani's [Web Quality Skills](https://github.com/addyosmani/web-quality-skills): evidence-led playbooks for
auditing and optimizing an existing site (performance, Core Web Vitals, accessibility, SEO, security and best
practices). The agent reads the playbook before it audits or fixes something, instead of improvising from training data.

This is an unofficial community plugin. It is not affiliated with Addy Osmani, Google or DeepSeek.

## Tools

| Tool | What it does |
| --- | --- |
| `web_quality_get` | Returns the full text of one or more skills or reference docs by id (comma-separated). |
| `web_quality_list` | Lists every skill with what it covers and the ids of its reference docs. |

Skill ids: `web-quality-audit`, `performance`, `core-web-vitals`, `accessibility`, `seo`, `best-practices`.
Reference docs use `skill/references/NAME`, for example `performance/references/MEASUREMENT`.

Links between skills are rewritten for tool use. `[Core Web Vitals](../core-web-vitals/SKILL.md)` in a skill reaches
the model as `Core Web Vitals (web_quality_get id="core-web-vitals")`, so it can follow the chain without a file reader.

There is no search tool: with six skills and about ten references, the ids and one-line summaries fit in the tool
description, so the model can call `web_quality_get` directly.

## Install

```sh
dsh plugin --profile web add dsh-plugin-web-quality-skills
```

Restart `dsh` afterwards. Replace `web` with the name of your profile. Check that the plugin is registered:

```sh
dsh plugin --profile web list
```

### Install from a local checkout

```sh
npm pack     # in a checkout of this repo
dsh plugin --profile web add ./dsh-plugin-web-quality-skills-<version>.tgz
```

## Usage

Nothing to configure. Ask for an audit or a fix and the agent should call `web_quality_get` first:
"Audit this site", "Why is my LCP slow?", "Do an accessibility review of the checkout page", "Improve SEO of the landing page".

If your model skips the tools, add a line to your project's `AGENTS.md`:

```
Before auditing or optimizing a web page (performance, Core Web Vitals, accessibility, SEO, security), call web_quality_get.
```

### Together with dsh-plugin-modern-web-guidance

The two plugins are complementary and use different tool names, so they do not collide.

- `modern_web_*` (Chrome's Modern Web Guidance) decides **which modern API to write**. Use it when building UI.
- `web_quality_*` (this plugin) decides **how to audit and verify** a page. Use it before and after changes.

Both mention performance and accessibility, so for a task like "fix LCP" a model may reasonably call both. If you want a
strict split, put this in `AGENTS.md`: *write new UI with modern_web_*, audit and review with web_quality_*.*

### Chrome DevTools MCP

The skills prefer live evidence: a browser performance trace and a Lighthouse audit, and name the Chrome DevTools MCP
tools for that (`performance_start_trace`, `lighthouse_audit`, `take_snapshot`). This plugin does not provide those
tools. Without them the skills fall back to Lighthouse CLI, PageSpeed Insights and source inspection, and the tool
description tells the model to label such findings as source-level hypotheses rather than measurements. For the full
workflow, connect a Chrome DevTools MCP server to your profile.

`web-quality-audit` also ships `scripts/analyze.sh`, a read-only static HTML checker. The plugin does not run it; the
skill text ends with the script's absolute path so the agent can run it with its own shell tool (needs `bash` and `jq`).

## Updating

The upstream repository (addyosmani/web-quality-skills) has no npm package, so this plugin ships a pinned copy of
its skills in `vendor/web-quality-skills/`. The exact upstream commit is recorded in `vendor/web-quality-skills/UPSTREAM.json`
and shown by `web_quality_list`.

To get newer skills, update this plugin to a newer version (remove and add it again if your `dsh` has no update
command) and restart `dsh`.

Want upstream's latest right now, without waiting for a release? Point the plugin at your own checkout:

```sh
git clone https://github.com/addyosmani/web-quality-skills ~/web-quality-skills
export WEB_QUALITY_SKILLS_DIR=~/web-quality-skills     # the repo root or its skills/ folder
```

`git pull` in that folder and restart `dsh` to pick up changes. Unset the variable to go back to the bundled copy.

## Disable or remove

Disable without uninstalling by adding this to your profile's `cordis.patch.yml`:

```yaml
- id: web-quality-skills
  disabled: true
```

Remove it completely:

```sh
dsh plugin --profile web remove dsh-plugin-web-quality-skills
```

## Development

```sh
git clone https://github.com/korosu/dsh-plugin-web-quality-skills
cd dsh-plugin-web-quality-skills
npm install --legacy-peer-deps
npm test
```

`npm test` checks the skill catalog, id handling, link rewriting, the env override and the sync script without `dsh`.
To also check tool registration against the real `defineTool`:

```sh
npm install --no-save @deepseek-ai/dsh-tools@0.3.0-rc.1
npm test
```

### Updating the bundled skills

```sh
npm run sync                              # latest upstream default branch
node scripts/sync.mjs --ref <tag|sha>     # a specific upstream tag, branch or commit
node scripts/sync.mjs --from ../web-quality-skills    # a local checkout, no network
npm test
```

If the test fails, upstream changed its layout (renamed a skill, moved references) and `lib/skills.js` or the test's
expected skill list needs a fix. Otherwise bump the version in `package.json` and publish a new release.
A weekly workflow (`.github/workflows/sync-upstream.yml`) opens a pull request when upstream changes.

## License

MIT. The bundled skills are Copyright (c) 2026 Addy Osmani, also MIT. His license text is kept in
`vendor/web-quality-skills/LICENSE`.