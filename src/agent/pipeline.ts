import { HttpError } from '../http.ts';
import type { Recipient, Telemetry, Trace } from './contracts.ts';
import type { ModelClient } from './provider.ts';
import { actMessages, planMessages } from './prompts.ts';
import type { Challenge, Observation } from './prompts.ts';
import { parsePlan, verifyAct, verifyRevisedEmail } from './verify.ts';

// Project the numeric fields explicitly, even if the caller passed a richer database row.
function snapshot(input: Telemetry): Telemetry {
  const { pages, times, activeMs, furthest, depth, reopened, askPage, reachedAsk, dropOffPage } = input;
  return { pages, times: [...times], activeMs, furthest, depth, reopened, askPage, reachedAsk, dropOffPage };
}

function fallbackPlan(telemetry: Telemetry): Trace['plan'] {
  const top = telemetry.times
    .map((ms, index) => ({ ms, page: index + 1 }))
    .filter(({ ms }) => ms > 0)
    .sort((a, b) => b.ms - a.ms || a.page - b.page)
    .slice(0, 3);
  const pages = new Set(top.map(({ page }) => page));
  if (telemetry.dropOffPage !== null) pages.add(telemetry.dropOffPage);
  if (telemetry.askPage !== null) pages.add(telemetry.askPage);
  if (!pages.size) pages.add(telemetry.furthest);
  return { pages: [...pages], hypothesis: 'Check the strongest available reading signals.', source: 'fallback' };
}

async function planInspection(client: ModelClient, telemetry: Telemetry): Promise<Trace['plan']> {
  try {
    const response = await client.complete(planMessages(telemetry));
    const plan = parsePlan(response.content, telemetry.pages);
    // A page-specific edit needs the actual target, even if PLAN overlooked it.
    if (telemetry.dropOffPage !== null && !plan.pages.includes(telemetry.dropOffPage)) {
      return fallbackPlan(telemetry);
    }
    return { ...plan, source: 'model' };
  } catch {
    return fallbackPlan(telemetry);
  }
}

async function interpret(
  client: ModelClient, observation: Observation, bodies: readonly string[], recipient: Recipient,
  challenge?: Challenge,
): Promise<Trace> {
  const { content, provider, model } = await client.complete(
    actMessages(observation, recipient, challenge), observation.telemetry.dropOffPage,
  );
  const result = verifyAct(content, observation, bodies);
  return { ...observation, ...result, provider, model };
}

export async function runAnalysis(
  client: ModelClient, input: Telemetry, bodies: readonly string[], recipient: Recipient,
): Promise<Trace> {
  const telemetry = snapshot(input);
  if (!telemetry.furthest) throw new HttpError(422, 'No slide activity recorded yet.');
  const plan = await planInspection(client, telemetry);
  const slides = plan.pages.map((page) => ({ page, excerpt: (bodies[page - 1] ?? '').slice(0, 600) }));
  const telemetryOnly = slides.every(({ excerpt }) => !excerpt.trim());
  return interpret(client, { telemetry, plan, slides, telemetryOnly }, bodies, recipient);
}

export function normalizeContext(input: unknown): string {
  const context = typeof input === 'string' ? input.trim() : '';
  if (!context || context.length > 500) {
    throw new HttpError(400, 'Enter 1 to 500 characters of context.');
  }
  return context;
}

export async function reconsiderAnalysis(
  client: ModelClient, original: Trace, bodies: readonly string[], recipient: Recipient, context: string,
): Promise<Trace> {
  const { telemetry, plan, slides, telemetryOnly, diagnosis } = original;
  const challenge = { originalDiagnosis: diagnosis, context: normalizeContext(context) };
  const revised = await interpret(client, { telemetry, plan, slides, telemetryOnly }, bodies, recipient, challenge);
  verifyRevisedEmail(revised.proposedAction.email, original, challenge.context);
  return revised;
}
