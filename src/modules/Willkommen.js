import { Events, SlashCommandBuilder, PermissionFlagsBits, ChannelType } from 'discord.js';
import { isModuleEnabled } from '../core/ModuleManager.js';
import { getGuild, upsertGuild, db } from '../core/Database.js';
import { createGuildEmbed } from '../core/Embed.js';

const command = new SlashCommandBuilder()
  .setName('welcome-config')
  .setDescription('Willkommensnachricht konfigurieren')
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
    .setRequired(false))
  .addRoleOption((option) => option
    .setName('autorolle')
    .setDescription('Optionale Rolle, die neue Mitglieder automatisch erhalten')
    .setRequired(false));

function formatMessage(template, member) {
  return template
    .replaceAll('{user}', `<@${member.id}>`)
    .replaceAll('{username}', member.user.username)
    .replaceAll('{server}', member.guild.name)
    .replaceAll('{membercount}', String(member.guild.memberCount));
}

export default {
  id: 'welcome',
  name: 'Willkommen',
  description: 'Konfigurierbare Begrüßung mit Platzhaltern, Avatar und optionalem Embed',
  commands: [command.toJSON()],

  async setup(client) {
    client.on(Events.InteractionCreate, async (interaction) => {
      if (!interaction.isChatInputCommand() || interaction.commandName !== 'welcome-config') return;
      if (!interaction.inGuild()) {
        return interaction.reply({ content: 'Nur auf einem Server nutzbar.', ephemeral: true });
      }
      if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
        return interaction.reply({ content: 'Du benötigst „Server verwalten“.', ephemeral: true });
      }
      if (!isModuleEnabled(interaction.guildId, 'welcome')) {
        return interaction.reply({ content: 'Aktiviere zuerst das Willkommen-Modul über /setup.', ephemeral: true });
      }

      const channel = interaction.options.getChannel('kanal', true);
      const message = interaction.options.getString('nachricht', true);
      const embed = interaction.options.getBoolean('embed') ?? false;
      const autoRole = interaction.options.getRole('autorolle');
      if (autoRole) {
        const botMember = await interaction.guild.members.fetchMe();
        if (autoRole.id === interaction.guild.id || autoRole.managed
          || autoRole.permissions.has(PermissionFlagsBits.Administrator)
          || autoRole.position >= botMember.roles.highest.position) {
          return interaction.reply({ content: 'Die Autorolle darf keine Administratorrechte besitzen und muss unter der höchsten Bot-Rolle liegen.', ephemeral: true });
        }
      }

      upsertGuild(interaction.guildId, interaction.guild.name);
      const settings = JSON.parse(getGuild(interaction.guildId)?.settings || '{}');
      settings.welcomeChannelId = channel.id;
      settings.welcomeMessage = message;
      settings.welcomeEmbed = embed;
      settings.welcomeRoleId = autoRole?.id || null;
      db.prepare('UPDATE guilds SET settings = ? WHERE guild_id = ?')
        .run(JSON.stringify(settings), interaction.guildId);

      return interaction.reply({
        content: `Willkommensnachricht gespeichert in ${channel}. Format: ${embed ? 'Embed' : 'normale Nachricht'}. ${autoRole ? `Autorolle: ${autoRole.name}.` : 'Keine Autorolle.'}` ,
        ephemeral: true
      });
    });

    client.on(Events.GuildMemberAdd, async (member) => {
      try {
        if (!isModuleEnabled(member.guild.id, 'welcome')) return;
        const settings = JSON.parse(getGuild(member.guild.id)?.settings || '{}');
        if (settings.welcomeRoleId) {
          const role = await member.guild.roles.fetch(settings.welcomeRoleId).catch(() => null);
          const botMember = await member.guild.members.fetchMe();
          if (role && role.id !== member.guild.id && !role.managed
            && !role.permissions.has(PermissionFlagsBits.Administrator)
            && role.position < botMember.roles.highest.position) {
            await member.roles.add(role, 'NAVARO: Automatische Begrüßungsrolle')
              .catch((error) => console.error('[NAVARO] Autorolle konnte nicht vergeben werden:', error));
          }
        }
        if (!settings.welcomeChannelId || !settings.welcomeMessage) return;

        const channel = await member.guild.channels.fetch(settings.welcomeChannelId).catch(() => null);
        if (!channel?.isTextBased() || typeof channel.send !== 'function') return;

        const message = formatMessage(settings.welcomeMessage, member);
        const payload = settings.welcomeEmbed
          ? {
              embeds: [createGuildEmbed(member.guild.id, {
                title: 'Willkommen!',
                description: message,
                thumbnail: member.user.displayAvatarURL({ extension: 'png', size: 256 })
              })]
            }
          : { content: message };

        await channel.send({
          ...payload,
          allowedMentions: { parse: [], users: [member.id] }
        });
      } catch (error) {
        console.error('[NAVARO] Willkommen-Modul:', error);
      }
    });
  }
};
