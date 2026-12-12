import { defineTool } from '@deepseek-ai/dsh-tools'
import { getDocs, listText, skillHints } from './skills.js'

export const name = 'web-quality-skills'
export const inject = ['tools']

const asText = {
  schema: { type: 'string' },
  render: (_args, value) => [{ type: 'text', text: value }],
}

export function apply(ctx) {
  // Fails loudly at load time if the bundled skills (or WEB_QUALITY_SKILLS_DIR) are unusable.
  const hints = skillHints().join('; ')

  ctx.tools.register(defineTool({
    name: 'web_quality_get',
    description:
      'Fetch Web Quality Skills (Addy Osmani): evidence-led playbooks for AUDITING and OPTIMIZING an existing ' +
      'web page or project. Call it BEFORE you audit or fix performance, Core Web Vitals (LCP/INP/CLS), ' +
      'accessibility (WCAG 2.2), SEO or security/best practices, e.g. "audit my site", "fix LCP", "a11y audit", ' +
      '"improve SEO", "check web quality". Skills: ' + hints + '. ' +
      'Pass one id or several comma-separated; deeper reference docs use "skill/references/NAME" ' +
      '(listed by web_quality_list and linked inside skill text as web_quality_get id="..."). ' +
      'Not for writing new UI from scratch: if modern_web_search / modern_web_retrieve exist, use those for that. ' +
      'The skills mention Chrome DevTools MCP tools (performance_start_trace, lighthouse_audit, take_snapshot); ' +
      'if this session has no such tools, follow the fallback route the skill gives and label findings as ' +
      'source-level hypotheses, not measurements.',
    parameters: {
      ids: {
        type: 'string',
        required: true,
        description: 'Skill id or comma-separated ids, e.g. "performance" or "core-web-vitals,performance/references/MEASUREMENT"',
      },
    },
    host: 'independent',
    output: asText,
    async execute(args) {
      return getDocs(args.ids)
    },
  }))

  ctx.tools.register(defineTool({
    name: 'web_quality_list',
    description:
      'List the bundled Web Quality Skills with what each covers and the ids of their reference docs. ' +
      'Use when unsure which skill fits, or before a broad site-quality review.',
    parameters: {},
    host: 'independent',
    output: asText,
    async execute() {
      return listText()
    },
  }))
}
