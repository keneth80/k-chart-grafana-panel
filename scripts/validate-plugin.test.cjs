const assert = require('node:assert/strict');
const { execFileSync, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');

test('validates only the checked-out commit in GitHub Actions', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'kchart-validator-test-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const inRepo = (...parts) => path.join(root, ...parts);
  for (const directory of ['scripts', 'src']) {
    fs.mkdirSync(inRepo(directory));
  }
  const script = inRepo('scripts', 'validate-plugin.cjs');
  fs.copyFileSync(path.join(__dirname, 'validate-plugin.cjs'), script);
  fs.writeFileSync(inRepo('package.json'), '{"version":"1.1.2"}');
  fs.writeFileSync(inRepo('src', 'plugin.json'), '{"id":"example-kchart-panel"}');
  fs.writeFileSync(inRepo('src', 'marker'), 'committed');
  const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();
  git('init', '--quiet');
  git('add', '.');
  git(
    '-c',
    'user.name=Test',
    '-c',
    'user.email=test@example.com',
    'commit',
    '--quiet',
    '--no-gpg-sign',
    '-m',
    'Fixture'
  );
  const sha = git('rev-parse', 'HEAD');
  fs.writeFileSync(inRepo('src', 'marker'), 'modified');
  fs.writeFileSync(inRepo('untracked.txt'), 'not part of the source');
  fs.writeFileSync(inRepo('package.zip'), '');

  const bin = inRepo('bin');
  fs.mkdirSync(bin);
  fs.writeFileSync(
    path.join(bin, 'docker'),
    `#!/usr/bin/env node
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const args = process.argv.slice(2);
const suffix = ':/source_code:ro';
const mount = args.find((arg) => arg.endsWith(suffix));
assert.ok(mount);
const source = mount.slice(0, -suffix.length);
assert.equal(args[args.indexOf('-sourceCodeUri') + 1], 'file:///source_code');
assert.equal(fs.readFileSync(path.join(source, 'src', 'marker'), 'utf8'), 'committed');
for (const excluded of ['.git', 'untracked.txt', 'package.zip']) {
  assert.equal(fs.existsSync(path.join(source, excluded)), false);
}
assert.equal(args.includes('-strict'), true);
assert.equal(args.includes('-config'), false);
console.log('snapshot=' + source);
`,
    { mode: 0o755 }
  );

  const run = (expected) =>
    spawnSync(process.execPath, [script, '--docker', 'package.zip'], {
      cwd: root,
      encoding: 'utf8',
      env: {
        ...process.env,
        GITHUB_ACTIONS: 'true',
        GITHUB_SHA: expected,
        PLUGIN_VALIDATOR_STRICT: '1',
        PATH: [bin, path.dirname(process.execPath), process.env.PATH].join(path.delimiter),
      },
    });
  const matching = run(sha);
  assert.equal(matching.status, 0, matching.stderr);
  assert.ok(matching.stdout.includes(`Using checked-out source at ${sha}`));
  const snapshot = matching.stdout.match(/^snapshot=(.+)$/m)?.[1];
  assert.ok(snapshot);
  assert.equal(fs.existsSync(path.dirname(snapshot)), false);

  const mismatched = run('0'.repeat(40));
  assert.notEqual(mismatched.status, 0);
  assert.match(mismatched.stderr, /does not match GITHUB_SHA/);
  assert.doesNotMatch(mismatched.stdout, /snapshot=/);
});
