import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// The plugin computes its state paths once at module load, so the tests must
// point XDG_CONFIG_HOME at a temp dir before the first import. Without this,
// every test run reads and deletes the user's real active-level state file.
process.env.XDG_CONFIG_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'dream-rsi-test-'));
const statePath = path.join(process.env.XDG_CONFIG_HOME, 'opencode', '.dream-rsi-active');
const defaultPath = path.join(process.env.XDG_CONFIG_HOME, 'opencode', '.dream-rsi-default');

async function hooks() {
  const mod = await import('../.opencode/plugins/dream-rsi.mjs');
  return mod.default.server({});
}

async function systemWith(mode) {
  if (mode === null) {
    try { fs.unlinkSync(statePath); } catch (e) { /* absent */ }
  } else {
    fs.mkdirSync(path.dirname(statePath), { recursive: true });
    fs.writeFileSync(statePath, mode);
  }
  const h = await hooks();
  const out = { system: ['BASE'] };
  await h['experimental.chat.system.transform']({}, out);
  return out.system[0];
}

test('absent state falls back to the default level (full)', async () => {
  const s = await systemWith(null);
  assert.ok(s.includes('DREAM-RSI MODE ACTIVE — level: full'), s.slice(0, 80));
});

test('explicit off injects nothing', async () => {
  const s = await systemWith('off');
  assert.ok(!s.includes('DREAM-RSI'));
});

test('lite and ultra switch the ruleset', async () => {
  assert.ok((await systemWith('lite')).includes('level: lite'));
  assert.ok((await systemWith('ultra')).includes('level: ultra'));
  assert.ok((await systemWith('ultra')).includes('push back'));
});

test('garbage state falls back to the default level', async () => {
  const s = await systemWith('not-a-level');
  assert.ok(s.includes('level: full'), s.slice(0, 80));
});

test('/dream off persists off state and silences the ruleset', async () => {
  const h = await hooks();
  await h['command.execute.before']({ command: 'dream', arguments: 'off' });
  assert.equal(fs.readFileSync(statePath, 'utf8').trim(), 'off');
  const out = { system: ['BASE'] };
  await h['experimental.chat.system.transform']({}, out);
  assert.ok(!out.system[0].includes('DREAM-RSI'));
});

test('/dream full persists the level through the command hook', async () => {
  const h = await hooks();
  await h['command.execute.before']({ command: 'dream', arguments: 'full' });
  assert.equal(fs.readFileSync(statePath, 'utf8').trim(), 'full');
});

test('V2 /dream lite reports the switch in the transcript without a model turn', async () => {
  const commands = [];
  const prompts = [];
  const synthetics = [];
  const ctx = {
    skill: { transform: async (fn) => fn({ add: () => {} }) },
    command: { transform: async (fn) => fn({ add: (def) => commands.push(def) }) },
    session: {
      hook: async () => ({}),
      prompt: async (input) => { prompts.push(input); },
      synthetic: async (input) => { synthetics.push(input); },
    },
  };
  const plugin = (await import('../.opencode/plugins/dream-rsi.mjs')).default;
  await plugin.setup(ctx);
  const dream = commands.find((c) => c.name === 'dream');
  assert.ok(dream, 'dream command registered');
  await dream.execute({ sessionID: 's1', prompt: { text: 'lite' }, delivery: 'queue' });
  assert.equal(fs.readFileSync(statePath, 'utf8').trim(), 'lite');
  assert.deepEqual(synthetics, [{ sessionID: 's1', text: 'dream lite', resume: false }]);
  assert.equal(prompts.length, 0, 'level switch must not spend a model turn');
});

test('/dream default off is persisted and silences sessions with no active level', async () => {
  const h = await hooks();
  await h['command.execute.before']({ command: 'dream', arguments: 'default off' });
  assert.equal(fs.readFileSync(defaultPath, 'utf8').trim(), 'off');
  try { fs.unlinkSync(statePath); } catch (e) { /* absent */ }
  const out = { system: ['BASE'] };
  await h['experimental.chat.system.transform']({}, out);
  assert.ok(!out.system[0].includes('DREAM-RSI'), 'default off must silence new sessions');
  try { fs.unlinkSync(defaultPath); } catch (e) { /* absent */ }
});

test('bare /dream re-enables at full when the saved default is off', async () => {
  const h = await hooks();
  fs.writeFileSync(defaultPath, 'off');
  fs.writeFileSync(statePath, 'off');
  await h['command.execute.before']({ command: 'dream', arguments: '' });
  assert.equal(fs.readFileSync(statePath, 'utf8').trim(), 'full');
  try { fs.unlinkSync(defaultPath); } catch (e) { /* absent */ }
});

test('trailing words after the level still switch instead of a silent no-op', async () => {
  const h = await hooks();
  await h['command.execute.before']({ command: 'dream', arguments: 'off please' });
  assert.equal(fs.readFileSync(statePath, 'utf8').trim(), 'off');
  await h['command.execute.before']({ command: 'dream', arguments: 'lite now' });
  assert.equal(fs.readFileSync(statePath, 'utf8').trim(), 'lite');
});

