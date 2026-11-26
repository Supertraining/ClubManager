import assert from 'node:assert/strict';
import { describeClub, request, testAccounts, setMembershipStatus } from './support/apiFixture.js';

describeClub('clubs', () => {
  it('resolves the club by explicit slug and keeps public aliases on Ranelagh', async () => {
    const unknown = await request('/clubs/no-existe');
    assert.equal(unknown.status, 404);

    const found = await request('/clubs/club-prueba');
    assert.equal(found.status, 200);
    assert.equal((await found.json()).slug, 'club-prueba');

    const legacy = await request('/users/getAll', { cookie: testAccounts.admin.cookie });
    assert.equal(legacy.status, 200);
  });

  it('uses the role for the selected club instead of the legacy profile role', async () => {
    const { cookie } = testAccounts.admin;
    const scoped = await request('/clubs/club-prueba/users/me', { cookie });
    assert.equal(scoped.status, 200);
    const profile = await scoped.json();
    assert.equal(profile.role, 'socio');
    assert.equal(profile.isAdmin, false);
    assert.equal((await request('/clubs/club-prueba/users/getAll', { cookie })).status, 403);
    assert.equal((await request('/clubs/ranelagh/users/getAll', { cookie })).status, 200);
  });

  it('checks live membership on every authenticated request', async () => {
    const { id, cookie } = testAccounts.admin;
    await setMembershipStatus('club-prueba', id, 'suspended');
    try {
      assert.equal((await request('/clubs/club-prueba/users/me', { cookie })).status, 403);
      assert.equal((await request('/clubs/ranelagh/users/me', { cookie })).status, 200);
    } finally {
      await setMembershipStatus('club-prueba', id, 'active');
    }
  });
});
