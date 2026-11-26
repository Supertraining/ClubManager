import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';

function productionConfig(overrides) {
  const configUrl = new URL('../src/config/config.js', import.meta.url);
  const script = `const { nativeAuthConfig } = await import(${JSON.stringify(configUrl.href)});
    console.log(JSON.stringify(nativeAuthConfig));`;
  return spawnSync(process.execPath, ['--input-type=module','-e',script], {
    env: { ...process.env, NODE_ENV: 'prod', ...overrides }, encoding: 'utf8',
  });
}

describe('production configuration', () => {
  it('selects only production browser origins and enables secure cookies', () => {
    const result = productionConfig({ CLIENT_PROD_URL: 'https://club.example.test', ADMIN_PROD_URL: 'https://admin.example.test' });
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(JSON.parse(result.stdout), { clientOrigin: 'https://club.example.test', adminOrigin: 'https://admin.example.test', secureCookies: true });
  });
});
