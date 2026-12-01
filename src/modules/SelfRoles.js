import {
  Events,
  SlashCommandBuilder,
  PermissionFlagsBits,
  ActionRowBuilder,
  StringSelectMenuBuilder
} from 'discord.js';
import { isModuleEnabled } from '../core/ModuleManager.js';
import { db, getGuild, upsertGuild } from '../core/Database.js';
import { createGuildEmbed } from '../core/Embed.js';

const command = new SlashCommandBuilder()
  .setName('selfrole')
  .setDescription('Konfiguriert und veröffentlicht die Selfrole-Auswahl')
  .setDefaultMemberPermissions(PermissionFlagsBits.ManageRoles)
  .addSubcommand((subcommand) => subcommand
    .setName('add')
    .setDescription('Eine erlaubte Selfrole hinzufügen')
    .addRoleOption((option) => option.setName('rolle').setDescription('Selfrole').setRequired(true)))
  .addSubcommand((subcommand) => subcommand
    .setName('remove')
    .setDescription('Eine Selfrole aus der Auswahl entfernen')
    .addRoleOption((option) => option.setName('rolle').setDescription('Selfrole').setRequired(true)))
  .addSubcommand((subcommand) => subcommand
    .setName('panel')
    .setDescription('Selfrole-Auswahlmenü posten')
    .addIntegerOption((option) => option.setName('seite').setDescription('Seite des Rollenmenüs').setMinValue(1).setRequired(false)));

const restrictedPermissions = [
  PermissionFlagsBits.Administrator,
  PermissionFlagsBits.ManageGuild,
  PermissionFlagsBits.ManageRoles,
  PermissionFlagsBits.ManageChannels,
  PermissionFlagsBits.KickMembers,
  PermissionFlagsBits.BanMembers,
  PermissionFlagsBits.ModerateMembers,
  PermissionFlagsBits.ManageMessages,
  PermissionFlagsBits.ManageWebhooks
];

function readSettings(guildId) {
  try {
    return JSON.parse(getGuild(guildId)?.settings || '{}');
  } catch {
    return {};
  }
}

function roleIsSafe(role, botMember) {
  if (!role || role.id === role.guild.id || role.managed) return false;
  if (role.position >= botMember.roles.highest.position) return false;
  return !role.permissions.any(restrictedPermissions);
}

function buildRoleMenu(page, roles) {
  const pageRoles = roles.slice((page - 1) * 25, page * 25);
  if (!pageRoles.length) return null;
  const menu = new StringSelectMenuBuilder()
    .setCustomId(`navaro:selfrole:toggle:${page}`)
    .setPlaceholder('Rolle auswählen: hinzufügen oder entfernen')
    .setMinValues(1)
    .setMaxValues(1)
    .addOptions(pageRoles.map((role) => ({
      label: role.name.slice(0, 100),
      value: role.id,
      description: 'Rolle hinzufügen oder entfernen'
    })));
  return new ActionRowBuilder().addComponents(menu);
}

export default {
  id: 'selfroles',
  name: 'Selfroles',
  description: 'Sichere Rollenmenüs mit serverindividueller Allowlist und Hinzufügen/Entfernen',
  commands: [command.toJSON()],

  async setup(client) {
    client.on(Events.InteractionCreate, async (interaction) => {
      if (!interaction.inGuild()) return;

      try {
        if (interaction.isChatInputCommand() && interaction.commandName === 'selfrole') {
          if (!isModuleEnabled(interaction.guildId, 'selfroles')) {
            return interaction.reply({ content: 'Aktiviere zuerst das Selfrole-Modul über /setup.', ephemeral: true });
          }
          if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageRoles)) {
            return interaction.reply({ content: 'Du benötigst „Rollen verwalten“.', ephemeral: true });
          }

          const settings = readSettings(interaction.guildId);
          const allowed = Array.isArray(settings.selfRoles) ? settings.selfRoles : [];
          const subcommand = interaction.options.getSubcommand();

          if (subcommand === 'add' || subcommand === 'remove') {
            const role = interaction.options.getRole('rolle', true);
            const botMember = await interaction.guild.members.fetchMe();
            if (subcommand === 'add' && !roleIsSafe(role, botMember)) {
              return interaction.reply({
                content: 'Diese Rolle kann nicht als Selfrole freigegeben werden. Geschützte Rechte, verwaltete Rollen und Rollen über der Bot-Rolle sind gesperrt.',
                ephemeral: true
              });
            }

            const next = new Set(allowed);
            if (subcommand === 'add') next.add(role.id);
            else next.delete(role.id);
            settings.selfRoles = [...next];
            upsertGuild(interaction.guildId, interaction.guild.name);
            db.prepare('UPDATE guilds SET settings = ? WHERE guild_id = ?')
              .run(JSON.stringify(settings), interaction.guildId);
            return interaction.reply({
              content: subcommand === 'add'
                ? `${role.name} wurde zur Selfrole-Auswahl hinzugefügt.`
                : `${role.name} wurde aus der Selfrole-Auswahl entfernt.`,
              ephemeral: true
            });
          }

          const page = interaction.options.getInteger('seite') || 1;
          const botMember = await interaction.guild.members.fetchMe();
          const roles = [];
          for (const roleId of allowed) {
            const role = await interaction.guild.roles.fetch(roleId).catch(() => null);
            if (role && roleIsSafe(role, botMember)) roles.push(role);
          }
          roles.sort((a, b) => b.position - a.position);

          const totalPages = Math.max(1, Math.ceil(roles.length / 25));
          if (!roles.length) {
            return interaction.reply({ content: 'Es sind noch keine gültigen Selfroles freigegeben. Nutze /selfrole add.', ephemeral: true });
          }
          if (page > totalPages) {
            return interaction.reply({ content: `Diese Seite gibt es nicht. Verfügbar: 1 bis ${totalPages}.`, ephemeral: true });
          }

          const embed = createGuildEmbed(interaction.guildId, {
            title: 'Selfroles',
            description: 'Wähle eine Rolle aus. Eine vorhandene Rolle wird entfernt, eine fehlende Rolle wird hinzugefügt.',
            footer: `Seite ${page}/${totalPages}`
          });
          await interaction.channel.send({
            embeds: [embed],
            components: [buildRoleMenu(page, roles)].filter(Boolean)
          });
          return interaction.reply({ content: 'Das Selfrole-Panel wurde erstellt.', ephemeral: true });
        }

        if (interaction.isStringSelectMenu() && interaction.customId.startsWith('navaro:selfrole:toggle:')) {
          if (!isModuleEnabled(interaction.guildId, 'selfroles')) {
            return interaction.reply({ content: 'Das Selfrole-Modul ist nicht aktiviert.', ephemeral: true });
          }
          const roleId = interaction.values[0];
          const settings = readSettings(interaction.guildId);
          const allowed = Array.isArray(settings.selfRoles) ? settings.selfRoles : [];
          if (!allowed.includes(roleId)) {
            return interaction.reply({ content: 'Diese Rolle ist nicht mehr für Selfroles freigegeben.', ephemeral: true });
          }

          const role = await interaction.guild.roles.fetch(roleId).catch(() => null);
          const member = await interaction.guild.members.fetch(interaction.user.id);
          const botMember = await interaction.guild.members.fetchMe();
          if (!role || !roleIsSafe(role, botMember)) {
            return interaction.reply({ content: 'Diese Rolle kann aktuell nicht vergeben werden. Informiere bitte das Serverteam.', ephemeral: true });
          }

          if (member.roles.cache.has(roleId)) {
            await member.roles.remove(role, 'NAVARO Selfrole: Nutzer hat Rolle abgewählt');
            return interaction.reply({ content: `Die Rolle **${role.name}** wurde entfernt.`, ephemeral: true });
          }

          await member.roles.add(role, 'NAVARO Selfrole: Nutzer hat Rolle ausgewählt');
          return interaction.reply({ content: `Die Rolle **${role.name}** wurde hinzugefügt.`, ephemeral: true });
        }
      } catch (error) {
        console.error('[NAVARO] Selfrole module error:', error);
        if (interaction.isRepliable()) {
          const message = 'Die Selfrole-Aktion ist fehlgeschlagen. Prüfe Rollen-Hierarchie und Bot-Berechtigungen.';
          if (interaction.deferred) await interaction.editReply({ content: message }).catch(() => {});
          else if (!interaction.replied) await interaction.reply({ content: message, ephemeral: true }).catch(() => {});
        }
      }
    });
  }
};
