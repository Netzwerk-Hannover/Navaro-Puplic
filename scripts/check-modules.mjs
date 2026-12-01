import { readdir } from 'node:fs/promises';
import { db, getGuild, initializeDatabase, upsertGuild } from '../src/core/Database.js';
import { createGuildEmbed } from '../src/core/Embed.js';

const moduleDirectory = new URL('../src/modules/', import.meta.url);
const files = (await readdir(moduleDirectory)).filter((file) => file.endsWith('.js')).sort();
const definitions = [];

for (const file of files) {
  const imported = await import(new URL(file, moduleDirectory));
  const definition = imported.default;
  if (!definition?.id || typeof definition.setup !== 'function') {
    throw new Error('Invalid module definition: ' + file);
  }
  definitions.push(definition);
}

const moduleIds = new Set();
const commandNames = new Set(['setup', 'help', 'modules', 'design', 'owner', 'ping', 'invite', 'botinfo', 'serverinfo', 'userinfo']);
for (const definition of definitions) {
  if (moduleIds.has(definition.id)) throw new Error('Duplicate module id: ' + definition.id);
  moduleIds.add(definition.id);

  for (const command of definition.commands || []) {
    if (!command?.name) throw new Error('Invalid command in module ' + definition.id);
    if (commandNames.has(command.name)) throw new Error('Duplicate slash command: /' + command.name);
    commandNames.add(command.name);
  }
}

initializeDatabase();

const tables = new Set(
  db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all().map((row) => row.name)
);
if (!tables.has('moderation_cases')) throw new Error('Missing moderation_cases table');
for (const table of [
  'ticket_feedback', 'suggestions', 'bug_reports', 'faq_entries', 'applications', 'application_sessions',
  'support_requests', 'polls', 'birthdays', 'economy_accounts', 'economy_shop_items',
  'economy_inventory', 'economy_transactions', 'member_stats', 'rp_factions',
  'rp_faction_members', 'rp_duty_sessions'
]) {
  if (!tables.has(table)) throw new Error('Missing ' + table + ' table');
}

const ticketColumns = new Set(db.prepare('PRAGMA table_info(tickets)').all().map((column) => column.name));
if (!ticketColumns.has('claimed_by')) throw new Error('Missing tickets.claimed_by migration');

const guildId = 'quality-check-' + process.pid;
const previousColor = process.env.DEFAULT_EMBED_COLOR;
const previousEnabled = process.env.DEFAULT_EMBED_COLOR_ENABLED;
process.env.DEFAULT_EMBED_COLOR = '#005aff';
process.env.DEFAULT_EMBED_COLOR_ENABLED = 'true';

try {
  upsertGuild(guildId, 'NAVARO quality check');
  const colored = createGuildEmbed(guildId, { title: 'Color check' }).toJSON();
  if (colored.color !== 0x005aff) throw new Error('Default per-guild embed color is not #005aff');

  const settings = JSON.parse(getGuild(guildId).settings || '{}');
  settings.design = { colorEnabled: false };
  db.prepare('UPDATE guilds SET settings = ? WHERE guild_id = ?')
    .run(JSON.stringify(settings), guildId);

  const uncolored = createGuildEmbed(guildId, { title: 'No color check' }).toJSON();
  if (uncolored.color !== undefined) throw new Error('Disabled embed color still sets a fallback color');

  console.log('Quality checks passed: ' + definitions.length + ' modules, ' + commandNames.size + ' module commands, SQLite migrations and per-guild embed behavior.');
} finally {
  db.prepare('DELETE FROM guilds WHERE guild_id = ?').run(guildId);
  db.close();
  if (previousColor === undefined) delete process.env.DEFAULT_EMBED_COLOR;
  else process.env.DEFAULT_EMBED_COLOR = previousColor;
  if (previousEnabled === undefined) delete process.env.DEFAULT_EMBED_COLOR_ENABLED;
  else process.env.DEFAULT_EMBED_COLOR_ENABLED = previousEnabled;
}
