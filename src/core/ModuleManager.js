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
