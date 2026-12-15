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
console.log('10 checks OK');
