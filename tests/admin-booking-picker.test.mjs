import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { createHash, randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import worker from '../src/worker.ts';

test('only signed-in admins can list and open client bookings; private links still work', async () => {
  const db = new DatabaseSync(':memory:');
  for (const migration of ['0001_init.sql', '0002_booking_stays.sql']) {
    db.exec(readFileSync(new URL(`../migrations/${migration}`, import.meta.url), 'utf8'));
  }
  const portalToken = randomBytes(32).toString('base64url');
  const hash = createHash('sha256').update(portalToken).digest('hex');
  db.exec(`
    INSERT INTO clients (id, full_name, whatsapp_number, email) VALUES
      ('b', 'Demo Client B', '27000000002', 'demo@example.invalid'),
      ('a', 'Demo Client A', '27000000001', 'other@example.invalid');
  `);
  const insertStay = db.prepare(`
    INSERT INTO stays (id, quote_ref, client_id, service_tier, start_date, end_date,
                       subtotal_zar, total_zar, deposit_zar, portal_token_hash)
    VALUES (?, ?, ?, 'care_checkin', '2026-12-19', '2026-12-21', 910, 910, 455, ?)
  `);
  insertStay.run('b1', 'PE-2026-8102', 'b', randomBytes(32).toString('hex'));
  insertStay.run('a1', 'PE-2026-8101', 'a', hash);

  let prepared = 0;
  const password = randomBytes(20).toString('hex');
  const env = {
    ADMIN_PASSWORD: password,
    JWT_SECRET: randomBytes(32).toString('hex'),
    manor_guardians_db: {
      prepare(sql) {
        ++prepared;
        const stmt = db.prepare(sql);
        let args = [];
        const query = {
          bind(...values) { args = values; return query; },
          async first() { return stmt.get(...args) ?? null; },
          async all() { return { success: true, results: stmt.all(...args) }; },
          async run() { return { success: true, meta: stmt.run(...args) }; },
        };
        return query;
      },
    },
  };
  const call = (path, init) => worker.fetch(new Request(`https://test.invalid${path}`, init), env);
  for (const headers of [{}, { 'x-portal-token': portalToken }]) {
    const response = await call('/api/admin/bookings', { headers });
    assert.equal(response.status, 401);
    assert.doesNotMatch(await response.text(), /Demo Client/);
  }
  assert.equal(prepared, 0);

  const signIn = await call('/api/admin/login', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ password }),
  });
  assert.equal(signIn.status, 200);
  const headers = { authorization: `Bearer ${(await signIn.json()).access_token}` };
  const listing = await call('/api/admin/bookings', { headers });
  assert.equal(listing.status, 200);
  assert.equal(listing.headers.get('cache-control'), 'no-store');
  const { bookings } = await listing.json();
  assert.deepEqual(bookings[0], {
    clientName: 'Demo Client A', referenceCode: 'PE-2026-8101',
    startDate: '2026-12-19', endDate: '2026-12-21',
  });
  assert.deepEqual(bookings.map(x => x.clientName), ['Demo Client A', 'Demo Client B']);
  for (const { referenceCode } of bookings) {
    const booking = await call(`/api/portal/${referenceCode}`, { headers });
    assert.equal(booking.status, 200);
    assert.equal((await booking.json()).session.referenceCode, referenceCode);
  }
  const privateBooking = await call('/api/portal/PE-2026-8101', { headers: { 'x-portal-token': portalToken } });
  assert.equal(privateBooking.status, 200);
  db.close();
});
