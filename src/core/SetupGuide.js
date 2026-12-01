import {
  ChannelType,
  PermissionFlagsBits,
  EmbedBuilder
} from 'discord.js';
import { getModules } from './ModuleManager.js';
import { db, getGuild, upsertGuild } from './Database.js';

const GUIDE_TOPIC = 'NAVARO_STUDIOS_README_AUTOMATIC_V1';
const creating = new Set();

function readSettings(guildId) {
  try { return JSON.parse(getGuild(guildId)?.settings || '{}'); }
  catch { return {}; }
}

function saveSettings(guildId, guildName, settings) {
  upsertGuild(guildId, guildName);
  db.prepare('UPDATE guilds SET settings=? WHERE guild_id=?').run(JSON.stringify(settings), guildId);
}

function guideEmbeds(guild) {
  const modules = getModules();
  const moduleLines = modules.map(module => '**' + module.name + '** · ' + (module.description || 'Servermodul'));
  const chunks = [];
  for (let index = 0; index < moduleLines.length; index += 8) {
    chunks.push(moduleLines.slice(index, index + 8).join('\n'));
  }

  const intro = new EmbedBuilder()
    .setTitle('Willkommen bei NAVARO Studios')
    .setDescription(
      'NAVARO ist ein modularer Discord-Bot für Community-, Gaming-, Creator- und Roleplay-Server.\n\n' +
      '**1. Zentrale Einrichtung**\n' +
      'Führe /setup aus. Dort kannst du Module aktivieren und alle Servereinstellungen an einer Stelle verwalten. Du brauchst Administratorrechte.\n\n' +
      '**2. Module aktivieren**\n' +
      'Wähle im ersten Menü die Funktionen aus, die dein Server verwenden soll. Änderungen werden sofort gespeichert und gelten nur für diesen Server.\n\n' +
      '**3. Einstellungen ändern**\n' +
      'Öffne im zweiten Menü einen Bereich, wähle Kanäle und Rollen aus oder bearbeite Texte und Filter. Es gibt keine separaten Konfigurationsbefehle pro Modul.\n\n' +
      '**4. Panels veröffentlichen**\n' +
      'Nachdem du ein Modul eingerichtet hast, kannst du seine öffentlichen Menüs mit /ticket-panel, /verify-panel oder /selfrole panel in einem passenden Kanal posten.\n\n' +
      '**5. Hilfe**\n' +
      'Mit /help erhältst du eine kurze Befehlsübersicht. Normale Funktionsbefehle wie /warn, /poll, /suggest, /bug, /report oder /rank bleiben direkt nutzbar, sofern das zugehörige Modul aktiviert ist.'
    )
    .addFields(
      { name: 'Wichtige Berechtigungen', value: 'Je nach Modulen benötigt NAVARO unter anderem Kanäle ansehen, Nachrichten senden, Einbettungen senden, Nachrichtenverlauf lesen, Kanäle verwalten, Rollen verwalten, Mitglieder moderieren, Nachrichten verwalten und Mitglieder verschieben.' },
      { name: 'Hinweis', value: 'Die Bot-Rolle muss oberhalb der Rollen liegen, die NAVARO vergeben oder verwalten soll. Die Einstellungen werden getrennt pro Discord-Server gespeichert.' }
    )
    .setFooter({ text: 'Automatisch einmalig für ' + guild.name + ' erstellt' });

  const moduleEmbeds = chunks.map((chunk, index) => new EmbedBuilder()
    .setTitle(index === 0 ? 'Verfügbare Module' : 'Weitere Module')
    .setDescription(chunk));
  return [intro, ...moduleEmbeds].slice(0, 10);
}

export async function ensureSetupGuide(client, guild) {
  if (!guild?.id || creating.has(guild.id)) return false;
  creating.add(guild.id);

  try {
    upsertGuild(guild.id, guild.name);
    const settings = readSettings(guild.id);
    if (settings.setupGuideCreatedAt || settings.setupGuideChannelId) return false;

    const existing = guild.channels.cache.find(channel =>
      channel.type === ChannelType.GuildText && channel.topic === GUIDE_TOPIC
    );
    let channel = existing;

    if (!channel) {
      const botMember = await guild.members.fetchMe().catch(() => null);
      if (!botMember?.permissions.has(PermissionFlagsBits.ManageChannels)) {
        console.warn('[NAVARO] README channel could not be created; Manage Channels is missing in guild:', guild.id);
        return false;
      }

      channel = await guild.channels.create({
        name: 'navaro-readme',
        type: ChannelType.GuildText,
        topic: GUIDE_TOPIC,
        reason: 'NAVARO: einmaligen README- und Hilfe-Kanal erstellen',
        permissionOverwrites: [
          {
            id: guild.id,
            allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.ReadMessageHistory],
            deny: [
              PermissionFlagsBits.SendMessages,
              PermissionFlagsBits.SendMessagesInThreads,
              PermissionFlagsBits.CreatePublicThreads,
              PermissionFlagsBits.CreatePrivateThreads
            ]
          },
          {
            id: client.user.id,
            allow: [
              PermissionFlagsBits.ViewChannel,
              PermissionFlagsBits.SendMessages,
              PermissionFlagsBits.EmbedLinks,
              PermissionFlagsBits.ReadMessageHistory,
              PermissionFlagsBits.ManageChannels
            ]
          }
        ]
      });
    }

    try {
      if (!existing) await channel.send({ embeds: guideEmbeds(guild) });
      settings.setupGuideChannelId = channel.id;
      settings.setupGuideCreatedAt = new Date().toISOString();
      saveSettings(guild.id, guild.name, settings);
      console.log('[NAVARO] README channel created:', guild.id, channel.id);
      return true;
    } catch (error) {
      if (!existing) await channel.delete('NAVARO README konnte nicht veröffentlicht werden').catch(() => {});
      throw error;
    }
  } catch (error) {
    console.error('[NAVARO] README channel setup failed for guild ' + guild.id + ':', error);
    return false;
  } finally {
    creating.delete(guild.id);
  }
}
