const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');

function check(extra, allowed) {
  const result = spawnSync(process.execPath, ['next.config.ts'], {
    env: { NODE_ENV: 'development', NEXT_PUBLIC_APP_ENV: 'dev',
      NEXT_PUBLIC_SUPABASE_URL: 'https://zumzvmeewcdsihecwuck.supabase.co',
      NEXT_PUBLIC_SUPABASE_ANON_KEY: 'sb_publishable_fake', ...extra },
    encoding: 'utf8',
  });
  if (allowed) assert.equal(result.status, 0, result.stderr);
  else assert.match(result.stderr, /Configuration DEV refusée/, JSON.stringify(extra));
}
check({}, true);
check({ NODE_ENV: 'production', VERCEL_ENV: 'preview', VERCEL_GIT_COMMIT_REF: 'develop' }, true);
check({ NEXT_PUBLIC_SUPABASE_URL: 'https://example.invalid' });
check({ NEXT_PUBLIC_SUPABASE_ANON_KEY: '' });
check({ NEXT_PUBLIC_APP_ENV: '' });
check({ VERCEL_ENV: 'production' });
for (const key of ['ANTHROPIC_API_KEY','RESEND_API_KEY','SUPABASE_SERVICE_ROLE_KEY','CRON_SECRET']) {
  check({ [key]: 'dummy' });
}
const shared = { NODE_ENV: 'production', VERCEL_ENV: 'preview', VERCEL_GIT_COMMIT_REF: 'develop',
  DEV_MAIL_GATEWAY_TOKEN: 'dummy', RESEND_API_KEY: 'shared-test' };
check(shared, true);
check({ ...shared, DEV_MAIL_GATEWAY_TOKEN: ' ' });
check({ ...shared, VERCEL_GIT_COMMIT_REF: 'feature' });
check({ ...shared, VERCEL_ENV: 'development' });
check({ ...shared, VERCEL_ENV: 'production' });
check({ ...shared, NEXT_PUBLIC_SUPABASE_URL: 'https://bznztsufkektfabevojb.supabase.co' });
for (const key of ['ANTHROPIC_API_KEY','SUPABASE_SERVICE_ROLE_KEY','CRON_SECRET']) {
  check({ ...shared, [key]: 'dummy' });
}
const importShared = { NODE_ENV: 'production', VERCEL_ENV: 'preview', VERCEL_GIT_COMMIT_REF: 'develop',
  DEV_IMPORT_LISTING_AI: 'shared', ANTHROPIC_API_KEY: 'test-ai' };
check(importShared, true);
check({ ...shared, ...importShared }, true);
check({ ...importShared, VERCEL_GIT_COMMIT_REF: 'feature' });
check({ ...importShared, VERCEL_ENV: 'production' });
check({ ...importShared, VERCEL_ENV: 'development' });
check({ ...importShared, ANTHROPIC_API_KEY: '' });
check({ ...importShared, SUPABASE_SERVICE_ROLE_KEY: 'dummy' });
check({ ...importShared, CRON_SECRET: 'dummy' });
check({ ...importShared, NEXT_PUBLIC_SUPABASE_URL: 'https://example.invalid' });
const importDedicated = { ...importShared, DEV_IMPORT_LISTING_AI: 'dedicated',
  ANTHROPIC_API_KEY: '', DEV_IMPORT_ANTHROPIC_API_KEY: 'dev-ai' };
check(importDedicated, true);
check({ ...importDedicated, ANTHROPIC_API_KEY: 'dummy' });
check({ ...importDedicated, DEV_IMPORT_ANTHROPIC_API_KEY: '' });
check({ DEV_IMPORT_ANTHROPIC_API_KEY: 'dummy' });
console.log('DEV environment safeguards OK (including listing import)');
