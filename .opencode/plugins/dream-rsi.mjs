// dream-rsi — OpenCode plugin.
//
// Implements the Dream-RSI method (2026, "Recursive Self-Improvement through
// Evolving Worlds") as a coding workflow: task attempts form a recorded tree
// (branches x attempts), the recorded history is a replay simulator, and an
// explicit exploration policy (.dream/policy.md) is rewritten from replay
// evidence instead of guesswork.
//
// Three behaviors, in the shape of a typical opencode skill pack:
//   1. Injects a compact exploration-discipline ruleset into every chat's
//      system prompt at the active level (off by default, /dream switches).
//   2. Registers the /dream* commands so they work from an npm install.
//   3. Registers the skills directory.
//
// One default export serves both plugin APIs: V2 reads `id` + `setup`, V1
// calls `server()`.

import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const require = createRequire(import.meta.url);
const { parseCommandFile, parseSkillFile } = require('./frontmatter.cjs');

// Levels live beside opencode's config, like the usual opencode skill packs.
const statePath = path.join(
  process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config'),
  'opencode',
  '.dream-rsi-active',
);

const LEVELS = new Set(['lite', 'full', 'ultra']);
const DEFAULT_MODE = 'full';

function normalizeMode(mode) {
  const m = String(mode == null ? '' : mode).trim().toLowerCase();
  return LEVELS.has(m) ? m : null;
}

function defaultModePath() {
  return path.join(
    process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config'),
    'opencode',
    '.dream-rsi-default',
  );
}

function getDefaultMode() {
  try {
    const saved = String(fs.readFileSync(defaultModePath(), 'utf8')).trim().toLowerCase();
    // 'off' is a valid saved default (new sessions start silenced); it is not
    // a level, so it must be checked before normalizeMode rejects it.
    if (saved === 'off') return 'off';
    const level = normalizeMode(saved);
    if (level) return level;
  } catch (e) { /* no saved default */ }
  try {
    return normalizeMode(fs.readFileSync(statePath, 'utf8')) || DEFAULT_MODE;
  } catch (e) {
    return DEFAULT_MODE;
  }
}

function writeDefaultMode(mode) {
  const wanted = String(mode == null ? '' : mode).trim().toLowerCase();
  const m = wanted === 'off' ? 'off' : normalizeMode(wanted);
  if (!m) return null;
  fs.mkdirSync(path.dirname(defaultModePath()), { recursive: true });
  fs.writeFileSync(defaultModePath(), m);
  return m;
}

function readMode() {
  try {
    const m = String(fs.readFileSync(statePath, 'utf8')).trim().toLowerCase();
    if (m === 'off') return 'off';
    return normalizeMode(m);
  } catch (e) {
    return null;
  }
}

function writeMode(mode) {
  fs.mkdirSync(path.dirname(statePath), { recursive: true });
  fs.writeFileSync(statePath, mode);
}

// /dream [lite|full|ultra|off] switches the always-on level. /dream default
// <level|off> saves the default for new sessions (off starts them silenced).
// /dream status reports the active level. Bare /dream turns it on (or
// reports the level). Anything else is a round to run: the text goes to the
// dream skill's template as $ARGUMENTS.
function isLevelCommand(args) {
  const wanted = String(args == null ? '' : args).trim();
  if (!wanted) return true;
  const [first, second] = wanted.toLowerCase().split(/\s+/);
  if (LEVELS.has(first) || first === 'off') return true;
  if (first === 'default') return true;
  if (first === 'status') return true;
  return false;
}

// Persists a level change and returns the status line for the caller to
// surface (V2 sends it as a synthetic transcript message, V1 logs it).
function persistMode(args) {
  const wanted = String(args == null ? '' : args).trim();
  const active = () => readMode() || getDefaultMode();
  if (firstWord(wanted) === 'status') {
    return 'dream ' + active();
  }
  if (firstWord(wanted) === 'default') {
    const second = wanted.split(/\s+/)[1];
    if (!second) {
      return 'dream default ' + getDefaultMode();
    }
    const saved = writeDefaultMode(second);
    return saved ? 'dream default ' + saved : null;
  }
  if (!wanted) {
    if (active() !== 'off') {
      return 'dream ' + active();
    }
    writeMode(getDefaultMode() === 'off' ? 'full' : getDefaultMode());
    return 'dream ' + active();
  }
  // isLevelCommand routes by first word, so the level is that word; trailing
  // words ("off please", "lite now") must not turn the switch into a no-op.
  const word = firstWord(wanted).toLowerCase();
  if (word === 'off') {
    writeMode('off');
    return 'dream off';
  }
  const mode = normalizeMode(word);
  if (!mode) return null;
  writeMode(mode);
  return 'dream ' + mode;
}

function firstWord(s) {
  return s.split(/\s+/)[0] || '';
}

function readCommands() {
  const dir = path.join(__dirname, '..', 'command');
  try {
    return fs.readdirSync(dir)
      .filter((file) => file.endsWith('.md'))
      .map((file) => {
        const parsed = parseCommandFile(path.join(dir, file));
        return parsed && { name: path.basename(file, '.md'), ...parsed };
      })
      .filter(Boolean);
  } catch (e) {
    return [];
  }
}

function readSkills() {
  const dir = path.resolve(__dirname, '../../skills');
  try {
    return fs.readdirSync(dir, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => {
        const file = path.join(dir, entry.name, 'SKILL.md');
        const parsed = parseSkillFile(file);
        return parsed && {
          id: entry.name,
          name: parsed.name || entry.name,
          description: parsed.description,
          path: file,
          content: parsed.body,
        };
      })
      .filter(Boolean);
  } catch (e) {
    return [];
  }
}

function withArguments(template, input) {
  const text = String(input == null ? '' : input);
  if (template.includes('$ARGUMENTS')) return template.replaceAll('$ARGUMENTS', text);
  return text.trim() ? template + '\n\n' + text.trim() : template;
}

// The always-on ruleset, filtered by level. Compact: it rides along every turn.
function getRuleset(mode) {
  if (mode === 'lite') {
    return 'DREAM-RSI MODE ACTIVE — level: lite. Before non-trivial work, check the repo\'s .dream/history/, .dream/retired.md and .dream/policy.md for earlier rounds and retired moves on this task; never repeat a recorded failed mechanism for the same core-idea reason, never repeat a retired move (a good idea that failed on a specific bug may be retried once the bug is located). Off: "stop dream".';
  }
  const base = 'DREAM-RSI MODE ACTIVE — level: ' + mode + '. Switch: /dream lite|full|ultra. Off: "stop dream".\n\n' +
    'Recorded history is your world model. Before non-trivial work, read the repo\'s .dream/history/, .dream/retired.md (the pain list) and .dream/policy.md for earlier rounds on this task and trust measured results over what any proposal claims.\n\n' +
    '- Never repeat a recorded failed mechanism for the same core-idea reason. A good idea that failed on a specific implementation bug may be retried, but only once you have located the bug and hold a specific fix.\n' +
    '- Never repeat a move in .dream/retired.md: each entry is a measured, provenanced must-not. When a round surfaces new pain, extend the list before the round closes.\n' +
    '- Prefer several structurally different mechanisms over variations of one. If recent attempts cluster on one mechanism with flat results, that is a local optimum: change direction deliberately and say so.\n' +
    '- Record real outcomes, not intentions: when an approach fails, leave the mechanism, the measured result, and the reason (core idea vs implementation bug) where the next session will find it under .dream/history/.\n' +
    '- After a round of parallel attempts, run /dream-policy so the recorded tree re-weights the exploration policy.\n\n' +
    'Never cut: tests that gate correctness, error handling that prevents data loss, security, accessibility, anything the user asked for.';
  if (mode === 'ultra') {
    return base + '\n\n' +
      'Level ultra also questions the request: before building, push back on any part the need does not justify, and name the cheaper alternative you skipped.';
  }
  return base;
}

export default {
  id: 'dream-rsi',

  async setup(ctx) {
    const commands = readCommands();
    const skills = readSkills();

    await ctx.skill.transform((editor) => {
      for (const skill of skills) editor.add(skill);
    });

    await ctx.command.transform((editor) => {
      for (const command of commands) {
        editor.add({
          name: command.name,
          description: command.description,
          execute: async ({ sessionID, prompt, delivery }) => {
            if (command.name === 'dream' && isLevelCommand(prompt.text)) {
              // Nothing for the model to do here: persist, then show the
              // receipt in the transcript without scheduling a model turn.
              const status = persistMode(prompt.text);
              if (status) {
                await ctx.session.synthetic({ sessionID, text: status, resume: false });
              }
              return;
            }
            const withoutMentions = (items) => items?.map(({ mention, ...item }) => item);
            await ctx.session.prompt({
              ...prompt,
              sessionID,
              text: withArguments(command.template, prompt.text),
              files: withoutMentions(prompt.files),
              agents: withoutMentions(prompt.agents),
              skills: withoutMentions(prompt.skills),
              delivery,
            });
          },
        });
      }
    });

    const addRuleset = (event) => {
      const mode = readMode() || getDefaultMode();
      if (mode === 'off') return;
      event.system.push({ type: 'text', text: getRuleset(mode) });
    };
    await ctx.session.hook('context', addRuleset);
    await ctx.session.hook('compaction', addRuleset);
  },

  // OpenCode V1 (pre-2.0): same three behaviors on the V1 hook names.
  async server({ client } = {}) {
    const log = (level, message) => {
      try { client && client.app && client.app.log({ body: { service: 'dream-rsi', level, message } }); } catch (e) {}
    };

    return {
      config: async (config) => {
        if (!config.command) config.command = {};
        for (const command of readCommands()) {
          config.command[command.name] = { description: command.description, template: command.template };
        }
        config.skills = config.skills || {};
        config.skills.paths = config.skills.paths || [];
        const skillsDir = path.resolve(__dirname, '../../skills');
        if (!config.skills.paths.includes(skillsDir)) {
          config.skills.paths.push(skillsDir);
        }
      },

      'experimental.chat.system.transform': async (_input, output) => {
        const mode = readMode() || getDefaultMode();
        if (mode === 'off') return;
        const ruleset = getRuleset(mode);
        if (output.system.length > 0) {
          output.system[output.system.length - 1] += '\n\n' + ruleset;
        } else {
          output.system.push(ruleset);
        }
      },

      'command.execute.before': async (input) => {
        if (!input || input.command !== 'dream') return;
        if (isLevelCommand(input.arguments)) {
          const status = persistMode(input.arguments);
          if (status) log('info', status);
        }
      },
    };
  },
};
