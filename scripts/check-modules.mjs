import { readdir } from 'node:fs/promises';
import { db, getGuild, initializeDatabase, upsertGuild } from '../src/core/Database.js';
import { isModuleEnabled } from '../src/core/ModuleManager.js';

const directory = new URL('../src/modules/', import.meta.url);
const files = (await readdir(directory)).filter((file) => file.endsWith('.js')).sort();
const definitions = [];

for (const file of files) {
  const imported = await import(new URL(file, directory));
  const module = imported.default;
  if (!module?.id || !module?.name || typeof module.setup !== 'function') {
    throw new Error('Invalid module definition: ' + file);
  }
  definitions.push(module);
}

const moduleIds = new Set();
const commandNames = new Set(['setup', 'help', 'owner']);
for (const module of definitions) {
  if (moduleIds.has(module.id)) throw new Error('Duplicate module ID: ' + module.id);
  moduleIds.add(module.id);
  for (const command of module.commands || []) {
    if (!command?.name) throw new Error('Invalid command definition in module: ' + module.id);
    if (commandNames.has(command.name)) throw new Error('Duplicate slash command: /' + command.name);
    commandNames.add(command.name);
  }
}

initializeDatabase();
const tables = new Set(
  db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map(row => row.name)
);
for (const table of [
  'guilds', 'tickets', 'ticket_feedback', 'moderation_cases', 'suggestions', 'reports',
  'faq_entries', 'reminders', 'polls', 'giveaways', 'member_stats', 'birthdays'
]) {
  if (!tables.has(table)) throw new Error('Missing database table: ' + table);
}
const ticketColumns = new Set(db.prepare('PRAGMA table_info(tickets)').all().map(column => column.name));
if (!ticketColumns.has('claimed_by')) throw new Error('Missing tickets.claimed_by migration');

const guildA = 'quality-check-a-' + process.pid;
const guildB = 'quality-check-b-' + process.pid;

try {
  upsertGuild(guildA, 'Quality Check A');
  upsertGuild(guildB, 'Quality Check B');

  db.prepare('UPDATE guilds SET modules=? WHERE guild_id=?').run(JSON.stringify(['moderation']), guildA);
  db.prepare('UPDATE guilds SET modules=? WHERE guild_id=?').run(JSON.stringify([]), guildB);

  if (!isModuleEnabled(guildA, 'moderation')) throw new Error('Enabled module did not activate on its server');
  if (isModuleEnabled(guildB, 'moderation')) throw new Error('Module activation leaked between servers');

  db.prepare('UPDATE guilds SET locked=1 WHERE guild_id=?').run(guildA);
  if (isModuleEnabled(guildA, 'moderation')) throw new Error('Locked server can still use modules');

  console.log(
    'Quality checks passed: ' + definitions.length + ' modules, '
    + commandNames.size + ' unique slash commands, persistent schema and multi-server module isolation.'
  );
} finally {
  db.prepare('DELETE FROM guilds WHERE guild_id IN (?, ?)').run(guildA, guildB);
  db.close();
}
