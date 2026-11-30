import { readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { getGuild } from './Database.js';
const modules = new Map();
export async function loadModules(client) {
  const dir = new URL('../modules/', import.meta.url);
  for (const file of await readdir(dir)) {
    if (!file.endsWith('.js')) continue;
    const mod = await import(new URL(file, dir));
    if (!mod.default?.id || typeof mod.default.setup !== 'function') { console.warn('[NAVARO] Skipping invalid module:', file); continue; }
    modules.set(mod.default.id, mod.default);
    await mod.default.setup(client);
    console.log('[NAVARO] Module loaded:', mod.default.id);
  }
}
export function getModules() { return [...modules.values()]; }
export function isModuleEnabled(guildId, moduleId) {
  const guild = getGuild(guildId);
  return Boolean(guild && !guild.locked && JSON.parse(guild.modules || '[]').includes(moduleId));
}
