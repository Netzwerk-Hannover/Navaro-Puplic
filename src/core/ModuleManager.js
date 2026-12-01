import { readdir } from 'node:fs/promises';
import { getGuild } from './Database.js';

const modules = new Map();

export async function loadModules(client) {
  const directory = new URL('../modules/', import.meta.url);
  const files = (await readdir(directory)).filter((file) => file.endsWith('.js')).sort();

  for (const file of files) {
    try {
      const imported = await import(new URL(file, directory));
      const definition = imported.default;

      if (!definition?.id || !definition?.name || typeof definition.setup !== 'function') {
        console.warn('[NAVARO] Invalid module definition, skipped:', file);
        continue;
      }
      if (modules.has(definition.id)) {
        console.warn('[NAVARO] Duplicate module ID, skipped:', definition.id);
        continue;
      }

      await definition.setup(client);
      modules.set(definition.id, definition);
      console.log('[NAVARO] Module loaded:', definition.id);
    } catch (error) {
      console.error(`[NAVARO] Module ${file} failed to initialize:`, error);
    }
  }
}

export function getModules() {
  return [...modules.values()];
}

const CONFIG_ONLY_COMMANDS = new Set([
  'ticket-config', 'welcome-config', 'leave-config', 'modlog', 'logs-config',
  'verify-config', 'suggestion-config', 'report-config', 'automod-config',
  'autorole', 'tempvoice-config', 'tempvoice-disable', 'stats-config',
  'level-config', 'birthday-config'
]);

// Server configuration is handled only through the central /setup dashboard.
export function filterPublicCommands(commands) {
  return commands.filter(command => !CONFIG_ONLY_COMMANDS.has(command.name));
}

export function getPublicCommands() {
  return filterPublicCommands(getModules().flatMap(module => module.commands || []));
}

export function getHiddenConfigCommandNames() {
  return [...CONFIG_ONLY_COMMANDS];
}

export function isModuleEnabled(guildId, moduleId) {
  if (!guildId || !moduleId) return false;

  const guild = getGuild(guildId);
  if (!guild || guild.locked) return false;

  try {
    const enabled = JSON.parse(guild.modules || '[]');
    return Array.isArray(enabled) && enabled.includes(moduleId);
  } catch (error) {
    console.error('[NAVARO] Invalid module selection for guild:', guildId, error);
    return false;
  }
}
