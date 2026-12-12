const { execFileSync, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const root = path.resolve(__dirname, '..');
const packageJson = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const plugin = JSON.parse(fs.readFileSync(path.join(root, 'src/plugin.json'), 'utf8'));
const cliArguments = process.argv.slice(2);
const useDocker = cliArguments.includes('--docker');
const ciConfig = cliArguments.includes('--ci') ? path.join(__dirname, 'plugin-validator-ci.yml') : undefined;
const validatorImage = process.env.PLUGIN_VALIDATOR_IMAGE ?? 'grafana/plugin-validator-cli';
const archiveArgument = cliArguments.find((argument) => argument !== '--docker' && argument !== '--ci');
const archivePath = path.resolve(
  root,
  archiveArgument ?? path.join('artifacts', `${plugin.id}-${packageJson.version}.zip`)
);

if (!fs.existsSync(archivePath)) {
  throw new Error(`[validate-plugin] archive does not exist: ${archivePath}`);
}

const strictArguments = process.env.PLUGIN_VALIDATOR_STRICT === '1' ? ['-strict'] : [];
let snapshot;
try {
  let source = root;
  if (process.env.GITHUB_ACTIONS === 'true') {
    const head = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim();
    if (head !== process.env.GITHUB_SHA) {
      throw new Error(`[validate-plugin] checkout ${head} does not match GITHUB_SHA.`);
    }

    // Export the checked-out commit without .git, installed dependencies, or build outputs.
    snapshot = fs.mkdtempSync(path.join(os.tmpdir(), 'grafana-plugin-source-'));
    source = path.join(snapshot, 'source');
    fs.mkdirSync(source);
    const sourceArchive = path.join(snapshot, 'source.tar');
    execFileSync('git', ['archive', '--format=tar', '-o', sourceArchive, head], { cwd: root });
    execFileSync('tar', ['-xf', sourceArchive, '-C', source], { cwd: root });
    console.log(`[validate-plugin] Using checked-out source at ${head}`);
  }

  const sourceCodeUri = useDocker ? 'file:///source_code' : pathToFileURL(source).href;
  const containerConfig = '/plugin-validator-ci.yml';
  const command = useDocker ? 'docker' : 'npx';
  const args = useDocker
    ? [
        'run',
        '--pull=always',
        '--rm',
        '--platform',
        process.env.PLUGIN_VALIDATOR_PLATFORM ?? 'linux/amd64',
        '-v',
        `${archivePath}:/archive.zip:ro`,
        '-v',
        `${source}:/source_code:ro`,
        ...(snapshot ? [] : ['--tmpfs', '/source_code/node_modules']),
        ...(ciConfig ? ['-v', `${ciConfig}:${containerConfig}:ro`] : []),
        validatorImage,
        '-sourceCodeUri',
        sourceCodeUri,
        ...(ciConfig ? ['-config', containerConfig] : []),
        ...strictArguments,
        '/archive.zip',
      ]
    : [
        '-y',
        '@grafana/plugin-validator@latest',
        '-sourceCodeUri',
        sourceCodeUri,
        ...(ciConfig ? ['-config', ciConfig] : []),
        ...strictArguments,
        archivePath,
      ];

  const result = spawnSync(command, args, { cwd: root, stdio: 'inherit' });
  if (result.error) {
    throw result.error;
  }
  process.exitCode = result.status ?? 1;
} finally {
  if (snapshot) {
    fs.rmSync(snapshot, { recursive: true, force: true });
  }
}
