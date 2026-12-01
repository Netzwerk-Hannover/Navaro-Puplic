import { readdir } from 'node:fs/promises';
import { db, getGuild, initializeDatabase, upsertGuild } from '../src/core/Database.js';
import { isModuleEnabled, filterPublicCommands, getHiddenConfigCommandNames } from '../src/core/ModuleManager.js';
import { handleSetupInteraction } from '../src/core/SetupDashboard.js';
import { ensureSetupGuide } from '../src/core/SetupGuide.js';
import { validateSetupUiBuilders } from '../src/core/SetupDashboard.js';

const directory = new URL('../src/modules/', import.meta.url);
const files = (await readdir(directory)).filter(file => file.endsWith('.js')).sort();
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
const allModuleCommandNames = new Set();
for (const module of definitions) {
  if (moduleIds.has(module.id)) throw new Error('Duplicate module ID: ' + module.id);
  moduleIds.add(module.id);
  for (const command of module.commands || []) {
    if (!command?.name) throw new Error('Invalid command definition in module: ' + module.id);
    if (allModuleCommandNames.has(command.name)) throw new Error('Duplicate module slash command: /' + command.name);
    allModuleCommandNames.add(command.name);
  }
}

const hiddenConfigCommands = new Set(getHiddenConfigCommandNames());
const publicCommands = filterPublicCommands(definitions.flatMap(module => module.commands || []));
const commandNames = new Set(['setup', 'help', 'owner']);
for (const command of publicCommands) {
  if (hiddenConfigCommands.has(command.name)) throw new Error('Configuration command leaked into slash command registration: /' + command.name);
  if (commandNames.has(command.name)) throw new Error('Duplicate public slash command: /' + command.name);
  commandNames.add(command.name);
}
if (!publicCommands.some(command => command.name === 'ticket-panel')) throw new Error('Ticket panel action command is missing');
if (!publicCommands.some(command => command.name === 'selfrole')) throw new Error('Selfrole panel action command is missing');

if (typeof handleSetupInteraction !== 'function') throw new Error('Unified /setup interaction handler is missing');
if (typeof ensureSetupGuide !== 'function') throw new Error('One-time README channel handler is missing');

initializeDatabase();
const uiCheck = validateSetupUiBuilders(definitions);
if (uiCheck.pages !== 15 || uiCheck.modals !== 5) throw new Error('Unified setup UI validation did not cover all settings pages and modals');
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
    + commandNames.size + ' public slash commands, one unified /setup dashboard (' + uiCheck.pages + ' pages, ' + uiCheck.modals + ' modals), '
    + 'one-time README handler, persistent schema and multi-server module isolation.'
  );
} finally {
  db.prepare('DELETE FROM guilds WHERE guild_id IN (?, ?)').run(guildA, guildB);
  db.close();
}
