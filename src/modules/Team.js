import {
  SlashCommandBuilder,
  PermissionFlagsBits
} from 'discord.js';
import { db, getGuild, upsertGuild } from '../core/Database.js';
import { isModuleEnabled } from '../core/ModuleManager.js';
import { createGuildEmbed } from '../core/Embed.js';

const command = new SlashCommandBuilder()
  .setName('team')
  .setDescription('Verwaltet freigegebene Teamrollen und Teammitglieder')
  .addSubcommand((subcommand) => subcommand
    .setName('role-add')
    .setDescription('Gibt eine Discord-Rolle für die Teamverwaltung frei')
    .addRoleOption((option) => option.setName('rolle').setDescription('Teamrolle').setRequired(true)))
  .addSubcommand((subcommand) => subcommand
    .setName('role-remove')
    .setDescription('Entfernt eine Rolle aus der Team-Allowlist')
    .addRoleOption((option) => option.setName('rolle').setDescription('Teamrolle').setRequired(true)))
  .addSubcommand((subcommand) => subcommand
    .setName('roles')
    .setDescription('Zeigt die freigegebenen Teamrollen'))
  .addSubcommand((subcommand) => subcommand
    .setName('add')
    .setDescription('Weist einem Mitglied eine freigegebene Teamrolle zu')
    .addUserOption((option) => option.setName('nutzer').setDescription('Mitglied').setRequired(true))
    .addRoleOption((option) => option.setName('rolle').setDescription('Freigegebene Teamrolle').setRequired(true)))
  .addSubcommand((subcommand) => subcommand
    .setName('remove')
    .setDescription('Entzieht einem Mitglied eine freigegebene Teamrolle')
    .addUserOption((option) => option.setName('nutzer').setDescription('Mitglied').setRequired(true))
    .addRoleOption((option) => option.setName('rolle').setDescription('Freigegebene Teamrolle').setRequired(true)))
  .addSubcommand((subcommand) => subcommand
    .setName('members')
    .setDescription('Zeigt Mitglieder einer Teamrolle')
    .addRoleOption((option) => option.setName('rolle').setDescription('Freigegebene Teamrolle').setRequired(true)));

function readSettings(guildId) {
  try {
    return JSON.parse(getGuild(guildId)?.settings || '{}');
  } catch {
    return {};
  }
}

function isAdmin(interaction) {
  return interaction.memberPermissions?.has(PermissionFlagsBits.Administrator);
}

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

function safeTeamRole(role, botMember) {
  return Boolean(role && role.id !== role.guild.id && !role.managed
    && role.position < botMember.roles.highest.position
    && !role.permissions.any(restrictedPermissions));
}

function roleAllowed(settings, roleId) {
  return Array.isArray(settings.teamRoleIds) && settings.teamRoleIds.includes(roleId);
}

async function canManageMember(interaction, actor, target, role, botMember) {
  if (target.id === interaction.guild.ownerId) return 'Der Serverinhaber kann nicht über dieses System verändert werden.';
  if (!safeTeamRole(role, botMember)) return 'Die Teamrolle ist verwaltet, besitzt Administratorrechte oder liegt über der Bot-Rolle.';
  if (!isAdmin(interaction) && role.position >= actor.roles.highest.position) {
    return 'Die Teamrolle liegt gleich hoch oder höher als deine höchste Rolle.';
  }
  if (!isAdmin(interaction) && target.roles.highest.position >= actor.roles.highest.position) {
    return 'Das Zielmitglied hat eine gleich hohe oder höhere Rolle als du.';
  }
  return null;
}

export default {
  id: 'team',
  name: 'Teamverwaltung',
  description: 'Serverindividuelle Teamrollen-Allowlist, Teamzuweisung und Teamübersichten',
  commands: [command.toJSON()],

  async setup(client) {
    client.on('interactionCreate', async (interaction) => {
      if (!interaction.isChatInputCommand() || interaction.commandName !== 'team') return;
      if (!interaction.inGuild()) {
        return interaction.reply({ content: 'Die Teamverwaltung ist nur auf einem Server verfügbar.', ephemeral: true });
      }
      if (!isModuleEnabled(interaction.guildId, 'team')) {
        return interaction.reply({ content: 'Aktiviere zuerst das Team-Modul über /setup.', ephemeral: true });
      }

      try {
        const action = interaction.options.getSubcommand();
        const settings = readSettings(interaction.guildId);
        const allowed = Array.isArray(settings.teamRoleIds) ? settings.teamRoleIds : [];

        if (['role-add', 'role-remove', 'roles'].includes(action) && !interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
          return interaction.reply({ content: 'Du benötigst „Server verwalten“.', ephemeral: true });
        }
        if (['add', 'remove', 'members'].includes(action) && !interaction.memberPermissions?.has(PermissionFlagsBits.ManageRoles)) {
          return interaction.reply({ content: 'Du benötigst „Rollen verwalten“.', ephemeral: true });
        }

        if (action === 'role-add' || action === 'role-remove') {
          const role = interaction.options.getRole('rolle', true);
          if (action === 'role-add') {
            const botMember = await interaction.guild.members.fetchMe();
            if (!safeTeamRole(role, botMember)) {
              return interaction.reply({ content: 'Diese Rolle kann nicht als Teamrolle freigegeben werden. Administratorrollen, verwaltete Rollen und Rollen über der Bot-Rolle sind gesperrt.', ephemeral: true });
            }
          }
          const next = new Set(allowed);
          if (action === 'role-add') next.add(role.id);
          else next.delete(role.id);
          upsertGuild(interaction.guildId, interaction.guild.name);
          settings.teamRoleIds = [...next];
          db.prepare('UPDATE guilds SET settings = ? WHERE guild_id = ?')
            .run(JSON.stringify(settings), interaction.guildId);
          return interaction.reply({
            content: action === 'role-add'
              ? `${role.name} wurde für die Teamverwaltung freigegeben.`
              : `${role.name} wurde aus der Team-Allowlist entfernt. Bereits vergebene Rollen bleiben unverändert.`,
            ephemeral: true
          });
        }

        if (action === 'roles') {
          const roles = [];
          for (const id of allowed) {
            const role = await interaction.guild.roles.fetch(id).catch(() => null);
            if (role) roles.push(role);
          }
          const description = roles.length
            ? roles.map((role) => `<@&${role.id}> · ${role.members.size} Mitglieder im Cache`).join('\n')
            : 'Es wurden noch keine Teamrollen freigegeben.';
          return interaction.reply({
            embeds: [createGuildEmbed(interaction.guildId, 'Freigegebene Teamrollen', description)],
            ephemeral: true
          });
        }

        const role = interaction.options.getRole('rolle', true);
        if (!roleAllowed(settings, role.id)) {
          return interaction.reply({ content: 'Diese Rolle ist nicht für die Teamverwaltung freigegeben. Ein Administrator muss zuerst /team role-add ausführen.', ephemeral: true });
        }

        if (action === 'members') {
          const memberIds = [...role.members.keys()].slice(0, 40);
          const description = memberIds.length
            ? memberIds.map((id) => `<@${id}>`).join('\n')
            : 'Keine Mitglieder dieser Rolle sind im lokalen Cache vorhanden.';
          return interaction.reply({
            embeds: [createGuildEmbed(interaction.guildId, `Teammitglieder · ${role.name}`, description)],
            ephemeral: true
          });
        }

        const user = interaction.options.getUser('nutzer', true);
        const target = await interaction.guild.members.fetch(user.id).catch(() => null);
        if (!target) return interaction.reply({ content: 'Das Mitglied befindet sich nicht auf diesem Server.', ephemeral: true });
        const actor = await interaction.guild.members.fetch(interaction.user.id);
        const botMember = await interaction.guild.members.fetchMe();
        const error = await canManageMember(interaction, actor, target, role, botMember);
        if (error) return interaction.reply({ content: error, ephemeral: true });

        if (action === 'add') {
          if (target.roles.cache.has(role.id)) {
            return interaction.reply({ content: 'Dieses Mitglied besitzt die Teamrolle bereits.', ephemeral: true });
          }
          await target.roles.add(role, `NAVARO Teamverwaltung durch ${interaction.user.tag}`);
          return interaction.reply({ content: `Die Teamrolle **${role.name}** wurde <@${target.id}> zugewiesen.`, ephemeral: true });
        }

        if (action === 'remove') {
          if (!target.roles.cache.has(role.id)) {
            return interaction.reply({ content: 'Dieses Mitglied besitzt die Teamrolle nicht.', ephemeral: true });
          }
          await target.roles.remove(role, `NAVARO Teamverwaltung durch ${interaction.user.tag}`);
          return interaction.reply({ content: `Die Teamrolle **${role.name}** wurde <@${target.id}> entzogen.`, ephemeral: true });
        }
      } catch (error) {
        console.error('[NAVARO] Team module error:', error);
        const message = 'Die Teamaktion ist fehlgeschlagen. Prüfe Rollen-Allowlist, Hierarchie und Bot-Berechtigungen.';
        if (interaction.isRepliable()) {
          if (interaction.deferred) await interaction.editReply({ content: message }).catch(() => {});
          else if (!interaction.replied) await interaction.reply({ content: message, ephemeral: true }).catch(() => {});
        }
      }
    });
  }
};
