import {
  Events,
  SlashCommandBuilder,
  PermissionFlagsBits,
  ChannelType
} from 'discord.js';
import { isModuleEnabled } from '../core/ModuleManager.js';
import { db, getGuild, upsertGuild } from '../core/Database.js';
import { createGuildEmbed } from '../core/Embed.js';

const command = new SlashCommandBuilder()
  .setName('logs-config')
  .setDescription('Konfiguriert das serverweite Ereignisprotokoll')
  .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
  .addChannelOption((option) => option
    .setName('kanal')
    .setDescription('Zielkanal für Ereignisprotokolle')
    .addChannelTypes(ChannelType.GuildText)
    .setRequired(true))
  .addBooleanOption((option) => option
    .setName('nachrichten')
    .setDescription('Nachrichteninhalte in Bearbeiten/Löschen-Logs aufnehmen (Standard: aus)')
    .setRequired(false));

function readSettings(guildId) {
  try {
    return JSON.parse(getGuild(guildId)?.settings || '{}');
  } catch {
    return {};
  }
}

async function sendLog(guild, title, description, fields = []) {
  if (!isModuleEnabled(guild.id, 'logs')) return;
  const settings = readSettings(guild.id);
  if (!settings.auditLogChannelId) return;

  const channel = await guild.channels.fetch(settings.auditLogChannelId).catch(() => null);
  if (!channel?.isTextBased() || typeof channel.send !== 'function') return;

  const embed = createGuildEmbed(guild.id, {
    title,
    description: String(description || '').slice(0, 4000),
    fields: fields.slice(0, 10).map((field) => ({
      name: String(field.name).slice(0, 256),
      value: String(field.value || '—').slice(0, 1024),
      inline: Boolean(field.inline)
    }))
  });
  await channel.send({ embeds: [embed], allowedMentions: { parse: [] } })
    .catch((error) => console.error('[NAVARO] Audit log send failed:', error));
}

function safeText(value, fallback = 'Nicht verfügbar') {
  const clean = String(value || '').trim();
  return clean ? clean.slice(0, 1000) : fallback;
}

export default {
  id: 'logs',
  name: 'Logs',
  description: 'Konfigurierbare Serverlogs für Mitglieder, Nachrichten, Rollen, Kanäle und Voice',
  commands: [command.toJSON()],

  async setup(client) {
    client.on(Events.InteractionCreate, async (interaction) => {
      if (!interaction.isChatInputCommand() || interaction.commandName !== 'logs-config') return;
      if (!interaction.inGuild()) {
        return interaction.reply({ content: 'Logs können nur auf einem Server konfiguriert werden.', ephemeral: true });
      }
      if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
        return interaction.reply({ content: 'Du benötigst „Server verwalten“.', ephemeral: true });
      }
      if (!isModuleEnabled(interaction.guildId, 'logs')) {
        return interaction.reply({ content: 'Aktiviere zuerst das Logs-Modul über /setup.', ephemeral: true });
      }

      const channel = interaction.options.getChannel('kanal', true);
      const includeContent = interaction.options.getBoolean('nachrichten') ?? false;
      upsertGuild(interaction.guildId, interaction.guild.name);
      const settings = readSettings(interaction.guildId);
      settings.auditLogChannelId = channel.id;
      settings.auditLogMessageContent = includeContent;
      db.prepare('UPDATE guilds SET settings = ? WHERE guild_id = ?')
        .run(JSON.stringify(settings), interaction.guildId);

      return interaction.reply({
        content: `Ereignisprotokoll gespeichert: ${channel}. Nachrichteninhalte: ${includeContent ? 'aktiviert' : 'deaktiviert'}.`,
        ephemeral: true
      });
    });

    client.on(Events.GuildMemberAdd, (member) => {
      void sendLog(member.guild, 'Mitglied beigetreten', `Nutzer: <@${member.id}>\nID: ${member.id}\nMitglieder: ${member.guild.memberCount}`);
    });

    client.on(Events.GuildMemberRemove, (member) => {
      void sendLog(member.guild, 'Mitglied verlassen', `Nutzer: ${member.user?.tag || member.id}\nID: ${member.id}\nMitglieder: ${Math.max(0, member.guild.memberCount - 1)}`);
    });

    client.on(Events.GuildMemberUpdate, (before, after) => {
      const oldRoles = new Set(before.roles.cache.keys());
      const newRoles = new Set(after.roles.cache.keys());
      const added = [...newRoles].filter((id) => !oldRoles.has(id));
      const removed = [...oldRoles].filter((id) => !newRoles.has(id));
      if (!added.length && !removed.length) return;

      const changes = [];
      if (added.length) changes.push(`Hinzugefügt: ${added.map((id) => `<@&${id}>`).join(', ')}`);
      if (removed.length) changes.push(`Entfernt: ${removed.map((id) => `<@&${id}>`).join(', ')}`);
      void sendLog(after.guild, 'Rollen geändert', `Mitglied: <@${after.id}>\n${changes.join('\n')}`);
    });

    client.on(Events.MessageDelete, async (message) => {
      try {
        if (!message.guild) return;
        const settings = readSettings(message.guild.id);
        const description = settings.auditLogMessageContent
          ? `Autor: ${message.author?.tag || 'Unbekannt'}\nKanal: <#${message.channelId}>\nInhalt: ${safeText(message.content)}`
          : `Autor: ${message.author?.tag || 'Unbekannt'}\nKanal: <#${message.channelId}>\nNachrichten-ID: ${message.id}`;
        await sendLog(message.guild, 'Nachricht gelöscht', description);
      } catch (error) {
        console.error('[NAVARO] Message delete log failed:', error);
      }
    });

    client.on(Events.MessageUpdate, async (before, after) => {
      try {
        if (!after.guild || before.content === after.content) return;
        const settings = readSettings(after.guild.id);
        const description = settings.auditLogMessageContent
          ? `Autor: ${after.author?.tag || 'Unbekannt'}\nKanal: <#${after.channelId}>\nVorher: ${safeText(before.content)}\nNachher: ${safeText(after.content)}`
          : `Autor: ${after.author?.tag || 'Unbekannt'}\nKanal: <#${after.channelId}>\nNachrichten-ID: ${after.id}`;
        await sendLog(after.guild, 'Nachricht bearbeitet', description);
      } catch (error) {
        console.error('[NAVARO] Message update log failed:', error);
      }
    });

    client.on(Events.ChannelCreate, (channel) => {
      if (channel.guild) void sendLog(channel.guild, 'Kanal erstellt', `Kanal: <#${channel.id}>\nName: ${channel.name}`);
    });

    client.on(Events.ChannelDelete, (channel) => {
      if (channel.guild) void sendLog(channel.guild, 'Kanal gelöscht', `Kanalname: ${channel.name}\nID: ${channel.id}`);
    });

    client.on(Events.ChannelUpdate, (before, after) => {
      if (!after.guild || before.name === after.name) return;
      void sendLog(after.guild, 'Kanal umbenannt', `Kanal-ID: ${after.id}\nVorher: ${before.name}\nNachher: ${after.name}`);
    });

    client.on(Events.GuildRoleCreate, (role) => {
      void sendLog(role.guild, 'Rolle erstellt', `Rolle: <@&${role.id}>\nName: ${role.name}`);
    });

    client.on(Events.GuildRoleDelete, (role) => {
      void sendLog(role.guild, 'Rolle gelöscht', `Name: ${role.name}\nID: ${role.id}`);
    });

    client.on(Events.GuildRoleUpdate, (before, after) => {
      if (before.name === after.name && before.color === after.color && before.permissions.bitfield === after.permissions.bitfield) return;
      void sendLog(after.guild, 'Rolle geändert', `Rolle: <@&${after.id}>\nName: ${before.name} → ${after.name}`);
    });

    client.on(Events.VoiceStateUpdate, (before, after) => {
      const guild = after.guild || before.guild;
      if (before.channelId === after.channelId) return;
      if (!before.channelId && after.channelId) {
        void sendLog(guild, 'Voice beigetreten', `Nutzer: <@${after.id}>\nKanal: <#${after.channelId}>`);
      } else if (before.channelId && !after.channelId) {
        void sendLog(guild, 'Voice verlassen', `Nutzer: <@${before.id}>\nKanal: <#${before.channelId}>`);
      } else {
        void sendLog(guild, 'Voice gewechselt', `Nutzer: <@${after.id}>\nVon: <#${before.channelId}>\nNach: <#${after.channelId}>`);
      }
    });
  }
};
