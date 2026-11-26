import assert from 'node:assert/strict';
import { describeClub, request, testAccounts } from './support/apiFixture.js';

describeClub('club checkout', () => {
  it('restricts simulated payments to disposable loopback databases', async () => {
    const { isDisposableBillingDatabase } = await import('../src/dependencies/billing.js');
    const fixture = new URL(process.env.TEST_DATABASE_URL);
    assert.equal(isDisposableBillingDatabase(fixture.href), true);
    fixture.pathname = '/clubmanager';
    assert.equal(isDisposableBillingDatabase(fixture.href), false);
    fixture.pathname = '/clubmanager_test';
    fixture.hostname = 'db.example.test';
    assert.equal(isDisposableBillingDatabase(fixture.href), false);
    fixture.hostname = '127.0.0.1';
    fixture.search = '?host=db.example.test';
    assert.equal(isDisposableBillingDatabase(fixture.href), false);
  });

  it('reports when the commercial offer has not been enabled', async () => {
    const response = await request('/billing/offer');
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { available: false });
  });

  it('requires a session before accepting a draft request', async () => {
    const response = await request('/billing/clubs', { method: 'POST' });
    assert.equal(response.status, 401);
  });

  it('keeps draft creation closed until an offer is configured', async () => {
    const response = await request('/billing/clubs', {
      method: 'POST',
      cookie: testAccounts.member.cookie,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Club de prueba',
        requestId: 'e57c9a78-cf43-4fce-8d2b-416fa1ec679d',
      }),
    });
    assert.equal(response.status, 503);
  });
});
