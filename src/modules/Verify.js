import {
  Events,
  SlashCommandBuilder,
  PermissionFlagsBits,
  ChannelType,
  ActionRowBuilder,
  StringSelectMenuBuilder
} from 'discord.js';
import { isModuleEnabled } from '../core/ModuleManager.js';
import { db, getGuild, upsertGuild } from '../core/Database.js';
import { createGuildEmbed } from '../core/Embed.js';

const configCommand = new SlashCommandBuilder()
  .setName('verify-config')
  .setDescription('Verifizierungsrollen und Protokoll konfigurieren')
  .setDefaultMemberPermissions(PermissionFlagsBits.ManageRoles)
  .addRoleOption((option) => option
    .setName('rolle')
    .setDescription('Rolle nach erfolgreicher Verifizierung')
    .setRequired(true))
  .addRoleOption((option) => option
    .setName('unverified')
    .setDescription('Optionale Rolle, die vor der Verifizierung entfernt wird')
    .setRequired(false))
  .addChannelOption((option) => option
    .setName('logkanal')
    .setDescription('Optionaler Verifizierungs-Logkanal')
    .addChannelTypes(ChannelType.GuildText)
    .setRequired(false));

const panelCommand = new SlashCommandBuilder()
  .setName('verify-panel')
  .setDescription('Erstellt das Verifizierungs-Auswahlmenü')
  .setDefaultMemberPermissions(PermissionFlagsBits.ManageChannels);

function readSettings(guildId) {
  try {
    return JSON.parse(getGuild(guildId)?.settings || '{}');
  } catch {
    return {};
  }
}

function validRole(role, botMember) {
  if (!role || role.id === role.guild.id || role.managed) return false;
  if (role.position >= botMember.roles.highest.position) return false;
  return !role.permissions.has(PermissionFlagsBits.Administrator);
}

async function logVerification(guild, settings, member) {
  if (!settings.verifyLogChannelId) return;
  const channel = await guild.channels.fetch(settings.verifyLogChannelId).catch(() => null);
  if (!channel?.isTextBased() || typeof channel.send !== 'function') return;
  const embed = createGuildEmbed(guild.id, {
    title: 'Mitglied verifiziert',
    description: `Nutzer: <@${member.id}>\nID: ${member.id}`
  });
  await channel.send({ embeds: [embed] }).catch((error) => console.error('[NAVARO] Verify log failed:', error));
}

export default {
  id: 'verify',
  name: 'Verifizierung',
  description: 'Regelbestätigung mit Rollenvergabe, optionaler Vorabrolle und Protokollierung',
  commands: [configCommand.toJSON(), panelCommand.toJSON()],

  async setup(client) {
    client.on(Events.InteractionCreate, async (interaction) => {
      if (!interaction.inGuild()) return;

      try {
        if (interaction.isChatInputCommand() && interaction.commandName === 'verify-config') {
          if (!isModuleEnabled(interaction.guildId, 'verify')) {
            return interaction.reply({ content: 'Aktiviere zuerst das Verifizierungsmodul über /setup.', ephemeral: true });
          }
          if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageRoles)) {
            return interaction.reply({ content: 'Du benötigst „Rollen verwalten“.', ephemeral: true });
          }

          const role = interaction.options.getRole('rolle', true);
          const unverifiedRole = interaction.options.getRole('unverified');
          const logChannel = interaction.options.getChannel('logkanal');
          const botMember = await interaction.guild.members.fetchMe();

          if (!validRole(role, botMember)) {
            return interaction.reply({ content: 'Die Verifizierungsrolle darf keine Administratorrechte besitzen und muss unter der höchsten Bot-Rolle liegen.', ephemeral: true });
          }
          if (unverifiedRole && unverifiedRole.id === role.id) {
            return interaction.reply({ content: 'Verifizierungsrolle und Unverified-Rolle müssen unterschiedlich sein.', ephemeral: true });
          }
          if (unverifiedRole && !validRole(unverifiedRole, botMember)) {
            return interaction.reply({ content: 'Die Unverified-Rolle muss unter der höchsten Bot-Rolle liegen und darf keine Administratorrechte besitzen.', ephemeral: true });
          }

          upsertGuild(interaction.guildId, interaction.guild.name);
          const settings = readSettings(interaction.guildId);
          settings.verifyRoleId = role.id;
          settings.verifyRemoveRoleId = unverifiedRole?.id || null;
          settings.verifyLogChannelId = logChannel?.id || null;
          db.prepare('UPDATE guilds SET settings = ? WHERE guild_id = ?')
            .run(JSON.stringify(settings), interaction.guildId);

          return interaction.reply({
            content: `Verifizierung gespeichert. Vergaberolle: ${role.name}${unverifiedRole ? ` · Entfernt: ${unverifiedRole.name}` : ''}${logChannel ? ` · Logs: ${logChannel}` : ''}`,
            ephemeral: true
          });
        }

        if (interaction.isChatInputCommand() && interaction.commandName === 'verify-panel') {
          if (!isModuleEnabled(interaction.guildId, 'verify')) {
            return interaction.reply({ content: 'Das Verifizierungsmodul ist nicht aktiviert.', ephemeral: true });
          }
          if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageChannels)) {
            return interaction.reply({ content: 'Du benötigst „Kanäle verwalten“.', ephemeral: true });
          }
          const settings = readSettings(interaction.guildId);
          if (!settings.verifyRoleId) {
            return interaction.reply({ content: 'Konfiguriere zuerst die Rollen mit /verify-config.', ephemeral: true });
          }

          const menu = new StringSelectMenuBuilder()
            .setCustomId('navaro:verify:confirm')
            .setPlaceholder('Verifizierung bestätigen')
            .setMinValues(1)
            .setMaxValues(1)
            .addOptions({
              label: 'Regeln akzeptieren und verifizieren',
              value: 'confirm',
              description: 'Bestätige, dass du die Serverregeln gelesen hast'
            });

          const embed = createGuildEmbed(interaction.guildId, {
            title: 'Server-Verifizierung',
            description: 'Wähle im Menü die Bestätigung aus. Nach deiner Zustimmung erhältst du die Verifizierungsrolle.'
          });
          await interaction.channel.send({
            embeds: [embed],
            components: [new ActionRowBuilder().addComponents(menu)]
          });
          return interaction.reply({ content: 'Das Verifizierungs-Panel wurde erstellt.', ephemeral: true });
        }

        if (interaction.isStringSelectMenu() && interaction.customId === 'navaro:verify:confirm') {
          if (!isModuleEnabled(interaction.guildId, 'verify')) {
            return interaction.reply({ content: 'Das Verifizierungsmodul ist nicht aktiviert.', ephemeral: true });
          }

          const settings = readSettings(interaction.guildId);
          if (!settings.verifyRoleId) {
            return interaction.reply({ content: 'Die Verifizierung ist noch nicht konfiguriert.', ephemeral: true });
          }

          const member = await interaction.guild.members.fetch(interaction.user.id);
          const role = await interaction.guild.roles.fetch(settings.verifyRoleId).catch(() => null);
          if (!role) {
            return interaction.reply({ content: 'Die Verifizierungsrolle wurde gelöscht. Bitte informiere das Serverteam.', ephemeral: true });
          }
          if (member.roles.cache.has(role.id)) {
            return interaction.reply({ content: 'Du bist bereits verifiziert.', ephemeral: true });
          }

          const botMember = await interaction.guild.members.fetchMe();
          if (!validRole(role, botMember)) {
            return interaction.reply({ content: 'Die Rollen-Hierarchie ist falsch eingestellt. Bitte informiere das Serverteam.', ephemeral: true });
          }

          await member.roles.add(role, 'NAVARO: Verifizierung bestätigt');
          if (settings.verifyRemoveRoleId && member.roles.cache.has(settings.verifyRemoveRoleId)) {
            const removeRole = await interaction.guild.roles.fetch(settings.verifyRemoveRoleId).catch(() => null);
            if (removeRole && validRole(removeRole, botMember)) {
              await member.roles.remove(removeRole, 'NAVARO: Verifizierung abgeschlossen');
            }
          }

          await logVerification(interaction.guild, settings, member);
          return interaction.reply({ content: 'Du wurdest erfolgreich verifiziert. Willkommen!', ephemeral: true });
        }
      } catch (error) {
        console.error('[NAVARO] Verify module error:', error);
        if (interaction.isRepliable()) {
          const message = 'Die Verifizierung ist fehlgeschlagen. Prüfe Rollen-Hierarchie und Bot-Berechtigungen.';
          if (interaction.deferred) await interaction.editReply({ content: message }).catch(() => {});
          else if (!interaction.replied) await interaction.reply({ content: message, ephemeral: true }).catch(() => {});
        }
      }
    });
  }
};
