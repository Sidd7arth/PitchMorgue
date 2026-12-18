import { displayTime, el, seconds } from './client.js';
import { AgentApiError } from './agent-client.js';

/** @typedef {import('../src/agent/contracts.ts').Session} Session */
/** @typedef {import('../src/agent/contracts.ts').Insight} Insight */
/** @typedef {import('../src/agent/contracts.ts').Trace} Trace */
/** @typedef {Pick<ReturnType<typeof import('./agent-client.js').createAgentClient>, 'getInsight' | 'analyze' | 'reconsider' | 'decide'>} ReviewClient */
/** @typedef {(email: string) => Promise<void>} WriteText */
/** @typedef {NonNullable<Insight['selectedVersion']>} Version */
/** @typedef {(choice: {version: Version, email: string} | null) => void} Decide */
/** @typedef {(context: string, feedback: HTMLElement) => void} Reconsider */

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
  const compact = facts.times.length > 0 && facts.times.length <= 12;
  const dwell = el('details', compact ? 'agent-dwell agent-dwell-compact' : 'agent-dwell');
  dwell.open = compact;
  dwell.append(el('summary', '', 'Time per slide'));
  const times = el('ol');
  const max = Math.max(1, ...facts.times);
  facts.times.forEach((ms, index) => {
    const row = el('li');
    const name = 'Slide ' + (index + 1);
    const time = seconds(ms);
    const meter = el('meter', ms === max ? 'agent-peak' : '');
    meter.setAttribute('aria-hidden', 'true');
    meter.max = max;
    meter.value = ms;
    const slide = el('span', '', compact ? String(index + 1) : name);
    if (compact) {
      row.title = name + ' · ' + time;
      slide.setAttribute('aria-hidden', 'true');
      row.append(el('span', 'sr-only', name));
    }
    row.append(slide, meter, el('span', compact ? 'sr-only' : '', time));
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
  block.append(el('p', 'agent-note', source + ' · Slides ' + plan.pages.join(', ')));
  if (telemetryOnly) {
    block.append(el('p', 'agent-warning', 'Telemetry only — no slide text available'));
  }
  const sources = el('details', 'agent-sources');
  sources.append(el('summary', '', telemetryOnly ? 'Why these slides were selected' : 'Selection and slide excerpts'),
    el('p', 'agent-label', 'Working hypothesis'), el('p', '', plan.hypothesis));
  if (!telemetryOnly) {
    const excerpts = el('dl', 'agent-excerpts');
    for (const { page, excerpt } of slides) {
      excerpts.append(el('dt', '', 'Slide ' + page), el('dd', '', excerpt || 'No slide text available'));
    }
    sources.append(excerpts);
  }
  block.append(sources);
  return block;
}

/** @param {HTMLElement} block @param {Trace} trace */
function appendDiagnosis(block, { diagnosis: result, telemetryOnly }) {
  const intents = {
    high_interest: 'Possible high interest', diligence: 'Possible due diligence', confused: 'Possible confusion',
    skimming: 'Possible skimming', drop_off: 'Possible drop-off',
  };
  const estimate = el('div', 'agent-estimate');
  estimate.append(el('strong', '', intents[result.intent]),
    el('span', 'agent-confidence', `Model estimate · ${Math.round(result.confidence * 100)}% confidence`));
  block.append(estimate, el('p', '', result.rationale),
    el('p', 'agent-label', 'Alternative explanation'), el('p', '', result.alternative));

  if (!telemetryOnly && result.evidence.length) {
    const checks = el('ul', 'agent-checks');
    for (const { page, quote, verified } of result.evidence) {
      const item = el('li', verified ? 'agent-quote-verified' : 'agent-quote-unverified');
      const badge = verified
        ? el('span', 'agent-verified', '✓ Verified')
        : el('span', 'agent-warning', '⚠ Not found in slide text');
      // Only the server can verify a quote against the full page.
      item.append(badge, el('span', 'agent-note', 'Slide ' + page),
        verified ? el('q', '', quote) : el('span', 'agent-unverified', 'Unverified text · ' + quote));
      checks.append(item);
    }
    block.append(checks);
    if (result.evidence.some(({ verified }) => verified)) {
      block.append(el('p', 'agent-note', 'Verification checks whether the quote appears on the slide. The interpretation is a hypothesis.'));
    }
  } else if (!telemetryOnly) {
    block.append(el('p', 'agent-note', 'No slide quotes were returned for this interpretation.'));
  }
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
  /\b(?:(?:i|we)(?:['’]ve)? noticed|held (?:your )?attention)\b/,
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

/** @param {string} insightId @param {Reconsider} reconsider */
function disagreement(insightId, reconsider) {
  const area = el('div', 'agent-review agent-disagreement');
  const invitation = el('p', 'agent-note', 'Add context the reading activity cannot capture.');
  const open = button('Disagree / Add context', 'secondary agent-disagree');
  area.append(invitation, open);
  open.addEventListener('click', () => {
    const disclosure = el('p', 'agent-note',
      'Reconsider sends your context, the original diagnosis and session inputs to the configured AI provider. Your note will be stored with the revision. Avoid confidential details. You can add one revision.');
    disclosure.id = 'context-disclosure-' + insightId;
    const label = el('label', 'agent-label', 'What might explain this visit?');
    const note = el('textarea', 'field agent-draft agent-context-input');
    note.rows = 4;
    label.append(note);
    const count = el('p', 'agent-note agent-counter');
    count.id = 'context-count-' + insightId;
    note.setAttribute('aria-describedby', disclosure.id + ' ' + count.id);
    const actions = el('div', 'agent-actions');
    const submit = button('Reconsider');
    const cancel = button('Cancel', 'secondary');
    const feedback = el('p', 'agent-note agent-context-feedback');
    feedback.setAttribute('role', 'status');
    actions.append(submit, cancel);
    area.replaceChildren(label, count, disclosure, actions, feedback);

    function validate() {
      const length = note.value.trim().length;
      submit.disabled = length < 1 || length > 500;
      count.textContent = length ? `${length} / 500 characters` : 'Enter 1–500 characters.';
      count.className = length > 500 ? 'agent-warning agent-counter' : 'agent-note agent-counter';
      note.setAttribute('aria-invalid', String(length > 500));
    }
    note.addEventListener('input', validate);
    cancel.addEventListener('click', () => {
      area.replaceChildren(invitation, open);
      open.focus();
    });
    submit.addEventListener('click', () => {
      validate();
      if (!submit.disabled) reconsider(note.value.trim(), feedback);
    });
    validate();
    note.focus();
  });
  return area;
}

/** @param {HTMLElement} block @param {Trace['proposedAction']} action */
function appendSuggestion(block, { slideFix }) {
  if (slideFix) {
    const suggestion = el('div', 'agent-slide-fix');
    suggestion.append(el('p', 'agent-label', 'Suggested change to slide ' + slideFix.page), el('p', '', slideFix.text));
    block.append(suggestion);
  } else {
    block.append(el('p', 'agent-note', 'No slide change suggested for this visit.'));
  }
}

/** @param {HTMLElement} parent @param {string} heading */
function comparisonColumn(parent, heading) {
  const column = el('div', 'agent-version' + (heading === 'Revised' ? ' agent-version-revised' : ''));
  column.append(el('h4', '', heading));
  parent.append(column);
  return column;
}

/**
 * @param {Insight} insight
 * @param {Partial<Record<Version, string>>} edits
 * @param {Decide} decide
 */
function pendingAction(insight, edits, decide) {
  const block = section('Proposed Action');
  const comparison = el('div', 'agent-comparison');
  const controls = el('div', 'agent-review agent-decision');
  const reviewHint = el('p', 'agent-note', 'Review the draft before copying it.');
  const check = el('input');
  check.type = 'checkbox';
  const confirm = el('label', 'agent-check');
  const confirmation = el('span');
  confirm.append(check, confirmation);
  const actions = el('div', 'agent-actions');
  const approve = button('Approve and Copy');
  const reject = button('Reject', 'secondary danger');
  actions.append(approve, reject);
  controls.append(el('p', 'agent-label', 'Founder review'), reviewHint, confirm, actions);

  /** @type {Version | null} */
  let selected = insight.revision ? null : 'original';
  /** @type {Map<Version, () => string | null>} */
  const drafts = new Map();
  function validate() {
    const email = selected && drafts.get(selected)?.();
    const draftName = insight.revision && selected ? selected + ' email' : 'email';
    confirmation.textContent = `I checked that the ${draftName} covers deck topics only and makes no claims about reading activity.`;
    reviewHint.textContent = !selected ? 'Choose a draft to approve. Reject applies to both drafts.'
      : `Check the ${draftName} before copying it.`;
    check.disabled = !email;
    approve.disabled = !check.checked || !email;
    return email;
  }

  /** @param {Version} version @param {Trace['proposedAction']} action */
  function addDraft(version, action) {
    const name = version === 'original' ? 'Original' : 'Revised';
    const column = insight.revision ? comparisonColumn(comparison, name) : block;
    appendSuggestion(column, action);
    const editor = el('div', 'agent-review');
    const label = el('label', 'agent-label', insight.revision ? name + ' follow-up draft' : 'Follow-up draft');
    const draft = el('textarea', 'field agent-draft agent-email-draft', edits[version] ?? action.email);
    draft.rows = 5;
    label.append(draft);
    const count = el('p', 'agent-note agent-counter');
    const warning = el('p', 'agent-warning');
    count.id = `draft-count-${insight.id}-${version}`;
    warning.id = `draft-warning-${insight.id}-${version}`;
    draft.setAttribute('aria-describedby', count.id + ' ' + warning.id);
    warning.setAttribute('role', 'status');
    editor.append(label, count, warning);
    column.append(editor);

    function validateDraft() {
      const email = draft.value.trim();
      const words = email ? email.split(/\s+/).length : 0;
      count.textContent = `${words} / 120 words`;
      const problem = draftWarning(email, words, action);
      warning.textContent = problem;
      warning.hidden = !problem;
      draft.setAttribute('aria-invalid', String(!!problem));
      return problem ? null : email;
    }
    drafts.set(version, validateDraft);
    validateDraft();
    draft.addEventListener('input', () => {
      edits[version] = draft.value;
      check.checked = false;
      if (selected !== version) validateDraft();
      validate();
    });
    if (insight.revision) {
      const choice = el('label', 'agent-choice');
      const radio = el('input');
      radio.type = 'radio';
      radio.name = 'version-' + insight.id;
      radio.value = version;
      radio.addEventListener('change', () => {
        if (!radio.checked) return;
        selected = version;
        check.checked = false;
        validate();
      });
      choice.append(radio, el('span', '', 'Use ' + version));
      column.append(choice);
    }
  }

  addDraft('original', insight.trace.proposedAction);
  if (insight.revision) {
    addDraft('revised', insight.revision.trace.proposedAction);
    block.append(comparison);
  }
  block.append(controls);
  check.addEventListener('change', validate);
  approve.addEventListener('click', () => {
    const email = validate();
    if (selected && email && !approve.disabled) decide({ version: selected, email });
  });
  reject.addEventListener('click', () => decide(null));
  validate();
  return block;
}

/** @param {string} email @param {WriteText} writeText */
function approvedEmail(email, writeText) {
  const editor = el('div', 'agent-review agent-decision agent-decision-locked');
  const label = el('label', 'agent-label', 'Approved email');
  const saved = el('textarea', 'field agent-draft', email);
  saved.rows = 5;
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

/** @param {Insight} insight @param {HTMLElement | undefined} approved */
function lockedAction(insight, approved) {
  const block = section('Proposed Action');
  if (insight.revision) {
    const comparison = el('div', 'agent-comparison');
    for (const [name, trace] of /** @type {const} */ ([['Original', insight.trace], ['Revised', insight.revision.trace]])) {
      const column = comparisonColumn(comparison, name);
      appendSuggestion(column, trace.proposedAction);
      if (trace.proposedAction.creepy_flag) {
        column.append(el('p', 'agent-warning', 'The suggested draft was flagged for reading activity.'));
      }
      column.append(el('p', 'agent-label', 'Suggested draft'), el('p', 'agent-suggestion', trace.proposedAction.email));
    }
    block.append(comparison);
    if (approved) block.append(el('p', 'agent-label', 'Approved version · ' + insight.selectedVersion));
  } else {
    appendSuggestion(block, insight.trace.proposedAction);
  }
  block.append(approved ?? el('p', 'agent-note agent-decision agent-decision-locked', 'Rejected. This decision is locked.'));
  return block;
}

/** @param {Insight} insight @param {HTMLElement} action @param {Reconsider} reconsider */
function renderInsight(insight, action, reconsider) {
  const { trace, revision } = insight;
  const article = el('article', 'agent-trace');
  const diagnosis = section('Diagnosis');
  diagnosis.className += ' agent-diagnosis';
  const sources = el('div', 'agent-source-column');
  sources.append(observedTelemetry(trace.telemetry), slideContent(trace));
  action.className += ' agent-wide';
  let comparisonHeading;
  if (revision) {
    const context = el('div', 'agent-context');
    context.append(el('strong', '', 'Founder context'), el('p', '', revision.context));
    comparisonHeading = el('p', 'agent-comparison-heading', 'Compare original and revised assessments');
    comparisonHeading.tabIndex = -1;
    const changes = [];
    const revised = revision.trace;
    if (trace.diagnosis.intent !== revised.diagnosis.intent) changes.push('Interpretation changed');
    if (trace.proposedAction.email !== revised.proposedAction.email) changes.push('Follow-up draft changed');
    const originalFix = trace.proposedAction.slideFix;
    const revisedFix = revised.proposedAction.slideFix;
    if (originalFix?.page !== revisedFix?.page || originalFix?.text !== revisedFix?.text) {
      changes.push('Slide suggestion changed');
    }
    const summary = el('p', 'agent-note', changes.join(' · '));
    summary.hidden = !changes.length;
    const comparison = el('div', 'agent-comparison');
    for (const [name, snapshot] of /** @type {const} */ ([['Original', insight], ['Revised', revision]])) {
      const column = comparisonColumn(comparison, name);
      const { model, provider } = snapshot.trace;
      column.append(el('p', 'agent-note', `${displayTime.format(snapshot.createdAt)} · ${model} via ${provider}`));
      appendDiagnosis(column, snapshot.trace);
    }
    diagnosis.append(context, comparisonHeading, summary, comparison);
    sources.className += ' agent-wide';
    diagnosis.className += ' agent-wide';
  } else {
    appendDiagnosis(diagnosis, trace);
    if (insight.status === 'pending') diagnosis.append(disagreement(insight.id, reconsider));
  }
  const version = revision ? 'Original' : 'Saved';
  const record = el('header', 'agent-analysis-record');
  record.append(el('strong', '', `${version} analysis · ${displayTime.format(insight.createdAt)}`),
    el('span', 'agent-note', `${trace.model} via ${trace.provider}`));
  article.append(record, sources, diagnosis, action,
    el('footer', '', `AI suggestion only. Nothing is sent or changed automatically. Model: ${trace.model} via ${trace.provider}.`));
  return { article, comparisonHeading };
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
  const intro = el('p', 'agent-analysis-intro', 'Get an interpretation, supporting slide evidence, a follow-up draft and suggested deck improvements.');
  const disclosure = el('p', 'agent-note',
    'Analyze may share session activity, selected slide excerpts and any recipient name and firm with the configured AI provider. The PDF itself stays here.');
  const label = el('label', 'agent-label', 'Ask slide (optional)');
  const ask = el('input', 'field');
  const askHelp = el('p', 'agent-note', 'Which slide contains your fundraising ask? Leave blank if unsure.');
  askHelp.id = 'ask-help-' + session.id;
  ask.setAttribute('aria-describedby', askHelp.id);
  ask.type = 'number';
  ask.min = '1';
  ask.step = '1';
  ask.value = '';
  label.append(ask);
  const analyze = button('Analyze with AI', 'agent-analyze-button');
  const actions = el('div', 'agent-actions');
  actions.append(label, analyze);
  analysis.append(intro, disclosure, actions, askHelp);
  analysis.hidden = true;
  const content = el('div', 'agent-content');
  const decisionStatus = el('p', 'agent-status');
  decisionStatus.setAttribute('role', 'status');
  controls.append(analysis, content, decisionStatus);
  panel.append(summary, status, retry, controls);

  /** @type {Insight | null} */
  let current = null;
  /** @type {Partial<Record<Version, string>>} */
  let edits = {};
  let busy = false;
  let needsReload = true;

  /** @param {Insight | null} insight @param {boolean} [focusComparison] */
  function show(insight, focusComparison = false) {
    const locked = insight !== null && insight.status !== 'pending';
    const max = pages ?? insight?.trace.telemetry.pages;
    if (max) ask.max = String(max);
    analysis.hidden = locked;
    intro.hidden = insight !== null;
    decisionStatus.textContent = '';
    // Reopening or getting a cache hit on the same snapshot must keep edits.
    if (insight && current?.id === insight.id && current.status === 'pending' &&
        insight.status === 'pending' && current.revision?.createdAt === insight.revision?.createdAt) return;
    if (!insight) {
      content.replaceChildren();
      current = null;
      edits = {};
      return;
    }
    const nextEdits = !locked && current?.id === insight.id ? edits : {};
    const approved = insight.status === 'approved' && insight.finalEmail
      ? approvedEmail(insight.finalEmail, writeText) : null;
    const action = locked ? lockedAction(insight, approved?.editor) : pendingAction(insight, nextEdits, decide);
    const { article, comparisonHeading } = renderInsight(insight, action, reconsider);
    content.replaceChildren(article);
    edits = nextEdits;
    current = insight;
    if (focusComparison && panel.open && !panel.hidden) comparisonHeading?.focus();
    return approved?.copy;
  }

  /** @param {boolean} conflict @param {boolean} [focusComparison] */
  async function readSaved(conflict, focusComparison = false) {
    decisionStatus.textContent = '';
    status.textContent = conflict ? 'The session changed. Reloading saved analysis…' : 'Loading saved analysis…';
    needsReload = true;
    const { insight } = await client.getInsight(session.id);
    show(insight, focusComparison);
    needsReload = false;
    status.textContent = conflict ? 'The session changed. Saved analysis reloaded.'
      : insight ? '' : 'No saved analysis for this session.';
  }

  /** @param {'load' | 'analyze' | 'decision' | 'reconsider'} operation @param {() => Promise<void>} request @param {HTMLElement} [feedback] */
  async function run(operation, request, feedback = status) {
    if (busy || !panel.open || (needsReload && operation !== 'load')) return;
    busy = true;
    controls.disabled = true;
    retry.hidden = true;
    status.textContent = '';
    status.className = 'agent-status';
    decisionStatus.textContent = '';
    try {
      await request().catch(async (error) => {
        if (operation === 'load' || !(error instanceof AgentApiError) || error.status !== 409) throw error;
        feedback.textContent = '';
        await readSaved(true, operation === 'reconsider');
      });
    } catch (error) {
      const target = needsReload ? status : feedback;
      target.textContent = error instanceof AgentApiError ? error.message : 'Unable to complete the request. Try again.';
      if (target === status) status.className = 'agent-status agent-error';
      if ((operation === 'analyze' || operation === 'reconsider') && error instanceof AgentApiError &&
          error.status === 503 && /^Configure (?:LLM_MODEL|LLM_PROVIDER|GROQ_API_KEY|GEMINI_API_KEY|OLLAMA_BASE_URL) on the server\.$/.test(error.message)) {
        const help = el('span', 'agent-config-help');
        help.append(el('span', '', 'For a local checkout, check the setting in your ignored .env file, then restart from the repository root.'),
          el('code', '', 'node --env-file=.env --experimental-strip-types server.ts'));
        target.append(help);
      }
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
      status.className = 'agent-status agent-analyzing';
      status.textContent = 'Analyzing investor activity and reviewing slide evidence…';
      try {
        const result = await client.analyze(session.id, askPage);
        show(result.insight);
        status.textContent = result.cached ? 'Loaded cached analysis.' : 'Analysis complete.';
      } finally {
        status.className = 'agent-status';
      }
    });
  });

  /** @type {Reconsider} */
  function reconsider(context, feedback) {
    if (!current || current.status !== 'pending' || current.revision) return;
    const insightId = current.id;
    run('reconsider', async () => {
      feedback.textContent = 'Reconsidering…';
      const result = await client.reconsider(session.id, insightId, context);
      show(result.insight, true);
      status.textContent = result.cached ? 'Loaded cached revision.' : 'Revision ready for review.';
    }, feedback);
  }

  /** @type {Decide} */
  function decide(choice) {
    if (!current || current.status !== 'pending') return;
    const insightId = current.id;
    run('decision', async () => {
      decisionStatus.textContent = 'Saving decision…';
      const { insight } = await client.decide(session.id, choice === null
        ? { insightId, decision: 'rejected' }
        : { insightId, decision: 'approved', ...choice });
      const copy = show(insight);
      if (choice && copy) {
        controls.disabled = false;
        await copy();
      }
    }, decisionStatus);
  }

  panel.addEventListener('toggle', loadSaved);
  retry.addEventListener('click', loadSaved);
  return panel;
}
