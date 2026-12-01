import {
  Events,
  SlashCommandBuilder,
  PermissionFlagsBits,
  ChannelType
} from 'discord.js';
import { isModuleEnabled } from '../core/ModuleManager.js';
import { db, getGuild, upsertGuild } from '../core/Database.js';
import { createGuildEmbed } from '../core/Embed.js';

const reasonOption = (option) => option
  .setName('grund')
  .setDescription('Grund für die Moderationsaktion')
  .setMaxLength(500)
  .setRequired(true);

const warnCommand = new SlashCommandBuilder()
  .setName('warn')
  .setDescription('Verwarnt einen Benutzer')
  .setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers)
  .addUserOption((option) => option.setName('nutzer').setDescription('Zu verwarnender Nutzer').setRequired(true))
  .addStringOption(reasonOption);

const warningsCommand = new SlashCommandBuilder()
  .setName('warnings')
  .setDescription('Zeigt die letzten Verwarnungen eines Nutzers')
  .setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers)
  .addUserOption((option) => option.setName('nutzer').setDescription('Nutzer').setRequired(true));

const timeoutCommand = new SlashCommandBuilder()
  .setName('timeout')
  .setDescription('Versetzt einen Nutzer in den Timeout')
  .setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers)
  .addUserOption((option) => option.setName('nutzer').setDescription('Nutzer').setRequired(true))
  .addIntegerOption((option) => option
    .setName('minuten')
    .setDescription('Dauer in Minuten (1 bis 40.320)')
    .setMinValue(1)
    .setMaxValue(40320)
    .setRequired(true))
  .addStringOption(reasonOption);

const untimeoutCommand = new SlashCommandBuilder()
  .setName('untimeout')
  .setDescription('Entfernt einen Timeout')
  .setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers)
  .addUserOption((option) => option.setName('nutzer').setDescription('Nutzer').setRequired(true))
  .addStringOption(reasonOption);

const kickCommand = new SlashCommandBuilder()
  .setName('kick')
  .setDescription('Entfernt einen Nutzer vom Server')
  .setDefaultMemberPermissions(PermissionFlagsBits.KickMembers)
  .addUserOption((option) => option.setName('nutzer').setDescription('Nutzer').setRequired(true))
  .addStringOption(reasonOption);

const banCommand = new SlashCommandBuilder()
  .setName('ban')
  .setDescription('Bannt einen Nutzer vom Server')
  .setDefaultMemberPermissions(PermissionFlagsBits.BanMembers)
  .addUserOption((option) => option.setName('nutzer').setDescription('Nutzer').setRequired(true))
  .addStringOption(reasonOption);

const unbanCommand = new SlashCommandBuilder()
  .setName('unban')
  .setDescription('Hebt einen Nutzer-Bann auf')
  .setDefaultMemberPermissions(PermissionFlagsBits.BanMembers)
  .addStringOption((option) => option
    .setName('nutzer_id')
    .setDescription('Discord-ID des Nutzers')
    .setMinLength(17)
    .setMaxLength(20)
    .setRequired(true))
  .addStringOption(reasonOption);

const purgeCommand = new SlashCommandBuilder()
  .setName('purge')
  .setDescription('Löscht mehrere Nachrichten')
  .setDefaultMemberPermissions(PermissionFlagsBits.ManageMessages)
  .addIntegerOption((option) => option
    .setName('anzahl')
    .setDescription('Anzahl der Nachrichten (1 bis 100)')
    .setMinValue(1)
    .setMaxValue(100)
    .setRequired(true));

const modLogCommand = new SlashCommandBuilder()
  .setName('modlog')
  .setDescription('Konfiguriert den Moderations-Logkanal')
  .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
  .addChannelOption((option) => option
    .setName('kanal')
    .setDescription('Zielkanal für Moderationsprotokolle')
    .addChannelTypes(ChannelType.GuildText)
    .setRequired(true));

const commands = [
  warnCommand,
  warningsCommand,
  timeoutCommand,
  untimeoutCommand,
  kickCommand,
  banCommand,
  unbanCommand,
  purgeCommand,
  modLogCommand
];

const permissions = {
  warn: PermissionFlagsBits.ModerateMembers,
  warnings: PermissionFlagsBits.ModerateMembers,
  timeout: PermissionFlagsBits.ModerateMembers,
  untimeout: PermissionFlagsBits.ModerateMembers,
  kick: PermissionFlagsBits.KickMembers,
  ban: PermissionFlagsBits.BanMembers,
  unban: PermissionFlagsBits.BanMembers,
  purge: PermissionFlagsBits.ManageMessages,
  modlog: PermissionFlagsBits.ManageGuild
};

function getSettings(guildId) {
  try {
    return JSON.parse(getGuild(guildId)?.settings || '{}');
  } catch {
    return {};
  }
}

function saveCase(guildId, targetId, moderatorId, action, reason, durationMs = null) {
  const result = db.prepare(`
    INSERT INTO moderation_cases (guild_id, target_id, moderator_id, action, reason, duration_ms, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(guildId, targetId, moderatorId, action, reason, durationMs, new Date().toISOString());
  return Number(result.lastInsertRowid);
}

async function fetchMember(guild, userId) {
  return guild.members.fetch(userId).catch(() => null);
}

function hierarchyError(actor, target, botMember, requireManageable = true) {
  if (target.id === actor.id) return 'Du kannst diese Aktion nicht gegen dich selbst ausführen.';
  if (target.id === actor.guild.ownerId) return 'Aktionen gegen den Serverinhaber sind nicht möglich.';
  if (!actor.permissions.has(PermissionFlagsBits.Administrator)
    && target.roles.highest.comparePositionTo(actor.roles.highest) >= 0) {
    return 'Die höchste Rolle des Nutzers ist gleich hoch oder höher als deine Rolle.';
  }
  if (requireManageable && botMember && !target.roles.highest.position < botMember.roles.highest.position) {
    return 'Die Bot-Rolle muss über der höchsten Rolle des Zielnutzers stehen.';
  }
  if (requireManageable && botMember && target.roles.highest.comparePositionTo(botMember.roles.highest) >= 0) {
    return 'Die Bot-Rolle muss über der höchsten Rolle des Zielnutzers stehen.';
  }
  return null;
}

async function writeModLog(guild, title, description) {
  const settings = getSettings(guild.id);
  if (!settings.modLogChannelId) return;
  const channel = await guild.channels.fetch(settings.modLogChannelId).catch(() => null);
  if (!channel?.isTextBased() || !channel.isSendable()) return;
  await channel.send({
    embeds: [createGuildEmbed(guild.id, { title, description })]
  }).catch((error) => console.error('[NAVARO] Moderations-Log konnte nicht gesendet werden:', error));
}

function moderationResponse(action, user, reason, caseId) {
  return `**${action}** für ${user.tag || user.username} wurde ausgeführt.\nFallnummer: ` + `#${caseId}` + `\nGrund: ${reason}`;
}

export default {
  id: 'moderation',
  name: 'Moderation',
  description: 'Verwarnungen, Timeout, Kick, Ban, Unban, Nachrichtenlöschung und Moderationsprotokolle',
  commands: commands.map((command) => command.toJSON()),

  async setup(client) {
    client.on(Events.InteractionCreate, async (interaction) => {
      if (!interaction.isChatInputCommand() || !permissions[interaction.commandName]) return;

      if (!interaction.inGuild()) {
        return interaction.reply({ content: 'Moderation ist nur auf einem Server verfügbar.', ephemeral: true });
      }
      if (!isModuleEnabled(interaction.guildId, 'moderation')) {
        return interaction.reply({ content: 'Aktiviere zuerst das Moderationsmodul über /setup.', ephemeral: true });
      }
      if (!interaction.memberPermissions?.has(permissions[interaction.commandName])) {
        return interaction.reply({ content: 'Dir fehlt die benötigte Discord-Berechtigung.', ephemeral: true });
      }

      try {
        if (interaction.commandName === 'modlog') {
          const channel = interaction.options.getChannel('kanal', true);
          upsertGuild(interaction.guildId, interaction.guild.name);
          const settings = getSettings(interaction.guildId);
          settings.modLogChannelId = channel.id;
          db.prepare('UPDATE guilds SET settings = ? WHERE guild_id = ?')
            .run(JSON.stringify(settings), interaction.guildId);
          return interaction.reply({ content: `Moderationsprotokolle werden künftig in ${channel} gesendet.`, ephemeral: true });
        }

        await interaction.deferReply({ ephemeral: true });
        const actor = await interaction.guild.members.fetch(interaction.user.id);
        const reason = interaction.options.getString('grund') || 'Kein Grund angegeben';
        const command = interaction.commandName;

        if (command === 'purge') {
          const amount = interaction.options.getInteger('anzahl', true);
          const deleted = await interaction.channel.bulkDelete(amount, true);
          await interaction.editReply({ content: `${deleted.size} Nachrichten wurden gelöscht. Ältere Nachrichten als 14 Tage werden von Discord nicht per Bulk-Löschung entfernt.` });
          await writeModLog(interaction.guild, 'Nachrichten gelöscht', `${actor} hat ${deleted.size} Nachrichten in <#${interaction.channelId}> gelöscht.`);
          return;
        }

        if (command === 'unban') {
          const targetId = interaction.options.getString('nutzer_id', true);
          const ban = await interaction.guild.bans.fetch(targetId).catch(() => null);
          if (!ban) return interaction.editReply({ content: 'Für diese ID wurde kein aktiver Bann gefunden.' });
          await interaction.guild.bans.remove(targetId, reason);
          const caseId = saveCase(interaction.guildId, targetId, interaction.user.id, 'unban', reason);
          await interaction.editReply({ content: `Der Bann für ${targetId} wurde aufgehoben. Fallnummer: #${caseId}` });
          await writeModLog(interaction.guild, 'Bann aufgehoben', `Nutzer-ID: ${targetId}\nModerator: ${interaction.user}\nGrund: ${reason}`);
          return;
        }

        const user = interaction.options.getUser('nutzer', true);
        const target = await fetchMember(interaction.guild, user.id);
        if (target) {
          const hierarchy = hierarchyError(actor, target, interaction.guild.members.me);
          if (hierarchy) return interaction.editReply({ content: hierarchy });
        }

        if (command === 'warnings') {
          const rows = db.prepare(`
            SELECT case_id, moderator_id, reason, created_at
            FROM moderation_cases
            WHERE guild_id = ? AND target_id = ? AND action = 'warn'
            ORDER BY case_id DESC LIMIT 10
          `).all(interaction.guildId, user.id);

          if (!rows.length) return interaction.editReply({ content: `${user.tag} hat keine gespeicherten Verwarnungen.` });
          const lines = rows.map((row) => {
            const date = new Date(row.created_at).toLocaleString('de-DE');
            return `**#${row.case_id}** · ${date}\nGrund: ${row.reason}\nModerator: <@${row.moderator_id}>`;
          });
          return interaction.editReply({ content: `Letzte Verwarnungen für ${user.tag}:\n\n${lines.join('\n\n')}` });
        }

        if (command === 'warn') {
          const caseId = saveCase(interaction.guildId, user.id, interaction.user.id, 'warn', reason);
          await interaction.editReply({ content: moderationResponse('Verwarnung', user, reason, caseId) });
          await writeModLog(interaction.guild, 'Nutzer verwarnt', `Nutzer: <@${user.id}>\nModerator: ${interaction.user}\nFall: #${caseId}\nGrund: ${reason}`);
          return;
        }

        if (!target) {
          return interaction.editReply({ content: 'Der Nutzer muss für diese Aktion Mitglied des Servers sein.' });
        }

        if (command === 'timeout') {
          const minutes = interaction.options.getInteger('minuten', true);
          const durationMs = minutes * 60 * 1000;
          await target.timeout(durationMs, reason);
          const caseId = saveCase(interaction.guildId, user.id, interaction.user.id, 'timeout', reason, durationMs);
          await interaction.editReply({ content: `Timeout für ${user.tag} gesetzt: ${minutes} Minute(n). Fallnummer: #${caseId}` });
          await writeModLog(interaction.guild, 'Timeout gesetzt', `Nutzer: <@${user.id}>\nModerator: ${interaction.user}\nDauer: ${minutes} Minute(n)\nGrund: ${reason}`);
          return;
        }

        if (command === 'untimeout') {
          await target.timeout(null, reason);
          const caseId = saveCase(interaction.guildId, user.id, interaction.user.id, 'untimeout', reason);
          await interaction.editReply({ content: `Timeout für ${user.tag} entfernt. Fallnummer: #${caseId}` });
          await writeModLog(interaction.guild, 'Timeout entfernt', `Nutzer: <@${user.id}>\nModerator: ${interaction.user}\nGrund: ${reason}`);
          return;
        }

        if (command === 'kick') {
          await target.kick(reason);
          const caseId = saveCase(interaction.guildId, user.id, interaction.user.id, 'kick', reason);
          await interaction.editReply({ content: ` ${user.tag} wurde vom Server entfernt. Fallnummer: #${caseId}` });
          await writeModLog(interaction.guild, 'Nutzer gekickt', `Nutzer-ID: ${user.id}\nModerator: ${interaction.user}\nFall: #${caseId}\nGrund: ${reason}`);
          return;
        }

        if (command === 'ban') {
          await interaction.guild.members.ban(user.id, { reason });
          const caseId = saveCase(interaction.guildId, user.id, interaction.user.id, 'ban', reason);
          await interaction.editReply({ content: `${user.tag} wurde gebannt. Fallnummer: #${caseId}` });
          await writeModLog(interaction.guild, 'Nutzer gebannt', `Nutzer-ID: ${user.id}\nModerator: ${interaction.user}\nFall: #${caseId}\nGrund: ${reason}`);
        }
      } catch (error) {
        console.error('[NAVARO] Moderation module error:', error);
        const message = 'Die Moderationsaktion ist fehlgeschlagen. Prüfe deine Berechtigungen und die Rollen-Hierarchie.';
        if (interaction.deferred) await interaction.editReply({ content: message }).catch(() => {});
        else if (!interaction.replied) await interaction.reply({ content: message, ephemeral: true }).catch(() => {});
      }
    });
  }
};
