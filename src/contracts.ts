export interface Deck {
  id: string;
  title: string;
  pages: number;
  createdAt: number;
}

export interface DeckList {
  decks: (Deck & { opens: number })[];
}

export interface ShareLink {
  token: string;
  label: string;
  createdAt: number;
  revokedAt: number | null;
  opens: number;
}

export interface LinkList {
  links: ShareLink[];
}

export type SharedDeck = Pick<Deck, 'title' | 'pages'>;

export interface ReadingStart {
  visitor: string;
}

export interface ReadingSession {
  id: string;
}

export interface ReadingMeasurements {
  furthest: number;
  depth: number;
  times: number[];
}

export interface ReadingSummary {
  opens: number;
  readers: number;
  reopens: number;
  averageDepth: number;
  completed: number;
}

export interface SlideReport {
  page: number;
  reached: number;
  endedHere: number;
  averageMs: number;
}

export interface SessionReport {
  startedAt: number;
  label: string;
  furthest: number;
  depth: number;
  reopened: 0 | 1;
  activeMs: number;
}

export interface DeckReport {
  summary: ReadingSummary;
  slides: SlideReport[];
  sessions: SessionReport[];
}
