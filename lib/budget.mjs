// Token/cost ledger and budget checks.
import path from 'node:path';
import { appendJsonl, readJsonl } from './fsutil.mjs';
import { validate } from './validate.mjs';

// USD per 1M tokens, first-party API list prices (cached 2026-11-03).
// Override with B2A_PRICES_JSON='{"model":{"in":x,"out":y}}'.
export const PRICES = {
  'claude-fable-5-2': { in: 8, out: 40 },
  'claude-opus-5-5': { in: 4, out: 20 },
  'claude-sonnet-5-5': { in: 2, out: 10 },
  'claude-haiku-5-5': { in: 0.1, out: 0.5 },
};
export const ALIASES = { fable: 'claude-fable-5-2', opus: 'claude-opus-5-5', sonnet: 'claude-sonnet-5-5', haiku: 'claude-haiku-5-5' };
export const WARN_RATIO = 0.8;

function prices() {
  if (!process.env.B2A_PRICES_JSON) return PRICES;
  try {
    return { ...PRICES, ...JSON.parse(process.env.B2A_PRICES_JSON) };
  } catch (err) {
    throw new Error(`B2A_PRICES_JSON is not valid JSON: ${err.message}`, { cause: err });
  }
}

/** Cache writes bill at 1.25x input, cache reads at 0.1x input. */
export function estimateUsd(model, inputTokens, outputTokens, { cacheReadTokens = 0, cacheWriteTokens = 0 } = {}) {
  const id = ALIASES[model] || String(model).replace(/\[.*\]$/, '');
  const table = prices();
  // Unknown model: price as the most expensive known model so budgets stay conservative.
  const p = table[id] || Object.values(table).reduce((a, b) => (b.out > a.out ? b : a));
  return ((inputTokens + 1.25 * cacheWriteTokens + 0.1 * cacheReadTokens) * p.in + outputTokens * p.out) / 1e6;
}

export const ledgerPath = (runDir) => path.join(runDir, 'ledger.jsonl');

export function record(runDir, entry) {
  const full = {
    timestamp: new Date().toISOString(),
    ...entry,
    usd: entry.usd ?? estimateUsd(entry.model, entry.inputTokens, entry.outputTokens, entry),
  };
  const { valid, errors } = validate('ledger-entry.schema.json', full);
  if (!valid) throw new Error(`Invalid ledger entry: ${errors.join('; ')}`);
  appendJsonl(ledgerPath(runDir), full);
  return full;
}

export function totals(runDir) {
  const out = { usd: 0, inputTokens: 0, outputTokens: 0, byPhase: {}, byRole: {} };
  for (const e of readJsonl(ledgerPath(runDir))) {
    out.usd += e.usd;
    out.inputTokens += e.inputTokens;
    out.outputTokens += e.outputTokens;
    if (e.phase) out.byPhase[e.phase] = (out.byPhase[e.phase] || 0) + e.usd;
    out.byRole[e.role] = (out.byRole[e.role] || 0) + e.usd;
  }
  return out;
}

/**
 * @returns {{level: 'ok'|'warn'|'stop', messages: string[], totals: object}}
 */
export function check(runDir, { budgets = {}, overrides = {}, phase } = {}) {
  const t = totals(runDir);
  const limits = [
    ['run', t.usd, overrides.perRunUsdMax ?? budgets.perRunUsdMax],
    ['phase', phase ? t.byPhase[phase] || 0 : 0, phase ? overrides.perPhaseUsdMax ?? budgets.perPhaseUsdMax : undefined],
  ];
  let level = 'ok';
  const messages = [];
  for (const [name, spent, max] of limits) {
    if (!max) continue;
    const ratio = spent / max;
    if (ratio >= 1) {
      level = 'stop';
      messages.push(`${name} budget exhausted: $${spent.toFixed(2)} of $${max}${name === 'phase' ? ` (${phase})` : ''}`);
    } else if (ratio >= WARN_RATIO) {
      if (level === 'ok') level = 'warn';
      messages.push(`${name} budget at ${Math.round(ratio * 100)}%: $${spent.toFixed(2)} of $${max}`);
    }
  }
  return { level, messages, totals: t };
}

/**
 * Sum assistant usage from a Claude Code transcript (JSONL), skipping message ids in `seen`.
 * Streaming can repeat a message id; each id is counted once.
 */
export function usageFromTranscript(text, seen = new Set()) {
  const byModel = {};
  const ids = [];
  for (const line of text.split('\n')) {
    if (!line.trim()) continue;
    let e;
    try {
      e = JSON.parse(line);
    } catch {
      continue;
    }
    const m = e.message;
    if (!m?.usage || !m.id || seen.has(m.id)) continue;
    seen.add(m.id);
    ids.push(m.id);
    const model = m.model || 'unknown';
    const t = (byModel[model] ||= { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 });
    t.inputTokens += m.usage.input_tokens || 0;
    t.outputTokens += m.usage.output_tokens || 0;
    t.cacheReadTokens += m.usage.cache_read_input_tokens || 0;
    t.cacheWriteTokens += m.usage.cache_creation_input_tokens || 0;
  }
  return { byModel, ids };
}
