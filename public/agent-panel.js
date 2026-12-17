import { displayTime, el, seconds } from './client.js';
import { AgentApiError } from './agent-client.js';

/** @typedef {import('../src/agent/contracts.ts').Session} Session */
/** @typedef {import('../src/agent/contracts.ts').Insight} Insight */
/** @typedef {import('../src/agent/contracts.ts').Trace} Trace */
/** @typedef {Pick<ReturnType<typeof import('./agent-client.js').createAgentClient>, 'getInsight' | 'analyze' | 'decide'>} ReviewClient */
/** @typedef {(email: string) => Promise<void>} WriteText */
/** @typedef {(email: string | null) => void} Decide */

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

/** @param {string} text @param {string} [style] */
function button(text, style = '') {
  const control = el('button', ('button ' + style).trim(), text);
  control.type = 'button';
  return control;
}

// Mirror the browser-visible rules from src/agent/verify.ts for immediate
// feedback. The server always validates the submitted draft independently.
const trackingPatterns = [
  /\b(?:track(?:s|ed|ing|er)?|view(?:s|ed|ing|ers?)?|click(?:s|ed|ing)?|scroll(?:s|ed|ing)?)\b/,
  /\b(?:re[- ]?open(?:s|ed|ing)?|open(?! to\b)|opens|opened|opening)\b/,
  /\b(?:read(?:ing)? through|noticed you|saw you|spent|spending|linger(?:s|ed|ing)?|dwell(?:s|ing)?|dwelt|analytics?)\b/,
  /\b(?:seconds?|minutes?|time spent|time on|drop[- ]?off|revisit(?:s|ed|ing)?)\b|\b\d+\s*(?:secs?|mins?|ms)\b/,
  /\b(?:slide|page)s?\s*(?:number\s*|no\.?\s*|#\s*)?\d+|\b\d+(?:st|nd|rd|th)\s+(?:slide|page)\b/,
  /\b(?:slide|page) (?:one|two|three|four|five|six|seven|eight|nine|ten)\b/,
  /\byou (?:paused on|looked at|skipped|stopped at|returned to|went back to)\b/,
];

/** @param {string} email @param {number} words @param {Trace['proposedAction']} action */
function draftWarning(email, words, action) {
  if (!words || email.length > 4000 || words > 120) {
    return 'Enter 1–120 words and no more than 4,000 characters.';
  }
  if (/<\/?[a-z][^>]*>|```|\[[^\]]+\]\([^)]+\)|\*\*.+\*\*|^#{1,6}\s/im.test(email)) {
    return 'Use plain text without markup.';
  }
  const normalized = email.normalize('NFKC').toLowerCase().replace(/\s+/g, ' ');
  if ((action.creepy_flag && email === action.email.trim()) || trackingPatterns.some((p) => p.test(normalized))) {
    return 'Remove references to reading activity or slide numbers before approving.';
  }
  return '';
}

/** @param {Trace['proposedAction']} action @param {Decide} decide */
function draftEditor(action, decide) {
  const editor = el('div', 'agent-review');
  const label = el('label', 'agent-label', 'Follow-up draft');
  const draft = el('textarea', 'field agent-draft', action.email);
  draft.rows = 10;
  label.append(draft);
  const count = el('p', 'agent-note');
  const warning = el('p', 'agent-warning');
  warning.setAttribute('role', 'status');
  const check = el('input');
  check.type = 'checkbox';
  const confirm = el('label', 'agent-check');
  confirm.append(check, el('span', '', 'I checked that the email covers deck topics only and makes no claims about reading activity.'));
  const actions = el('div', 'agent-actions');
  const approve = button('Approve and Copy');
  const reject = button('Reject', 'secondary danger');
  actions.append(approve, reject);
  editor.append(label, count, warning, confirm, actions);

  function validate() {
    const email = draft.value.trim();
    const words = email ? email.split(/\s+/).length : 0;
    count.textContent = `${words} / 120 words`;
    const problem = draftWarning(email, words, action);
    warning.textContent = problem;
    warning.hidden = !problem;
    check.disabled = Boolean(problem);
    approve.disabled = !check.checked || Boolean(problem);
  }
  draft.addEventListener('input', () => {
    check.checked = false;
    validate();
  });
  check.addEventListener('change', validate);
  approve.addEventListener('click', () => {
    validate();
    if (!approve.disabled) decide(draft.value.trim());
  });
  reject.addEventListener('click', () => decide(null));
  validate();
  return editor;
}

/** @param {string} email @param {WriteText} writeText */
function approvedEmail(email, writeText) {
  const editor = el('div', 'agent-review');
  const label = el('label', 'agent-label', 'Approved email');
  const saved = el('textarea', 'field agent-draft', email);
  saved.rows = 10;
  saved.readOnly = true;
  label.append(saved);
  const again = button('Copy again', 'secondary');
  const feedback = el('p', 'agent-note');
  feedback.setAttribute('role', 'status');
  const actions = el('div', 'agent-actions');
  actions.append(again, feedback);
  editor.append(label, el('p', 'agent-note', 'Approved. This decision is locked.'), actions);

  async function copy() {
    if (again.disabled) return;
    again.disabled = true;
    try {
      await writeText(email);
      feedback.textContent = 'Approved email copied.';
    } catch {
      saved.focus();
      saved.select();
      feedback.textContent = 'Clipboard unavailable. Copy the selected email manually.';
    } finally {
      again.disabled = false;
    }
  }
  again.addEventListener('click', copy);
  return { editor, copy };
}

/** @param {Insight} insight @param {HTMLElement} review */
function renderInsight(insight, review) {
  const revision = insight.selectedVersion === 'revised' ? insight.revision : null;
  const { trace, createdAt } = revision ?? insight;
  const action = section('Proposed Action');
  const { slideFix } = trace.proposedAction;
  if (slideFix) {
    action.append(el('p', 'agent-label', 'Suggested change to slide ' + slideFix.page), el('p', '', slideFix.text));
  }
  action.append(review);
  const article = el('article', 'agent-trace');
  const version = insight.revision ? (revision ? 'Revised' : 'Original') : 'Saved';
  article.append(el('p', 'agent-note', `${version} analysis · ${displayTime.format(createdAt)}`),
    observedTelemetry(trace.telemetry), slideContent(trace), diagnosis(trace), action,
    el('footer', '', `AI suggestion only. Nothing is sent or changed automatically. Model: ${trace.model} via ${trace.provider}.`));
  return article;
}

/**
 * @param {Session} session
 * @param {ReviewClient} client
 * @param {{ pages?: number, writeText?: WriteText }} [options]
 */
export function createTracePanel(session, client, {
  pages, writeText = (email) => navigator.clipboard.writeText(email),
} = {}) {
  const panel = el('details', 'agent-panel');
  const summary = el('summary', '', `Session analysis · ${session.label} · ${displayTime.format(session.startedAt)}`);
  const status = el('p', 'agent-status');
  status.setAttribute('role', 'status');
  const retry = button('Retry loading', 'secondary');
  retry.hidden = true;
  const controls = el('fieldset', 'agent-controls');
  controls.setAttribute('aria-label', 'Session review');
  const analysis = el('div', 'agent-analysis');
  const disclosure = el('p', 'agent-note',
    'Analyze may share session activity, selected slide excerpts and any recipient name and firm with the configured AI provider. The PDF itself stays here.');
  const label = el('label', 'agent-label', 'Ask slide (optional)');
  const ask = el('input', 'field');
  ask.type = 'number';
  ask.min = '1';
  ask.step = '1';
  ask.value = '';
  label.append(ask);
  const analyze = button('Analyze');
  const actions = el('div', 'agent-actions');
  actions.append(label, analyze);
  analysis.append(disclosure, actions);
  analysis.hidden = true;
  const content = el('div', 'agent-content');
  const decisionStatus = el('p', 'agent-status');
  decisionStatus.setAttribute('role', 'status');
  controls.append(analysis, content, decisionStatus);
  panel.append(summary, status, retry, controls);

  /** @type {Insight | null} */
  let current = null;
  let busy = false;
  let needsReload = true;

  /** @param {Insight | null} insight */
  function show(insight) {
    const locked = insight !== null && insight.status !== 'pending';
    const max = pages ?? insight?.trace.telemetry.pages;
    if (max) ask.max = String(max);
    analysis.hidden = locked;
    decisionStatus.textContent = '';
    // Reopening or getting a cache hit on the same snapshot must keep edits.
    if (insight && current?.id === insight.id && current.status === 'pending' &&
        insight.status === 'pending' && current.revision?.createdAt === insight.revision?.createdAt) return;
    if (!insight) {
      content.replaceChildren();
      current = null;
      return;
    }
    const approved = insight.status === 'approved' && insight.finalEmail
      ? approvedEmail(insight.finalEmail, writeText) : null;
    const review = approved?.editor ?? (locked
      ? el('p', 'agent-note', 'Rejected. This decision is locked.')
      : draftEditor(insight.trace.proposedAction, decide));
    content.replaceChildren(renderInsight(insight, review));
    current = insight;
    return approved?.copy;
  }

  /** @param {boolean} conflict */
  async function readSaved(conflict) {
    decisionStatus.textContent = '';
    status.textContent = conflict ? 'Decision conflict. Reloading saved analysis…' : 'Loading saved analysis…';
    needsReload = true;
    const { insight } = await client.getInsight(session.id);
    show(insight);
    needsReload = false;
    status.textContent = conflict ? 'The session changed. Saved analysis reloaded.'
      : insight ? '' : 'No saved analysis for this session.';
  }

  /** @param {'load' | 'analyze' | 'decision'} operation @param {() => Promise<void>} request */
  async function run(operation, request) {
    if (busy || !panel.open || (needsReload && operation !== 'load')) return;
    busy = true;
    controls.disabled = true;
    retry.hidden = true;
    status.textContent = '';
    decisionStatus.textContent = '';
    try {
      await request().catch(async (error) => {
        if (operation === 'load' || !(error instanceof AgentApiError) || error.status !== 409) throw error;
        await readSaved(true);
      });
    } catch (error) {
      const target = operation === 'decision' && !needsReload ? decisionStatus : status;
      target.textContent = error instanceof AgentApiError ? error.message : 'Unable to complete the request. Try again.';
      retry.hidden = !needsReload;
    } finally {
      busy = false;
      controls.disabled = needsReload;
    }
  }

  function loadSaved() {
    return run('load', () => readSaved(false));
  }

  analyze.addEventListener('click', () => {
    if (analysis.hidden || busy || needsReload || !ask.reportValidity()) return;
    const askPage = ask.value === '' ? null : Number(ask.value);
    run('analyze', async () => {
      status.textContent = 'Analyzing session…';
      const result = await client.analyze(session.id, askPage);
      show(result.insight);
      status.textContent = result.cached ? 'Loaded cached analysis.' : 'Analysis complete.';
    });
  });

  /** @param {string | null} email */
  function decide(email) {
    if (!current || current.status !== 'pending') return;
    const insightId = current.id;
    run('decision', async () => {
      decisionStatus.textContent = 'Saving decision…';
      const { insight } = await client.decide(session.id, email === null
        ? { insightId, decision: 'rejected' }
        : { insightId, decision: 'approved', version: 'original', email });
      const copy = show(insight);
      if (email !== null && copy) {
        controls.disabled = false;
        await copy();
      }
    });
  }

  panel.addEventListener('toggle', loadSaved);
  retry.addEventListener('click', loadSaved);
  return panel;
}
