export const meta = {
  name: 'parallel-review',
  description: 'brief2app phase review: QA, code review and security review of a phase branch in parallel',
  whenToUse: 'Called by /brief2app:build after integration. Args: {runDir, phase, base, branch}',
  phases: [{ title: 'Review', detail: 'QA + code reviewer + security reviewer' }],
}

const { runDir, phase: ph, base, branch } = args || {}
if (!runDir || !ph || !branch) throw new Error('parallel-review needs args.runDir, args.phase, args.branch')
const RESULT = {
  type: 'object',
  required: ['status', 'outputs', 'summary'],
  properties: {
    status: { enum: ['done', 'blocked', 'failed'] },
    outputs: { type: 'array', items: { type: 'string' } },
    summary: { type: 'string' },
    questions: { type: 'array', items: { type: 'object' } },
  },
}
const ctx = `Run directory: ${runDir}\nPhase: ${ph}\nPhase branch: ${branch}\nBase: ${base || 'main'}\n` +
  `Plan: ${runDir}/artifacts/plan.json\nArchitecture: ${runDir}/artifacts/architecture.json\n` +
  `Requirements: ${runDir}/artifacts/requirements.json\nEffective config: ${runDir}/effective-config.json\n`

phase('Review')
const [qa, code, security] = await parallel([
  () => agent(`${ctx}Verify the phase. Write ${runDir}/artifacts/phase-${ph}/qa-report.json.`, { agentType: 'brief2app:delivery:qa', label: 'qa', phase: 'Review', schema: RESULT }),
  () => agent(`${ctx}Review the diff. Write ${runDir}/artifacts/phase-${ph}/review-findings-code-reviewer.json.`, { agentType: 'brief2app:review:code-reviewer', label: 'code-review', phase: 'Review', schema: RESULT }),
  () => agent(`${ctx}Mode: phase review. Write ${runDir}/artifacts/phase-${ph}/review-findings-security-reviewer.json.`, { agentType: 'brief2app:review:security-reviewer', label: 'security-review', phase: 'Review', schema: RESULT }),
])
return { qa, code, security }
