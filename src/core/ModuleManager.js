import { readdir } from 'node:fs/promises';
import { getGuild } from './Database.js';

const modules = new Map();

export async function loadModules(client) {
  const dir = new URL('../modules/', import.meta.url);
  const files = (await readdir(dir)).filter((file) => file.endsWith('.js')).sort();

  for (const file of files) {
    let definition;
    try {
      const imported = await import(new URL(file, dir));
      definition = imported.default;

      if (!definition?.id || typeof definition.setup !== 'function') {
        console.warn('[NAVARO] Ungültiges Modul übersprungen:', file);
        continue;
      }
      if (modules.has(definition.id)) {
        console.warn('[NAVARO] Doppelte Modul-ID übersprungen:', definition.id);
        continue;
      }

      // Publish a module only after its event handlers have been initialized.
      await definition.setup(client);
      modules.set(definition.id, definition);
      console.log('[NAVARO] Modul geladen:', definition.id);
    } catch (error) {
      console.error(`[NAVARO] Modul ${file} konnte nicht geladen werden:`, error);
    }
  }
}

export function getModules() {
  return [...modules.values()];
}

export function isModuleEnabled(guildId, moduleId) {
  if (!guildId) return false;
  const guild = getGuild(guildId);
  if (!guild || guild.locked) return false;

  try {
    return JSON.parse(guild.modules || '[]').includes(moduleId);
  } catch {
    console.error('[NAVARO] Ungültige Modulauswahl für Server:', guildId);
    return false;
  }
}
