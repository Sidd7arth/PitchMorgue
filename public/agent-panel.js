import { displayTime, el, seconds } from './client.js';
import { AgentApiError } from './agent-client.js';

/** @typedef {import('../src/agent/contracts.ts').Session} Session */
/** @typedef {import('../src/agent/contracts.ts').Insight} Insight */
/** @typedef {import('../src/agent/contracts.ts').Trace} Trace */
/** @typedef {Pick<ReturnType<typeof import('./agent-client.js').createAgentClient>, 'getInsight'>} SavedInsights */

/** @param {string} heading */
function section(heading) {
  const block = el('section', 'agent-section');
  block.append(el('h3', '', heading));
  return block;
}

/** @param {Trace['telemetry']} facts */
function observedTelemetry(facts) {
  const block = section('Observed Telemetry');
  const stats = el('dl', 'agent-stats');
  for (const [label, value] of [
    ['Active time', seconds(facts.activeMs)],
    ['Furthest slide', `${facts.furthest} of ${facts.pages}`],
    ['Scroll depth', facts.depth + '%'],
    ['Visit', facts.reopened ? 'Return' : 'First'],
  ]) {
    const pair = el('div');
    pair.append(el('dt', '', label), el('dd', '', value));
    stats.append(pair);
  }
  const dwell = el('details', 'agent-dwell');
  dwell.append(el('summary', '', 'Time per slide'));
  const times = el('ol');
  const max = Math.max(1, ...facts.times);
  facts.times.forEach((ms, index) => {
    const row = el('li');
    const meter = el('meter');
    meter.setAttribute('aria-hidden', 'true');
    meter.max = max;
    meter.value = ms;
    row.append(el('span', '', 'Slide ' + (index + 1)), meter, el('span', '', seconds(ms)));
    times.append(row);
  });
  dwell.append(times);

  let ask = 'No ask slide specified.';
  if (facts.askPage !== null) {
    const result = facts.reachedAsk === 1 ? 'Recorded time' : 'No recorded time';
    ask = `${result} on the ask slide (${facts.askPage}).`;
  }
  let stop = 'No slide progress recorded.';
  if (facts.dropOffPage !== null) stop = `Possible drop-off at slide ${facts.dropOffPage}.`;
  else if (facts.furthest > 0 && facts.furthest === facts.pages) stop = 'The last slide was reached.';
  block.append(stats, dwell, el('p', '', ask + ' ' + stop),
    el('p', 'agent-note', 'The reader may have skipped slides. Activity can change after this snapshot.'));
  return block;
}

/** @param {Trace} trace */
function slideContent({ plan, slides, telemetryOnly }) {
  const block = section('Slide Content Referenced');
  const source = plan.source === 'fallback' ? 'Fallback selection' : 'Model selection';
  block.append(el('p', 'agent-note', source + ' · Slides ' + plan.pages.join(', ')),
    el('p', 'agent-label', 'Working hypothesis'), el('p', '', plan.hypothesis));
  if (telemetryOnly) {
    block.append(el('p', 'agent-warning', 'Telemetry only — no slide text available'));
    return block;
  }
  const excerpts = el('dl', 'agent-excerpts');
  for (const { page, excerpt } of slides) {
    excerpts.append(el('dt', '', 'Slide ' + page), el('dd', '', excerpt || 'No slide text available'));
  }
  block.append(excerpts);
  return block;
}

/** @param {Trace} trace */
function diagnosis({ diagnosis: result, telemetryOnly }) {
  const block = section('Diagnosis');
  const intents = {
    high_interest: 'High interest', diligence: 'Diligence', confused: 'Confused',
    skimming: 'Skimming', drop_off: 'Drop-off',
  };
  const estimate = el('div', 'agent-estimate');
  estimate.append(el('strong', '', intents[result.intent]),
    el('span', 'agent-note', `Model confidence ${Math.round(result.confidence * 100)}%`));
  block.append(estimate, el('p', '', result.rationale),
    el('p', 'agent-label', 'Alternative explanation'), el('p', '', result.alternative));

  if (!telemetryOnly && result.evidence.length) {
    const checks = el('ul', 'agent-checks');
    for (const { page, quote, verified } of result.evidence) {
      const item = el('li');
      const badge = verified
        ? el('span', 'agent-verified', '✓ Verified')
        : el('span', 'agent-warning', '⚠ Not found in slide text');
      // Only the server can verify a quote against the full page.
      item.append(badge, el('span', 'agent-note', 'Slide ' + page),
        verified ? el('q', '', quote) : el('span', 'agent-unverified', 'Unverified text · ' + quote));
      checks.append(item);
    }
    block.append(checks);
  }
  return block;
}

/** @param {Trace['proposedAction']} action */
function proposedAction({ slideFix, email, creepy_flag }) {
  const block = section('Proposed Action');
  if (slideFix) {
    block.append(el('p', 'agent-label', 'Suggested change to slide ' + slideFix.page), el('p', '', slideFix.text));
  }
  block.append(el('p', 'agent-label', 'Follow-up draft'));
  if (creepy_flag) {
    block.append(el('p', 'agent-warning', 'This draft may mention tracking. Review the wording before use.'));
  }
  block.append(el('p', 'agent-draft', email));
  return block;
}

/** @param {Insight} insight */
function renderInsight(insight) {
  const revision = insight.selectedVersion === 'revised' ? insight.revision : null;
  const { trace, createdAt } = revision ?? insight;
  const article = el('article', 'agent-trace');
  const version = insight.revision ? (revision ? 'Revised' : 'Original') : 'Saved';
  article.append(el('p', 'agent-note', `${version} analysis · ${displayTime.format(createdAt)}`),
    observedTelemetry(trace.telemetry), slideContent(trace), diagnosis(trace), proposedAction(trace.proposedAction),
    el('footer', '', `AI suggestion only. Nothing is sent or changed automatically. Model: ${trace.model} via ${trace.provider}.`));
  return article;
}

/**
 * A panel stays bound to one reading even when two visits have the same label.
 * @param {Session} session
 * @param {SavedInsights} client
 */
export function createTracePanel(session, client) {
  const panel = el('details', 'agent-panel');
  const summary = el('summary', '', `Session analysis · ${session.label} · ${displayTime.format(session.startedAt)}`);
  const status = el('p', 'agent-status');
  status.setAttribute('role', 'status');
  const retry = el('button', 'button secondary', 'Retry loading');
  retry.type = 'button';
  retry.hidden = true;
  const content = el('div', 'agent-content');
  panel.append(summary, status, retry, content);

  let loading = false;
  async function loadSaved() {
    if (!panel.open || loading) return;
    loading = true;
    retry.hidden = true;
    status.textContent = 'Loading saved analysis…';
    try {
      const { insight } = await client.getInsight(session.id);
      if (insight) {
        content.replaceChildren(renderInsight(insight));
        status.textContent = '';
      } else {
        content.replaceChildren();
        status.textContent = 'No saved analysis for this session.';
      }
    } catch (error) {
      status.textContent = error instanceof AgentApiError ? error.message : 'Unable to load the saved analysis.';
      retry.hidden = false;
    } finally {
      loading = false;
    }
  }
  panel.addEventListener('toggle', loadSaved);
  retry.addEventListener('click', loadSaved);
  return panel;
}
