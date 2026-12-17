import { randomUUID } from 'node:crypto';
import { lstatSync } from 'node:fs';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { degrees, PDFDocument, rgb, StandardFonts } from 'pdf-lib';
import { configFromEnvironment } from '../../src/config.ts';
import { digest, secret } from '../../src/owner.ts';
import { openStore, transaction } from '../../src/store.ts';

const title = 'Northstar Pantry';
const unclaimed = 'agent-demo-unclaimed-v1';

const slides = [
  [title, 'Fresher shelves. Less waste.', 'Daily ordering for independent grocers.'],
  ['Independent grocer waste', 'The cost of a bad order', 'Order too much and produce spoils. Order too little and shoppers leave empty-handed.'],
  ['Demand forecasting', 'for independent grocers', 'We turn sales history, inventory and local events into a suggested order for each store.'],
  ['Market size', '12,000 independent grocers', 'Initial focus: regional chains'],
  ['Subscription pricing', 'One plan per store', 'A monthly subscription covers daily forecasts and training for the produce team.'],
  ['Unit economics', 'Gross margin 68%', 'CAC payback 8 months'],
  ['Pilot results', 'A closer look at waste', 'Pilot teams compare discarded produce and empty shelves before and after using the forecast.'],
  ['Distribution', 'Start with one aisle', 'Produce managers test the daily order. Regional buyers can then introduce it across stores.'],
  ['Team', 'Built with grocers', 'Our team combines produce buying, store operations and demand forecasting.'],
  ['The ask', 'Raising $1.5M to expand pilots', 'We will connect more sales systems and train regional teams to run their own pilots.'],
] as const;

async function makeDeck(): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  pdf.setTitle(title);
  pdf.setSubject('Fictional PitchMorgue demo');
  const serif = await pdf.embedFont(StandardFonts.TimesRoman);
  const sans = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const pine = rgb(0.05, 0.22, 0.17);
  const cream = rgb(1, 0.97, 0.89);
  const orange = rgb(0.99, 0.49, 0.17);
  const leaf = rgb(0.56, 0.74, 0.45);

  slides.forEach(([heading, lead, detail], index) => {
    const page = pdf.addPage([960, 540]);
    const dark = index === 0 || index === slides.length - 1;
    const ink = dark ? cream : pine;
    page.drawRectangle({ width: 960, height: 540, color: dark ? pine : cream });
    page.drawLine({ start: { x: 56, y: 450 }, end: { x: 904, y: 450 }, color: ink, thickness: 1 });
    page.drawText('NORTHSTAR  /  PANTRY', { x: 56, y: 474, size: 14, font: bold, color: ink });
    page.drawText('FICTIONAL DEMO', { x: 779, y: 474, size: 14, font: bold, color: ink });

    // Keep the narrative in PDF text operators so every quote is selectable.
    const size = Math.min(68, 590 / serif.widthOfTextAtSize(heading, 1));
    page.drawText(heading, { x: 54, y: 322, size, font: serif, color: ink });
    page.drawText(lead, { x: 56, y: 250, size: 34, font: bold, color: ink });
    page.drawText(detail, { x: 56, y: 190, size: 22, lineHeight: 30, maxWidth: 535, font: sans, color: ink });

    // A halved orange and leaf form the deck's produce mark.
    const center = { x: 785, y: 248 };
    page.drawCircle({ ...center, size: 111, color: orange });
    page.drawCircle({ ...center, size: 96, borderWidth: 6, borderColor: cream });
    for (let spoke = 0; spoke < 8; spoke++) {
      const angle = spoke * Math.PI / 4 + index * Math.PI / 16;
      const end = { x: center.x + 95 * Math.cos(angle), y: center.y + 95 * Math.sin(angle) };
      page.drawLine({ start: center, end, thickness: 4, color: cream });
    }
    page.drawCircle({ ...center, size: 9, color: cream });
    page.drawEllipse({ x: 823, y: 386, xScale: 48, yScale: 17, rotate: degrees(31), color: leaf });
    page.drawRectangle({ x: 56, y: 53, width: 848, height: 3, color: ink, opacity: 0.18 });
    page.drawRectangle({ x: 56, y: 53, width: 848 * (index + 1) / slides.length, height: 3, color: orange });
  });
  return pdf.save();
}

// Visits are one hour apart in the session fixture. Group by recipient so a
// return shares both the original link and visitor identity.
const recipients = [
  { label: 'Seed VC', name: 'Kai', firm: 'Spruce Ventures', visits: [
    { depth: 100, times: [4000, 7000, 8000, 10000, 9000, 140000, 12000, 6000, 5000, 18000] },
  ] },
  { label: 'Angel', name: 'Mira', firm: null, visits: [
    { depth: 42, times: [4000, 6000, 7000, 45000] },
  ] },
  { label: 'Partner', name: 'Dev', firm: 'Orchard Fund', visits: [
    { depth: 52, times: [1200, 800, 900, 1100, 1000] },
    { depth: 100, times: [1000, 0, 0, 0, 0, 33000, 0, 0, 0, 21000] },
  ] },
];

function insertDemo(db: DatabaseSync, pdf: Uint8Array) {
  if (db.prepare('SELECT 1 FROM decks WHERE owner = ?').get(unclaimed)) {
    throw new Error('An unclaimed demo already exists. Claim it before seeding again.');
  }
  const hour = 3_600_000;
  const createdAt = Date.now() - 4 * hour;
  const deckId = secret();
  db.prepare('INSERT INTO decks (id, owner, title, pages, pdf, created_at) VALUES (?, ?, ?, ?, ?, ?)')
    .run(deckId, unclaimed, title, slides.length, pdf, createdAt);
  const addLink = db.prepare(`
    INSERT INTO links (token, deck_id, label, created_at, recipient_name, recipient_firm)
    VALUES (?, ?, ?, ?, ?, ?)
  `);
  const addReading = db.prepare(`
    INSERT INTO readings (id, token, visitor, started_at, updated_at, furthest, depth)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `);
  const addTime = db.prepare('INSERT INTO attention (reading_id, page, milliseconds) VALUES (?, ?, ?)');
  let startedAt = createdAt + 60_000;
  for (const { label, name, firm, visits } of recipients) {
    const token = secret();
    const visitor = digest(token + randomUUID().toLowerCase());
    addLink.run(token, deckId, label, createdAt, name, firm);
    for (const { depth, times } of visits) {
      const id = secret();
      const activeMs = times.reduce((sum, time) => sum + time, 0);
      addReading.run(id, token, visitor, startedAt, startedAt + activeMs, times.length, depth);
      times.forEach((time, index) => {
        if (time > 0) addTime.run(id, index + 1, time);
      });
      startedAt += hour;
    }
  }
}

function checkDirectory(dataDir: string) {
  const root = resolve('data');
  const child = relative(root, dataDir);
  if (!child || isAbsolute(child) || child.split(sep)[0] === '..') {
    throw new Error('Set PITCHMORGUE_DATA_DIR to an isolated directory under data/, such as data/demo.');
  }
  // Reject symlinks and Windows junctions before openStore creates directories.
  let path = root;
  for (const segment of ['', ...child.split(sep)]) {
    path = join(path, segment);
    if (lstatSync(path, { throwIfNoEntry: false })?.isSymbolicLink()) {
      throw new Error('Use a dedicated demo directory without linked paths.');
    }
  }
  for (const suffix of ['', '-wal', '-shm', '-journal']) {
    const file = lstatSync(join(dataDir, 'pitchmorgue.sqlite' + suffix), { throwIfNoEntry: false });
    if (file && (!file.isFile() || file.nlink > 1)) throw new Error('Use an unlinked demo database.');
  }
}

async function seedDemo() {
  if (process.env.NODE_ENV !== 'development' || process.env.AGENT_DEMO !== '1') {
    throw new Error('Demo seeding requires NODE_ENV=development and AGENT_DEMO=1.');
  }
  const { dataDir } = configFromEnvironment();
  checkDirectory(dataDir);
  const pdf = await makeDeck();
  const db = openStore(dataDir);
  try {
    transaction(db, () => insertDemo(db, pdf));
  } finally {
    db.close();
  }
  console.log('Northstar Pantry is ready to claim. Start the development server with the same demo directory.');
}

try {
  await seedDemo();
} catch (error) {
  console.error(error instanceof Error ? error.message : 'Demo setup failed.');
  process.exitCode = 1;
}
