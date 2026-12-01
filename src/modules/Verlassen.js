import { Events, SlashCommandBuilder, PermissionFlagsBits, ChannelType } from 'discord.js';
import { isModuleEnabled } from '../core/ModuleManager.js';
import { getGuild, upsertGuild, db } from '../core/Database.js';
import { createGuildEmbed } from '../core/Embed.js';

const command = new SlashCommandBuilder()
  .setName('leave-config')
  .setDescription('Verlassen-Nachricht konfigurieren')
  .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
  .addChannelOption((option) => option
    .setName('kanal')
    .setDescription('Zielkanal')
    .addChannelTypes(ChannelType.GuildText)
    .setRequired(true))
  .addStringOption((option) => option
    .setName('nachricht')
    .setDescription('Platzhalter: {user}, {username}, {server}, {membercount}')
    .setMaxLength(1800)
    .setRequired(true))
  .addBooleanOption((option) => option
    .setName('embed')
    .setDescription('Nachricht als gestaltetes Embed senden')
    .setRequired(false));

function formatMessage(template, member) {
  return template
    .replaceAll('{user}', member.user.tag)
    .replaceAll('{username}', member.user.username)
    .replaceAll('{server}', member.guild.name)
    .replaceAll('{membercount}', String(Math.max(0, member.guild.memberCount - 1)));
}

export default {
  id: 'leave',
  name: 'Verlassen',
  description: 'Konfigurierbare Verlassen-Nachricht mit Platzhaltern und optionalem Embed',
  commands: [command.toJSON()],

  async setup(client) {
    client.on(Events.InteractionCreate, async (interaction) => {
      if (!interaction.isChatInputCommand() || interaction.commandName !== 'leave-config') return;
      if (!interaction.inGuild()) {
        return interaction.reply({ content: 'Nur auf einem Server nutzbar.', ephemeral: true });
      }
      if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
        return interaction.reply({ content: 'Du benötigst „Server verwalten“.', ephemeral: true });
      }
      if (!isModuleEnabled(interaction.guildId, 'leave')) {
        return interaction.reply({ content: 'Aktiviere zuerst das Verlassen-Modul über /setup.', ephemeral: true });
      }

      const channel = interaction.options.getChannel('kanal', true);
      const message = interaction.options.getString('nachricht', true);
      const embed = interaction.options.getBoolean('embed') ?? false;

      upsertGuild(interaction.guildId, interaction.guild.name);
      const settings = JSON.parse(getGuild(interaction.guildId)?.settings || '{}');
      settings.leaveChannelId = channel.id;
      settings.leaveMessage = message;
      settings.leaveEmbed = embed;
      db.prepare('UPDATE guilds SET settings = ? WHERE guild_id = ?')
        .run(JSON.stringify(settings), interaction.guildId);

      return interaction.reply({
        content: `Verlassen-Nachricht gespeichert in ${channel}. Format: ${embed ? 'Embed' : 'normale Nachricht'}.`,
        ephemeral: true
      });
    });

    client.on(Events.GuildMemberRemove, async (member) => {
      try {
        if (!isModuleEnabled(member.guild.id, 'leave')) return;
        const settings = JSON.parse(getGuild(member.guild.id)?.settings || '{}');
        if (!settings.leaveChannelId || !settings.leaveMessage) return;

        const channel = await member.guild.channels.fetch(settings.leaveChannelId).catch(() => null);
        if (!channel?.isTextBased() || typeof channel.send !== 'function') return;

        const message = formatMessage(settings.leaveMessage, member);
        const payload = settings.leaveEmbed
          ? {
              embeds: [createGuildEmbed(member.guild.id, {
                title: 'Mitglied hat den Server verlassen',
                description: message,
                thumbnail: member.user.displayAvatarURL({ extension: 'png', size: 256 })
              })]
            }
          : { content: message };

        await channel.send({ ...payload, allowedMentions: { parse: [] } });
      } catch (error) {
        console.error('[NAVARO] Verlassen-Modul:', error);
      }
    });
  }
};
