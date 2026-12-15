import { createHash, randomBytes } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const [mode, inputPath, portalOrigin, ...extra] = process.argv.slice(2);
if (!['--local', '--remote'].includes(mode) || !inputPath || !portalOrigin || extra.length) {
  throw new Error('Usage: node scripts/seed-booking.mjs --local|--remote booking.json portal-origin');
}
const origin = new URL(portalOrigin);
if (origin.username || origin.password || origin.pathname !== '/' || origin.search || origin.hash ||
    (origin.protocol !== 'https:' && !(mode === '--local' && origin.protocol === 'http:' &&
      ['localhost', '127.0.0.1'].includes(origin.hostname)))) {
  throw new Error('Provide an HTTPS portal origin, or an HTTP loopback origin for local development.');
}

const { client, stays, pets, paymentSchedule, serviceNotes } = JSON.parse(readFileSync(inputPath, 'utf8'));
const cents = (value) => Number.isSafeInteger(value) && value > 0;
const date = (value) => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) &&
  Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;
const field = (value) => typeof value === 'string' && value.trim().length > 0 && !value.includes('\0');
if (!field(client?.name) || !field(client.address) || !/^\d{9,15}$/.test(client.whatsapp) ||
    !field(serviceNotes) || !Array.isArray(pets) || !pets.length || !pets.every(field) ||
    !Array.isArray(stays) || !stays.length || !stays.every((stay) =>
      /^PE-\d{4}-\d{4}$/.test(stay.reference) && date(stay.start) && date(stay.end) &&
      stay.start < stay.end && cents(stay.subtotalCents) && cents(stay.totalCents) &&
      stay.totalCents <= stay.subtotalCents && cents(stay.depositCents) &&
      stay.depositCents * 2 === stay.totalCents && field(stay.pricingNotes)) ||
    new Set(stays.map(({ reference }) => reference)).size !== stays.length ||
    stays.some((stay, index) => stays.slice(0, index).some(
      (other) => stay.start <= other.end && other.start <= stay.end
    ))) {
  throw new Error('Invalid approved check-in booking input.');
}

const sum = (rows, key) => rows.reduce((total, row) => total + row[key], 0);
const totalCents = sum(stays, 'totalCents');
if (!Array.isArray(paymentSchedule) || paymentSchedule.length !== 3 ||
    !paymentSchedule.every(({ due, amountCents }, index) =>
      date(due) && cents(amountCents) && amountCents * (index === 0 ? 2 : 4) === totalCents &&
      (index === 0 || due > paymentSchedule[index - 1].due))) {
  throw new Error('Payment schedule must contain three chronological 50/25/25 milestones.');
}

// Keep the same credentials across retries. Local and remote tokens are independent.
const tokenPath = `${inputPath}.${mode.slice(2)}.tokens.json`;
try {
  const tokens = Object.fromEntries(stays.map(({ reference }) => [reference, randomBytes(32).toString('base64url')]));
  writeFileSync(tokenPath, JSON.stringify(tokens), { flag: 'wx', mode: 0o600 });
} catch (error) {
  if (error.code !== 'EEXIST') throw error;
}
const tokens = JSON.parse(readFileSync(tokenPath, 'utf8'));
if (!stays.every(({ reference }) => /^[A-Za-z0-9_-]{43}$/.test(tokens[reference]))) {
  throw new Error('Existing token file does not match the booking references.');
}

const sql = (value) => "'" + String(value).replaceAll("'", "''") + "'";
const phone = sql(client.whatsapp);
const clientId = `(SELECT id FROM clients WHERE whatsapp_number = ${phone})`;
const dossierPets = JSON.stringify(pets.map((name, index) => ({ id: `pet-${index + 1}`, name })));
const anchorReference = stays[0].reference;
const bookingId = sql(`manual-stay-${anchorReference}`);
const statements = [`
INSERT INTO clients (id, full_name, whatsapp_number, estate_address, vetting_status)
VALUES (${sql(`manual-client-${client.whatsapp}`)}, ${sql(client.name)}, ${phone}, ${sql(client.address)}, 'approved')
ON CONFLICT(whatsapp_number) DO UPDATE SET
  full_name = CASE WHEN lower(trim(clients.full_name)) = lower(trim(excluded.full_name))
                   THEN clients.full_name ELSE NULL END,
  estate_address = COALESCE(clients.estate_address, excluded.estate_address),
  vetting_status = CASE WHEN clients.vetting_status = 'declined' THEN NULL ELSE 'approved' END;`];

for (const stay of stays) {
  const id = sql(`manual-stay-${stay.reference}`);
  const hash = createHash('sha256').update(tokens[stay.reference]).digest('hex');
  const notes = JSON.stringify({
    serviceNotes,
    pricingNotes: stay.pricingNotes,
    petCount: pets.length,
    petSpeciesSummary: pets.join(', '),
    meetAndGreetCompleted: true,
    bookingReferences: stays.map(({ reference }) => reference),
    discountCents: stay.subtotalCents - stay.totalCents,
    bookingSubtotalCents: sum(stays, 'subtotalCents'),
    bookingTotalCents: totalCents,
    paymentSchedule,
  });
  // On collisions, a NOT NULL constraint aborts the batch rather than changing an unrelated stay.
  statements.push(`
INSERT INTO stays (
  id, quote_ref, client_id, service_tier, start_date, end_date, custom_notes, consult_format,
  subtotal_zar, total_zar, deposit_zar, status, portal_token_hash
) VALUES (
  ${id}, ${sql(stay.reference)}, ${clientId}, 'care_checkin', ${sql(stay.start)}, ${sql(stay.end)},
  ${sql(notes)}, 'in_home', ${stay.subtotalCents / 100}, ${stay.totalCents / 100},
  ${stay.depositCents / 100}, 'vetting_approved',
  CASE WHEN NOT EXISTS (
    SELECT 1 FROM stays WHERE client_id = ${clientId} AND id <> ${id}
       AND start_date <= ${sql(stay.end)} AND end_date >= ${sql(stay.start)} AND status <> 'cancelled'
  ) THEN ${sql(hash)} ELSE NULL END
)
ON CONFLICT(id) DO UPDATE SET
  portal_token_hash = CASE WHEN stays.portal_token_hash = excluded.portal_token_hash
    AND stays.client_id = excluded.client_id AND stays.quote_ref = excluded.quote_ref
    AND stays.start_date = excluded.start_date AND stays.end_date = excluded.end_date
    AND stays.total_zar = excluded.total_zar AND stays.deposit_zar = excluded.deposit_zar
    AND stays.subtotal_zar = excluded.subtotal_zar AND stays.custom_notes = excluded.custom_notes
    THEN stays.portal_token_hash ELSE NULL END;`);
  if (stays.length > 1) {
    statements.push(`
INSERT INTO booking_stays (stay_id, booking_id) VALUES (${id}, ${bookingId})
ON CONFLICT(stay_id) DO UPDATE SET
  booking_id = CASE WHEN booking_stays.booking_id = excluded.booking_id
                    THEN booking_stays.booking_id ELSE NULL END;`);
  }
}

statements.push(`
INSERT INTO onboarding_dossiers (id, stay_id, residence_name_and_address, pet_profiles)
VALUES (${sql(`manual-dossier-${anchorReference}`)}, ${bookingId}, ${sql(client.address)}, ${sql(dossierPets)})
ON CONFLICT(stay_id) DO NOTHING;`);

const temp = mkdtempSync(join(tmpdir(), 'manor-booking-'));
try {
  const sqlPath = join(temp, 'booking.sql');
  writeFileSync(sqlPath, statements.join('\n'), { mode: 0o600 });
  const result = spawnSync('npx', [
    '--no-install', 'wrangler', 'd1', 'execute', 'manor-guardians-db',
    mode, '--file', sqlPath, '--yes', '--json',
  ], { encoding: 'utf8' });
  if (result.status !== 0) {
    const diagnostic = result.stderr?.match(/\b(?:NOT NULL constraint failed|UNIQUE constraint failed|no such table): [\w. ,]+/)?.[0];
    throw new Error(`D1 seed failed${diagnostic ? ` (${diagnostic.trim()})` : '. Check Wrangler authentication and migrations'}.`);
  }
} finally {
  rmSync(temp, { recursive: true, force: true });
}

const link = new URL('/portal', origin);
link.search = new URLSearchParams({ ref: anchorReference, token: tokens[anchorReference] });
console.log(link.href);
