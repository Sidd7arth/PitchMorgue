export type Provider = 'gemini' | 'groq' | 'ollama';
export type Intent = 'high_interest' | 'diligence' | 'confused' | 'skimming' | 'drop_off';

export interface Recipient {
  recipientName: string | null;
  recipientFirm: string | null;
}

export interface Priority {
  readingId: string;
  reason: 'return' | 'sustained' | 'early_stop' | 'other';
}

export interface Session {
  id: string;
  startedAt: number;
  label: string;
  furthest: number;
  depth: number;
  reopened: 0 | 1;
  activeMs: number;
}

export interface Telemetry {
  pages: number;
  times: number[];
  activeMs: number;
  furthest: number;
  depth: number;
  reopened: 0 | 1;
  askPage: number | null;
  reachedAsk: 0 | 1 | null;
  dropOffPage: number | null;
}

export interface PlanOut {
  pages: number[];
  hypothesis: string;
}

export interface Quote {
  page: number;
  quote: string;
}

export interface LlmOut {
  diagnosis: {
    intent: Intent;
    confidence: number;
    rationale: string;
    alternative: string;
    evidence: Quote[];
  };
  proposedAction: {
    email: string;
    slideFix: { page: number; text: string } | null;
  };
}

export interface Trace {
  telemetry: Telemetry;
  plan: PlanOut & { source: 'model' | 'fallback' };
  slides: { page: number; excerpt: string }[];
  telemetryOnly: boolean;
  diagnosis: Omit<LlmOut['diagnosis'], 'evidence'> & {
    evidence: (Quote & { verified: boolean })[];
  };
  proposedAction: LlmOut['proposedAction'] & { creepy_flag: boolean };
  model: string;
  provider: Provider;
}

export interface Revision {
  context: string;
  createdAt: number;
  trace: Trace;
}

export interface Insight {
  id: string;
  readingId: string;
  createdAt: number;
  trace: Trace;
  revision: Revision | null;
  selectedVersion: 'original' | 'revised' | null;
  status: 'pending' | 'approved' | 'rejected';
  finalEmail: string | null;
  decidedAt: number | null;
}
