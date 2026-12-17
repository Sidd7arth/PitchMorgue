import { HttpError } from '../http.ts';
import type { Intent, LlmOut, PlanOut, Trace } from './contracts.ts';
import type { Observation } from './prompts.ts';

const invalid = () => new HttpError(502, 'Invalid model output. Try again.');
const normalize = (text: string) => text.trim().toLowerCase().replace(/\s+/g, ' ');
const intents: ReadonlySet<string> = new Set<Intent>(['high_interest', 'diligence', 'confused', 'skimming', 'drop_off']);

function isIntent(value: unknown): value is Intent {
  return typeof value === 'string' && intents.has(value);
}

function parse(content: string): unknown {
  try {
    return JSON.parse(content);
  } catch {
    throw invalid();
  }
}

function fields(value: unknown, keys: string[]): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value) ||
      Object.keys(value).length !== keys.length || !keys.every((key) => Object.hasOwn(value, key))) {
    throw invalid();
  }
  return value as Record<string, unknown>;
}

function text(value: unknown, limit: number): string {
  if (typeof value !== 'string' || !value.trim() || value.length > limit) throw invalid();
  return value.trim();
}

function hasMarkup(value: string): boolean {
  return /<\/?[a-z][^>]*>|```|\[[^\]]+\]\([^)]+\)|\*\*.+\*\*|^#{1,6}\s/im.test(value);
}

function plainText(value: unknown, limit: number): string {
  const result = text(value, limit);
  if (hasMarkup(result)) throw invalid();
  return result;
}

export function parsePlan(content: string, pageCount: number): PlanOut {
  const { pages, hypothesis } = fields(parse(content), ['pages', 'hypothesis']);
  if (!Array.isArray(pages) || pages.length < 1 || pages.length > 5 ||
      new Set(pages).size !== pages.length ||
      !pages.every((page) => Number.isInteger(page) && page >= 1 && page <= pageCount)) {
    throw invalid();
  }
  return { pages, hypothesis: plainText(hypothesis, 240) };
}

// This warning complements the founder's topic review. It cannot establish intent.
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

export function hasTrackingLanguage(email: string): boolean {
  const value = normalize(email.normalize('NFKC'));
  return trackingPatterns.some((pattern) => pattern.test(value));
}

function validEmail(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const email = value.trim();
  return email.length > 0 && email.length <= 4000 && email.split(/\s+/).length <= 120 && !hasMarkup(email);
}

export function validateApprovalEmail(value: unknown): string {
  if (!validEmail(value)) throw new HttpError(422, 'Enter a plain-text email of 1 to 120 words.');
  if (hasTrackingLanguage(value)) throw new HttpError(422, 'Remove references to reading activity before approving.');
  return value.trim();
}

function parseAction(value: unknown, target: number | null): LlmOut['proposedAction'] {
  const { email, slideFix } = fields(value, ['email', 'slideFix']);
  if (!validEmail(email)) throw invalid();
  if (target === null) {
    if (slideFix !== null) throw invalid();
    return { email: email.trim(), slideFix: null };
  }
  const fix = fields(slideFix, ['page', 'text']);
  if (fix.page !== target) throw invalid();
  return { email: email.trim(), slideFix: { page: target, text: plainText(fix.text, 400) } };
}

// Compare locally so the provider never needs a copy of the previous email.
export function verifyRevisedEmail(email: string, original: Trace, context: string): void {
  const words = (value: string) => normalize(value.normalize('NFKC')).match(/[\p{L}\p{N}]+/gu)?.join(' ') ?? '';
  const note = words(context);
  const draft = words(email);
  if (note && (' ' + draft + ' ').includes(' ' + note + ' ')) throw invalid();

  // A generic follow-up can legitimately repeat when no slide text was available.
  const withoutGreeting = (value: string) => value.replace(/^(?:hi|hello|hey)\s+/, '');
  if (!original.telemetryOnly && withoutGreeting(draft) === withoutGreeting(words(original.proposedAction.email))) {
    throw new HttpError(502, 'The revised email repeated the original. Try again with a more specific topic.');
  }
}

// Keep the edit instruction without presenting the model's illustrative inputs as facts.
function trimSlideExample(instruction: string): string {
  const example = /,\s+(?:such as|for example,?|e\.g\.,?)\s+[^.!?]+\.?$/i.exec(instruction);
  if (!example) return instruction;
  const edit = instruction.slice(0, example.index).trim();
  return /^(?:add|show|include|explain|clarify|cite|list|place)\s/i.test(edit) ? edit + '.' : instruction;
}

export function verifyAct(
  content: string, observation: Observation, bodies: readonly string[],
): Pick<Trace, 'diagnosis' | 'proposedAction'> {
  const output = fields(parse(content), ['diagnosis', 'proposedAction']);
  const { intent, confidence, rationale, alternative, evidence } = fields(
    output.diagnosis, ['intent', 'confidence', 'rationale', 'alternative', 'evidence'],
  );
  if (!isIntent(intent) || typeof confidence !== 'number' ||
      !Number.isFinite(confidence) || confidence < 0 || confidence > 1 ||
      !Array.isArray(evidence) || evidence.length > 5 || (observation.telemetryOnly && evidence.length)) {
    throw invalid();
  }
  const explanation = plainText(rationale, 600);
  const other = plainText(alternative, 240);
  if (normalize(explanation) === normalize(other)) throw invalid();
  const checked = evidence.map((item: unknown) => {
    const entry = fields(item, ['page', 'quote']);
    const page = entry.page;
    if (typeof page !== 'number' || !observation.slides.some((slide) => slide.page === page)) throw invalid();
    const quote = text(entry.quote, 240);
    const verified = normalize(bodies[page - 1] ?? '').includes(normalize(quote));
    return { page, quote, verified };
  });
  const action = parseAction(output.proposedAction, observation.telemetry.dropOffPage);
  if (action.slideFix) {
    // A verified quote does not substantiate a new source or region in the suggested edit.
    const { page, text } = action.slideFix;
    const excerpt = observation.slides.find((slide) => slide.page === page)?.excerpt ?? '';
    const abbreviations = text.match(/\b(?:[A-Z]\.)+[A-Z]\b|\b[A-Z]{2,}\b/g) ?? [];
    const words = new Set(excerpt.match(/[a-zA-Z]+(?:\.[a-zA-Z]+)*/g)?.map(normalize));
    if (abbreviations.some((term) => !words.has(normalize(term)))) throw invalid();
    action.slideFix.text = trimSlideExample(text);
  }
  return {
    diagnosis: { intent, confidence, rationale: explanation, alternative: other, evidence: checked },
    proposedAction: { ...action, creepy_flag: hasTrackingLanguage(action.email) },
  };
}
