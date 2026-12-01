import {
  Events,
  SlashCommandBuilder,
  PermissionFlagsBits,
  ChannelType
} from 'discord.js';
import { isModuleEnabled } from '../core/ModuleManager.js';
import { db, getGuild, upsertGuild } from '../core/Database.js';
import { createGuildEmbed } from '../core/Embed.js';

const suggestCommand = new SlashCommandBuilder()
  .setName('suggest')
  .setDescription('Reicht einen Vorschlag für den Server ein')
  .addStringOption((option) => option
    .setName('text')
    .setDescription('Beschreibe deinen Vorschlag')
    .setMinLength(10)
    .setMaxLength(1500)
    .setRequired(true));

const configCommand = new SlashCommandBuilder()
  .setName('suggestion-config')
  .setDescription('Konfiguriert den Vorschlagskanal')
  .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
  .addChannelOption((option) => option
    .setName('kanal')
    .setDescription('Kanal für neue Vorschläge')
    .addChannelTypes(ChannelType.GuildText)
    .setRequired(true))
  .addRoleOption((option) => option
    .setName('teamrolle')
    .setDescription('Optionale Teamrolle')
    .setRequired(false));

const statusCommand = new SlashCommandBuilder()
  .setName('suggestion-status')
  .setDescription('Ändert den Status eines Vorschlags')
  .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
  .addIntegerOption((option) => option.setName('id').setDescription('Vorschlags-ID').setMinValue(1).setRequired(true))
  .addStringOption((option) => option
    .setName('status')
    .setDescription('Neuer Status')
    .setRequired(true)
    .addChoices(
      { name: 'Offen', value: 'pending' },
      { name: 'In Bearbeitung', value: 'review' },
      { name: 'Angenommen', value: 'accepted' },
      { name: 'Abgelehnt', value: 'rejected' },
      { name: 'Umgesetzt', value: 'implemented' }
    ));

const statusLabels = {
  pending: 'Offen',
  review: 'In Bearbeitung',
  accepted: 'Angenommen',
  rejected: 'Abgelehnt',
  implemented: 'Umgesetzt'
};

function readSettings(guildId) {
  try {
    return JSON.parse(getGuild(guildId)?.settings || '{}');
  } catch {
    return {};
  }
}

function suggestionEmbed(guildId, row) {
  return createGuildEmbed(guildId, {
    title: `Vorschlag #${row.id}`,
    description: row.content,
    fields: [
      { name: 'Eingereicht von', value: `<@${row.author_id}>`, inline: true },
      { name: 'Status', value: statusLabels[row.status] || row.status, inline: true }
    ],
    timestamp: true
  });
}

export default {
  id: 'suggestions',
  name: 'Vorschläge',
  description: 'Vorschläge mit Abstimmungsreaktionen, automatischem Diskussionsthread und Statusverwaltung',
  commands: [suggestCommand.toJSON(), configCommand.toJSON(), statusCommand.toJSON()],

  async setup(client) {
    client.on(Events.InteractionCreate, async (interaction) => {
      if (!interaction.isChatInputCommand() || !['suggest', 'suggestion-config', 'suggestion-status'].includes(interaction.commandName)) return;
      if (!interaction.inGuild()) {
        return interaction.reply({ content: 'Vorschläge sind nur auf einem Server verfügbar.', ephemeral: true });
      }
      if (!isModuleEnabled(interaction.guildId, 'suggestions')) {
        return interaction.reply({ content: 'Aktiviere zuerst das Vorschlagsmodul über /setup.', ephemeral: true });
      }

      try {
        if (interaction.commandName === 'suggestion-config') {
          if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
            return interaction.reply({ content: 'Du benötigst „Server verwalten“.', ephemeral: true });
          }
          const channel = interaction.options.getChannel('kanal', true);
          const teamRole = interaction.options.getRole('teamrolle');
          upsertGuild(interaction.guildId, interaction.guild.name);
          const settings = readSettings(interaction.guildId);
          settings.suggestionChannelId = channel.id;
          settings.suggestionTeamRoleId = teamRole?.id || null;
          db.prepare('UPDATE guilds SET settings = ? WHERE guild_id = ?')
            .run(JSON.stringify(settings), interaction.guildId);
          return interaction.reply({ content: `Vorschlagskanal gespeichert: ${channel}.`, ephemeral: true });
        }

        if (interaction.commandName === 'suggestion-status') {
          if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
            return interaction.reply({ content: 'Du benötigst „Server verwalten“.', ephemeral: true });
          }
          const id = interaction.options.getInteger('id', true);
          const status = interaction.options.getString('status', true);
          const record = db.prepare('SELECT * FROM suggestions WHERE guild_id = ? AND id = ?')
            .get(interaction.guildId, id);
          if (!record) return interaction.reply({ content: 'Dieser Vorschlag wurde nicht gefunden.', ephemeral: true });

          db.prepare('UPDATE suggestions SET status = ?, updated_at = ? WHERE guild_id = ? AND id = ?')
            .run(status, new Date().toISOString(), interaction.guildId, id);

          const channel = await interaction.guild.channels.fetch(record.channel_id).catch(() => null);
          const message = channel?.messages
            ? await channel.messages.fetch(record.message_id).catch(() => null)
            : null;
          if (message) {
            await message.edit({
              embeds: [suggestionEmbed(interaction.guildId, { ...record, status })]
            }).catch((error) => console.error('[NAVARO] Suggestion message update failed:', error));
          }
          return interaction.reply({ content: `Vorschlag #${id}: Status auf „${statusLabels[status]}“ gesetzt.`, ephemeral: true });
        }

        const settings = readSettings(interaction.guildId);
        if (!settings.suggestionChannelId) {
          return interaction.reply({ content: 'Der Vorschlagskanal wurde noch nicht eingerichtet. Das Team kann /suggestion-config nutzen.', ephemeral: true });
        }

        const target = await interaction.guild.channels.fetch(settings.suggestionChannelId).catch(() => null);
        if (!target?.isTextBased() || typeof target.send !== 'function') {
          return interaction.reply({ content: 'Der konfigurierte Vorschlagskanal ist nicht verfügbar.', ephemeral: true });
        }

        await interaction.deferReply({ ephemeral: true });
        const content = interaction.options.getString('text', true).trim();
        const now = new Date().toISOString();
        const inserted = db.prepare(`
          INSERT INTO suggestions (guild_id, author_id, channel_id, content, status, created_at, updated_at)
          VALUES (?, ?, ?, ?, 'pending', ?, ?)
        `).run(interaction.guildId, interaction.user.id, target.id, content, now, now);
        const id = Number(inserted.lastInsertRowid);
        const record = {
          id,
          author_id: interaction.user.id,
          content,
          status: 'pending'
        };

        try {
          const teamPing = settings.suggestionTeamRoleId ? `<@&${settings.suggestionTeamRoleId}> Neuer Vorschlag #${id}` : undefined;
          const message = await target.send({
            content: teamPing,
            embeds: [suggestionEmbed(interaction.guildId, record)],
            allowedMentions: { roles: settings.suggestionTeamRoleId ? [settings.suggestionTeamRoleId] : [] }
          });
          await message.react('👍').catch(() => {});
          await message.react('👎').catch(() => {});
          let threadId = null;
          try {
            const thread = await message.startThread({
              name: `Diskussion · Vorschlag #${id}`,
              autoArchiveDuration: 1440
            });
            threadId = thread.id;
          } catch (error) {
            console.error('[NAVARO] Suggestion thread creation failed:', error);
          }

          db.prepare('UPDATE suggestions SET message_id = ?, thread_id = ? WHERE id = ?')
            .run(message.id, threadId, id);
          return interaction.editReply({ content: `Dein Vorschlag wurde eingereicht: ${message.url}` });
        } catch (error) {
          db.prepare('DELETE FROM suggestions WHERE id = ?').run(id);
          throw error;
        }
      } catch (error) {
        console.error('[NAVARO] Suggestions module error:', error);
        const message = 'Der Vorschlag konnte nicht verarbeitet werden. Prüfe die Kanalrechte und versuche es erneut.';
        if (interaction.deferred) await interaction.editReply({ content: message }).catch(() => {});
        else if (!interaction.replied) await interaction.reply({ content: message, ephemeral: true }).catch(() => {});
      }
    });
  }
};
