// dream-rsi command-file and SKILL.md frontmatter parser.
// Kept in its own module so dream-rsi.mjs's only top-level export stays
// plugin-shaped (OpenCode's legacy loader treats every exported function as a
// plugin). Flat frontmatter only — the shape every shipped SKILL.md uses.

function parseCommandFile(filePath) {
  const fs = require('fs');
  const content = fs.readFileSync(filePath, 'utf8');
  const match = content.match(/^---\r?\n([\s\S]*?)\r?\n---[^\S\n]*\r?\n?([\s\S]*)$/);
  if (!match) return null;
  const description = match[1].match(/^description:\s*(.+)$/m)?.[1]?.trim();
  return { description, template: match[2].trim() };
}

function parseSkillFile(filePath) {
  const fs = require('fs');
  const content = fs.readFileSync(filePath, 'utf8');
  const match = content.match(/^---\r?\n([\s\S]*?)\r?\n---[^\S\n]*\r?\n?([\s\S]*)$/);
  if (!match) return null;
  return {
    name: match[1].match(/^name:\s*(.+)$/m)?.[1]?.trim(),
    description: match[1].match(/^description:\s*(.+)$/m)?.[1]?.trim(),
    body: match[2],
  };
}

module.exports = { parseCommandFile, parseSkillFile };
