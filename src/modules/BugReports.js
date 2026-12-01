import {
  Events,
  SlashCommandBuilder,
  PermissionFlagsBits,
  ChannelType
} from 'discord.js';
import { isModuleEnabled } from '../core/ModuleManager.js';
import { db, getGuild, upsertGuild } from '../core/Database.js';
import { createGuildEmbed } from '../core/Embed.js';

const bugCommand = new SlashCommandBuilder()
  .setName('bug')
  .setDescription('Meldet einen Fehler oder eine technische Störung')
  .addStringOption((option) => option
    .setName('beschreibung')
    .setDescription('Was ist passiert?')
    .setMinLength(10)
    .setMaxLength(1500)
    .setRequired(true));

const configCommand = new SlashCommandBuilder()
  .setName('bug-config')
  .setDescription('Konfiguriert den Bugmeldekanal und die Teamrolle')
  .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
  .addChannelOption((option) => option
    .setName('kanal')
    .setDescription('Kanal für Bugmeldungen')
    .addChannelTypes(ChannelType.GuildText)
    .setRequired(true))
  .addRoleOption((option) => option
    .setName('teamrolle')
    .setDescription('Rolle, die neue Bugs melden soll')
    .setRequired(false));

const statusCommand = new SlashCommandBuilder()
  .setName('bug-status')
  .setDescription('Ändert den Bearbeitungsstatus einer Bugmeldung')
  .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
  .addIntegerOption((option) => option.setName('id').setDescription('Bug-ID').setMinValue(1).setRequired(true))
  .addStringOption((option) => option
    .setName('status')
    .setDescription('Neuer Status')
    .setRequired(true)
    .addChoices(
      { name: 'Neu', value: 'new' },
      { name: 'In Bearbeitung', value: 'in_progress' },
      { name: 'Behoben', value: 'fixed' },
      { name: 'Abgelehnt', value: 'rejected' }
    ));

const statusLabels = {
  new: 'Neu',
  in_progress: 'In Bearbeitung',
  fixed: 'Behoben',
  rejected: 'Abgelehnt'
};

function readSettings(guildId) {
  try {
    return JSON.parse(getGuild(guildId)?.settings || '{}');
  } catch {
    return {};
  }
}

function bugEmbed(guildId, row) {
  return createGuildEmbed(guildId, {
    title: `Bugmeldung #${row.id}`,
    description: row.content,
    fields: [
      { name: 'Gemeldet von', value: `<@${row.author_id}>`, inline: true },
      { name: 'Status', value: statusLabels[row.status] || row.status, inline: true }
    ],
    timestamp: true
  });
}

export default {
  id: 'bugs',
  name: 'Bugmeldungen',
  description: 'Bugmeldungen mit Team-Ping, automatischem Thread und Statusverwaltung',
  commands: [bugCommand.toJSON(), configCommand.toJSON(), statusCommand.toJSON()],

  async setup(client) {
    client.on(Events.InteractionCreate, async (interaction) => {
      if (!interaction.isChatInputCommand() || !['bug', 'bug-config', 'bug-status'].includes(interaction.commandName)) return;
      if (!interaction.inGuild()) {
        return interaction.reply({ content: 'Bugmeldungen sind nur auf einem Server verfügbar.', ephemeral: true });
      }
      if (!isModuleEnabled(interaction.guildId, 'bugs')) {
        return interaction.reply({ content: 'Aktiviere zuerst das Bugmeldemodul über /setup.', ephemeral: true });
      }

      try {
        if (interaction.commandName === 'bug-config') {
          if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
            return interaction.reply({ content: 'Du benötigst „Server verwalten“.', ephemeral: true });
          }
          const channel = interaction.options.getChannel('kanal', true);
          const teamRole = interaction.options.getRole('teamrolle');
          upsertGuild(interaction.guildId, interaction.guild.name);
          const settings = readSettings(interaction.guildId);
          settings.bugChannelId = channel.id;
          settings.bugTeamRoleId = teamRole?.id || null;
          db.prepare('UPDATE guilds SET settings = ? WHERE guild_id = ?')
            .run(JSON.stringify(settings), interaction.guildId);
          return interaction.reply({ content: `Bugmeldekanal gespeichert: ${channel}.`, ephemeral: true });
        }

        if (interaction.commandName === 'bug-status') {
          if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
            return interaction.reply({ content: 'Du benötigst „Server verwalten“.', ephemeral: true });
          }
          const id = interaction.options.getInteger('id', true);
          const status = interaction.options.getString('status', true);
          const record = db.prepare('SELECT * FROM bug_reports WHERE guild_id = ? AND id = ?')
            .get(interaction.guildId, id);
          if (!record) return interaction.reply({ content: 'Diese Bugmeldung wurde nicht gefunden.', ephemeral: true });

          db.prepare('UPDATE bug_reports SET status = ?, updated_at = ? WHERE guild_id = ? AND id = ?')
            .run(status, new Date().toISOString(), interaction.guildId, id);

          const channel = await interaction.guild.channels.fetch(record.channel_id).catch(() => null);
          const message = channel?.messages
            ? await channel.messages.fetch(record.message_id).catch(() => null)
            : null;
          if (message) {
            await message.edit({ embeds: [bugEmbed(interaction.guildId, { ...record, status })] })
              .catch((error) => console.error('[NAVARO] Bug message update failed:', error));
          }
          return interaction.reply({ content: `Bugmeldung #${id}: Status auf „${statusLabels[status]}“ gesetzt.`, ephemeral: true });
        }

        const settings = readSettings(interaction.guildId);
        if (!settings.bugChannelId) {
          return interaction.reply({ content: 'Der Bugmeldekanal wurde noch nicht eingerichtet. Das Team kann /bug-config nutzen.', ephemeral: true });
        }
        const target = await interaction.guild.channels.fetch(settings.bugChannelId).catch(() => null);
        if (!target?.isTextBased() || typeof target.send !== 'function') {
          return interaction.reply({ content: 'Der konfigurierte Bugmeldekanal ist nicht verfügbar.', ephemeral: true });
        }

        await interaction.deferReply({ ephemeral: true });
        const content = interaction.options.getString('beschreibung', true).trim();
        const now = new Date().toISOString();
        const inserted = db.prepare(`
          INSERT INTO bug_reports (guild_id, author_id, channel_id, content, status, created_at, updated_at)
          VALUES (?, ?, ?, ?, 'new', ?, ?)
        `).run(interaction.guildId, interaction.user.id, target.id, content, now, now);
        const id = Number(inserted.lastInsertRowid);
        const record = { id, author_id: interaction.user.id, content, status: 'new' };
        const teamPing = settings.bugTeamRoleId ? `<@&${settings.bugTeamRoleId}> Neue Bugmeldung #${id}` : `Neue Bugmeldung #${id}`;

        try {
          const message = await target.send({
            content: teamPing,
            embeds: [bugEmbed(interaction.guildId, record)],
            allowedMentions: { roles: settings.bugTeamRoleId ? [settings.bugTeamRoleId] : [] }
          });
          let threadId = null;
          try {
            const thread = await message.startThread({
              name: `Bug · #${id}`,
              autoArchiveDuration: 1440
            });
            threadId = thread.id;
          } catch (error) {
            console.error('[NAVARO] Bug thread creation failed:', error);
          }
          db.prepare('UPDATE bug_reports SET message_id = ?, thread_id = ? WHERE id = ?')
            .run(message.id, threadId, id);
          return interaction.editReply({ content: `Deine Bugmeldung wurde eingereicht: ${message.url}` });
        } catch (error) {
          db.prepare('DELETE FROM bug_reports WHERE id = ?').run(id);
          throw error;
        }
      } catch (error) {
        console.error('[NAVARO] Bugs module error:', error);
        const message = 'Die Bugmeldung konnte nicht verarbeitet werden. Prüfe die Kanalrechte und versuche es erneut.';
        if (interaction.deferred) await interaction.editReply({ content: message }).catch(() => {});
        else if (!interaction.replied) await interaction.reply({ content: message, ephemeral: true }).catch(() => {});
      }
    });
  }
};
