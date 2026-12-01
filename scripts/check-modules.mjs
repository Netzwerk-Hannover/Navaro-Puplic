import { readdir } from 'node:fs/promises';
import { db, getGuild, initializeDatabase, upsertGuild } from '../src/core/Database.js';
import { createGuildEmbed } from '../src/core/Embed.js';
import { isModuleEnabled } from '../src/core/ModuleManager.js';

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
const commandNames = new Set([
  'setup', 'help', 'modules', 'design', 'owner',
  'ping', 'invite', 'botinfo', 'serverinfo', 'userinfo'
]);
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
for (const table of [
  'moderation_cases', 'ticket_feedback', 'suggestions', 'bug_reports', 'faq_entries',
  'applications', 'application_sessions', 'support_requests', 'polls', 'birthdays',
  'economy_accounts', 'economy_shop_items', 'economy_inventory', 'economy_transactions',
  'member_stats', 'rp_factions', 'rp_faction_members', 'rp_duty_sessions'
]) {
  if (!tables.has(table)) throw new Error('Missing ' + table + ' table');
}

const ticketColumns = new Set(db.prepare('PRAGMA table_info(tickets)').all().map((column) => column.name));
if (!ticketColumns.has('claimed_by')) throw new Error('Missing tickets.claimed_by migration');

const guildA = 'quality-check-a-' + process.pid;
const guildB = 'quality-check-b-' + process.pid;
const previousColor = process.env.DEFAULT_EMBED_COLOR;
const previousEnabled = process.env.DEFAULT_EMBED_COLOR_ENABLED;
process.env.DEFAULT_EMBED_COLOR = '#005aff';
process.env.DEFAULT_EMBED_COLOR_ENABLED = 'true';

try {
  upsertGuild(guildA, 'NAVARO quality check A');
  upsertGuild(guildB, 'NAVARO quality check B');

  const defaultA = createGuildEmbed(guildA, { title: 'Color check A' }).toJSON();
  const defaultB = createGuildEmbed(guildB, { title: 'Color check B' }).toJSON();
  if (defaultA.color !== 0x005aff || defaultB.color !== 0x005aff) {
    throw new Error('Default per-guild embed color is not #005aff');
  }

  const settingsB = JSON.parse(getGuild(guildB).settings || '{}');
  settingsB.design = { color: '#ff0000', colorEnabled: true };
  db.prepare('UPDATE guilds SET settings = ? WHERE guild_id = ?')
    .run(JSON.stringify(settingsB), guildB);
  const updatedA = createGuildEmbed(guildA, { title: 'Isolation check A' }).toJSON();
  const updatedB = createGuildEmbed(guildB, { title: 'Isolation check B' }).toJSON();
  if (updatedA.color !== 0x005aff || updatedB.color !== 0xff0000) {
    throw new Error('Per-guild embed colors are not isolated');
  }

  const settingsA = JSON.parse(getGuild(guildA).settings || '{}');
  settingsA.design = { colorEnabled: false };
  db.prepare('UPDATE guilds SET settings = ? WHERE guild_id = ?')
    .run(JSON.stringify(settingsA), guildA);
  const uncolored = createGuildEmbed(guildA, { title: 'No color check' }).toJSON();
  if (uncolored.color !== undefined) throw new Error('Disabled embed color still sets a fallback color');

  db.prepare("UPDATE guilds SET modules = '[" + '"module-a"' + "]' WHERE guild_id = ?").run(guildA);
  db.prepare("UPDATE guilds SET modules = '[]' WHERE guild_id = ?").run(guildB);
  if (!isModuleEnabled(guildA, 'module-a') || isModuleEnabled(guildB, 'module-a')) {
    throw new Error('Per-guild module activation is not isolated');
  }
  db.prepare('UPDATE guilds SET locked = 1 WHERE guild_id = ?').run(guildA);
  if (isModuleEnabled(guildA, 'module-a')) throw new Error('Locked server can still use modules');

  console.log(
    'Quality checks passed: ' + definitions.length + ' modules, '
    + commandNames.size + ' unique slash commands, database migrations, '
    + 'server isolation, lock enforcement and embed design.'
  );
} finally {
  db.prepare('DELETE FROM guilds WHERE guild_id IN (?, ?)').run(guildA, guildB);
  db.close();
  if (previousColor === undefined) delete process.env.DEFAULT_EMBED_COLOR;
  else process.env.DEFAULT_EMBED_COLOR = previousColor;
  if (previousEnabled === undefined) delete process.env.DEFAULT_EMBED_COLOR_ENABLED;
  else process.env.DEFAULT_EMBED_COLOR_ENABLED = previousEnabled;
}
