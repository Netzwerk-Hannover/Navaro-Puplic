import {
  SlashCommandBuilder,
  PermissionFlagsBits,
  ChannelType
} from 'discord.js';
import { isModuleEnabled } from '../core/ModuleManager.js';
import { createGuildEmbed } from '../core/Embed.js';

const command = new SlashCommandBuilder()
  .setName('announce')
  .setDescription('Veröffentlicht eine gestaltete Serverankündigung')
  .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
  .addChannelOption((option) => option
    .setName('kanal')
    .setDescription('Zielkanal')
    .addChannelTypes(ChannelType.GuildText)
    .setRequired(true))
  .addStringOption((option) => option
    .setName('titel')
    .setDescription('Titel der Ankündigung')
    .setMaxLength(256)
    .setRequired(true))
  .addStringOption((option) => option
    .setName('text')
    .setDescription('Inhalt der Ankündigung')
    .setMaxLength(4000)
    .setRequired(true))
  .addStringOption((option) => option
    .setName('bild')
    .setDescription('Optionale HTTPS-Bildadresse')
    .setMaxLength(500)
    .setRequired(false))
  .addRoleOption((option) => option
    .setName('erwaehnung')
    .setDescription('Optionale Rolle, die erwähnt werden soll')
    .setRequired(false));

export default {
  id: 'announcements',
  name: 'Ankündigungen',
  description: 'Veröffentlicht gestaltete Ankündigungen mit dem serverindividuellen Embed-Design',
  commands: [command.toJSON()],

  async setup(client) {
    client.on('interactionCreate', async (interaction) => {
      if (!interaction.isChatInputCommand() || interaction.commandName !== 'announce') return;
      if (!interaction.inGuild()) {
        return interaction.reply({ content: 'Ankündigungen können nur auf einem Server veröffentlicht werden.', ephemeral: true });
      }
      if (!isModuleEnabled(interaction.guildId, 'announcements')) {
        return interaction.reply({ content: 'Aktiviere zuerst das Ankündigungsmodul über /setup.', ephemeral: true });
      }
      if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
        return interaction.reply({ content: 'Du benötigst „Server verwalten“.', ephemeral: true });
      }

      try {
        const channel = interaction.options.getChannel('kanal', true);
        if (!channel?.isTextBased() || typeof channel.send !== 'function') {
          return interaction.reply({ content: 'Der Zielkanal kann keine Nachrichten empfangen.', ephemeral: true });
        }
        const title = interaction.options.getString('titel', true).trim();
        const text = interaction.options.getString('text', true).trim();
        const image = interaction.options.getString('bild');
        const role = interaction.options.getRole('erwaehnung');

        if (image) {
          let parsed;
          try { parsed = new URL(image); } catch {
            return interaction.reply({ content: 'Die Bildadresse ist ungültig.', ephemeral: true });
          }
          if (parsed.protocol !== 'https:') {
            return interaction.reply({ content: 'Aus Sicherheitsgründen sind nur HTTPS-Bildadressen erlaubt.', ephemeral: true });
          }
        }

        const embed = createGuildEmbed(interaction.guildId, {
          title,
          description: text,
          image: image || undefined
        });
        const message = await channel.send({
          content: role ? '<@&' + role.id + '>' : undefined,
          embeds: [embed],
          allowedMentions: { roles: role ? [role.id] : [] }
        });
        return interaction.reply({
          content: 'Die Ankündigung wurde veröffentlicht: ' + message.url,
          ephemeral: true
        });
      } catch (error) {
        console.error('[NAVARO] Announcement module error:', error);
        const message = 'Die Ankündigung konnte nicht veröffentlicht werden. Prüfe Kanalrechte und Bildadresse.';
        if (interaction.deferred) await interaction.editReply({ content: message }).catch(() => {});
        else if (!interaction.replied) await interaction.reply({ content: message, ephemeral: true }).catch(() => {});
      }
    });
  }
};
