'use strict';

// Runs a coding agent on a job folder. Confinement, outermost first: macOS sandbox
// (runner/agent-sandbox.sb.txt), the agent's own file-tool limits, and an environment without
// any project secret. The folder is outside the repo: OpenCode treats a whole git repo as its workspace.

const fs = require('fs');
const os = require('os');
const path = require('path');
const {spawn} = require('child_process');
const {REELS_DIR} = require('./check');

const HOME = os.homedir();
const PROFILE = path.join(REELS_DIR, 'runner', 'agent-sandbox.sb.txt');
const CLAUDE_BIN = process.env.CLAUDE_BIN || path.join(HOME, '.local', 'bin', 'claude');
const OPENCODE_BIN = process.env.OPENCODE_BIN || path.join(HOME, '.opencode', 'bin', 'opencode');
const AGENT_TIMEOUT_MS = 15 * 60 * 1000;

const agentEnv = (extra = {}) => ({
  HOME, USER: process.env.USER || os.userInfo().username, TMPDIR: os.tmpdir(), LANG: 'en_US.UTF-8',
  PATH: `/usr/local/bin:/opt/homebrew/bin:/usr/bin:/bin:${path.dirname(CLAUDE_BIN)}:${path.dirname(OPENCODE_BIN)}`,
  ...extra,
});

function runProcess(args, {cwd, input, env, timeoutMs, onSpawn}) {
  return new Promise((resolve) => {
    const child = spawn('/usr/bin/sandbox-exec', ['-D', `USER_HOME=${HOME}`, '-f', PROFILE, ...args], {cwd, env, stdio: ['pipe', 'pipe', 'pipe']});
    onSpawn?.(child);
    let stdout = '';
    let stderr = '';
    let timedOut = false;
    const timer = setTimeout(() => { timedOut = true; child.kill('SIGKILL'); }, timeoutMs);
    child.stdout.on('data', (d) => { if (stdout.length < 5e6) stdout += d; });
    child.stderr.on('data', (d) => { if (stderr.length < 1e5) stderr += d; });
    child.stdin.on('error', () => undefined);
    child.on('error', (err) => { clearTimeout(timer); resolve({code: -1, stdout, stderr: err.message, timedOut}); });
    child.on('close', (code) => { clearTimeout(timer); resolve({code, stdout, stderr, timedOut}); });
    child.stdin.end(input || '');
  });
}

const OUT_OF_CLAUDE = [
  /not logged in|run \/login|invalid api key|oauth token|authentication[_ ](?:error|failed)/i,
  /(?:usage|session|weekly|daily|hour|spending|opus|sonnet) limit|hit your (?:\w+ )?limit|limit (?:reached|will reset)|out of (?:extra )?(?:usage|tokens|credits)|credit balance/i,
];

/** Only these outcomes hand the job to the backup agent. Anything unclear stops it instead. */
function claudeUnavailable(result) {
  if (!result || result.is_error !== true) return false;
  if (result.subtype && result.subtype !== 'success') return false; // e.g. error_max_budget_usd
  if ([401, 429].includes(Number(result.api_error_status))) return true;
  const text = String(result.result || '');
  return text.length < 400 && OUT_OF_CLAUDE.some((re) => re.test(text));
}

async function runClaude({cwd, prompt, onSpawn}) {
  const args = [
    CLAUDE_BIN, '-p', '--restricted', '--tools', 'Read,Write,Edit,Glob,Grep', '--allowedTools', 'Edit(./Scene.tsx)',
    '--strict-mcp-config', '--no-session-persistence', '--permission-prompts', 'none', '--permission-mode', 'dontAsk',
    '--max-budget-usd', String(Number(process.env.VIDEO_MAX_USD) || 3), '--output-format', 'json',
  ];
  if (process.env.VIDEO_CLAUDE_MODEL) args.push('--model', process.env.VIDEO_CLAUDE_MODEL);
  const run = await runProcess(args, {cwd, input: prompt, env: agentEnv(), timeoutMs: AGENT_TIMEOUT_MS, onSpawn});
  let result = null;
  try { result = JSON.parse(run.stdout); } catch { /* reported below */ }
  const base = {agent: 'claude', model: Object.keys(result?.modelUsage || {}).join(', ') || process.env.VIDEO_CLAUDE_MODEL || null, costUsd: result?.total_cost_usd ?? null};
  if (run.timedOut) return {...base, ok: false, error: 'Claude took longer than 15 minutes.'};
  if (result && result.is_error === false && result.subtype === 'success' && run.code === 0) return {...base, ok: true};
  if (result?.subtype === 'error_max_budget_usd') return {...base, ok: false, error: 'Claude reached the spending cap for one call (VIDEO_MAX_USD).'};
  return {...base, ok: false, unavailable: claudeUnavailable(result), error: String(result?.result || result?.subtype || run.stderr || 'Claude failed.').slice(0, 400)};
}

const OPENCODE_CONFIG = {
  $schema: 'https://opencode.ai/config.json', share: 'disabled', autoupdate: false,
  permission: {
    '*': 'deny', read: 'allow', edit: {'*': 'deny', '*Scene.tsx': 'allow'}, glob: 'allow', grep: 'allow', list: 'allow',
    bash: 'deny', webfetch: 'deny', websearch: 'deny', task: 'deny', skill: 'deny', external_directory: 'deny',
  },
};

async function runOpenCode({cwd, prompt, configDir, onSpawn}) {
  const model = process.env.VIDEO_OPENCODE_MODEL || '';
  if (!model) return {agent: 'opencode', model: null, ok: false, error: 'No backup model is set (VIDEO_OPENCODE_MODEL).'};
  fs.mkdirSync(configDir, {recursive: true});
  const config = path.join(configDir, 'opencode.json');
  fs.writeFileSync(config, JSON.stringify(OPENCODE_CONFIG));
  const args = [OPENCODE_BIN, 'run', '--pure', '--format', 'json', '--dir', cwd, '-m', model, prompt];
  const run = await runProcess(args, {cwd, env: agentEnv({XDG_CONFIG_HOME: configDir, OPENCODE_CONFIG: config}), timeoutMs: AGENT_TIMEOUT_MS, onSpawn});
  const events = run.stdout.split('\n').flatMap((line) => { try { return [JSON.parse(line)]; } catch { return []; } });
  const failed = events.find((e) => e.type === 'error');
  const cost = events.reduce((sum, e) => sum + (Number(e.part?.cost) || 0), 0);
  const base = {agent: 'opencode', model, costUsd: cost || null};
  if (run.timedOut) return {...base, ok: false, error: 'OpenCode took longer than 15 minutes.'};
  if (run.code === 0 && !failed) return {...base, ok: true};
  return {...base, ok: false, error: (failed ? JSON.stringify(failed.error || failed) : run.stderr || 'OpenCode failed.').slice(0, 400)};
}

module.exports = {runClaude, runOpenCode, claudeUnavailable, agentEnv, OPENCODE_CONFIG};
