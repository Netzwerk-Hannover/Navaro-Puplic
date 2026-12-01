import {
  Events,
  SlashCommandBuilder,
  PermissionFlagsBits,
  ChannelType
} from 'discord.js';
import { db, getGuild } from '../core/Database.js';
import { isModuleEnabled } from '../core/ModuleManager.js';
import { createGuildEmbed } from '../core/Embed.js';

const rankCommand = new SlashCommandBuilder()
  .setName('rank')
  .setDescription('Zeigt XP, Level und Nachrichten eines Mitglieds')
  .addUserOption((option) => option.setName('nutzer').setDescription('Mitglied').setRequired(false));

const leaderboardCommand = new SlashCommandBuilder()
  .setName('level-top')
  .setDescription('Zeigt die aktivsten Mitglieder dieses Servers');

const configCommand = new SlashCommandBuilder()
  .setName('level-config')
  .setDescription('Konfiguriert Levelaufstiegsnachrichten')
  .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
  .addChannelOption((option) => option
    .setName('kanal')
    .setDescription('Zielkanal für Levelaufstiege; weglassen zum Deaktivieren')
    .addChannelTypes(ChannelType.GuildText)
    .setRequired(false));

function readSettings(guildId) {
  try {
    return JSON.parse(getGuild(guildId)?.settings || '{}');
  } catch {
    return {};
  }
}

function threshold(level) {
  return 100 * level * level;
}

function levelForXp(totalXp) {
  return Math.floor(Math.sqrt(Math.max(0, totalXp) / 100));
}

function progress(totalXp, level) {
  const lower = threshold(level);
  const upper = threshold(level + 1);
  return {
    current: Math.max(0, totalXp - lower),
    required: upper - lower
  };
}

function ensureStats(guildId, userId) {
  const now = new Date().toISOString();
  db.prepare(`
    INSERT INTO member_stats (guild_id, user_id, total_xp, level, messages, updated_at)
    VALUES (?, ?, 0, 0, 0, ?)
    ON CONFLICT(guild_id, user_id) DO NOTHING
  `).run(guildId, userId, now);
  return db.prepare('SELECT * FROM member_stats WHERE guild_id = ? AND user_id = ?')
    .get(guildId, userId);
}

async function announceLevelUp(guild, settings, channelId, userId, level) {
  const targetId = settings.levelChannelId;
  if (!targetId) return;
  const channel = await guild.channels.fetch(targetId).catch(() => null);
  if (!channel?.isTextBased() || typeof channel.send !== 'function') return;
  const embed = createGuildEmbed(guild.id, {
    title: 'Levelaufstieg!',
    description: `Glückwunsch <@${userId}>! Du hast Level **${level}** erreicht.`
  });
  await channel.send({ embeds: [embed], allowedMentions: { users: [userId] } });
}

export default {
  id: 'leveling',
  name: 'XP & Level',
  description: 'Servergetrennte XP, Nachrichten-Cooldown, Rangprofile und Rangliste',
  commands: [rankCommand.toJSON(), leaderboardCommand.toJSON(), configCommand.toJSON()],

  async setup(client) {
    client.on(Events.InteractionCreate, async (interaction) => {
      if (!interaction.isChatInputCommand() || !['rank', 'level-top', 'level-config'].includes(interaction.commandName)) return;
      if (!interaction.inGuild()) {
        return interaction.reply({ content: 'Das Levelsystem ist nur auf einem Server verfügbar.', ephemeral: true });
      }
      if (!isModuleEnabled(interaction.guildId, 'leveling')) {
        return interaction.reply({ content: 'Aktiviere zuerst das Levelsystem über /setup.', ephemeral: true });
      }

      try {
        if (interaction.commandName === 'level-config') {
          if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
            return interaction.reply({ content: 'Du benötigst „Server verwalten“.', ephemeral: true });
          }
          const channel = interaction.options.getChannel('kanal');
          const settings = readSettings(interaction.guildId);
          settings.levelChannelId = channel?.id || null;
          db.prepare('UPDATE guilds SET settings = ? WHERE guild_id = ?')
            .run(JSON.stringify(settings), interaction.guildId);
          return interaction.reply({
            content: channel ? `Levelaufstiege werden in ${channel} gemeldet.` : 'Levelaufstiegsnachrichten wurden deaktiviert.',
            ephemeral: true
          });
        }

        if (interaction.commandName === 'level-top') {
          const rows = db.prepare('SELECT user_id, total_xp, level, messages FROM member_stats WHERE guild_id = ? ORDER BY total_xp DESC, user_id ASC LIMIT 10')
            .all(interaction.guildId);
          const description = rows.length
            ? rows.map((row, index) => `**${index + 1}.** <@${row.user_id}> · Level ${row.level} · ${row.total_xp.toLocaleString('de-DE')} XP`).join('\n')
            : 'Noch keine Aktivitätsdaten vorhanden.';
          const embed = createGuildEmbed(interaction.guildId, {
            title: 'Level-Rangliste',
            description
          });
          return interaction.reply({ embeds: [embed], ephemeral: true });
        }

        const target = interaction.options.getUser('nutzer') || interaction.user;
        const stats = ensureStats(interaction.guildId, target.id);
        const currentProgress = progress(stats.total_xp, stats.level);
        const percent = currentProgress.required
          ? Math.floor((currentProgress.current / currentProgress.required) * 100)
          : 0;
        const embed = createGuildEmbed(interaction.guildId, {
          title: 'Levelprofil',
          description: `Mitglied: <@${target.id}>\n**Level:** ${stats.level}\n**XP:** ${stats.total_xp.toLocaleString('de-DE')}\n**Fortschritt:** ${currentProgress.current}/${currentProgress.required} XP (${percent}%)\n**Nachrichten:** ${stats.messages.toLocaleString('de-DE')}`,
          thumbnail: target.displayAvatarURL({ extension: 'png', size: 256 })
        });
        return interaction.reply({ embeds: [embed], ephemeral: true });
      } catch (error) {
        console.error('[NAVARO] Leveling command failed:', error);
        const message = 'Das Levelprofil konnte nicht geladen werden. Versuche es erneut.';
        if (interaction.deferred) await interaction.editReply({ content: message }).catch(() => {});
        else if (!interaction.replied) await interaction.reply({ content: message, ephemeral: true }).catch(() => {});
      }
    });

    client.on(Events.MessageCreate, async (message) => {
      if (!message.guild || message.author.bot || message.system) return;
      if (!isModuleEnabled(message.guild.id, 'leveling')) return;

      try {
        const previous = ensureStats(message.guild.id, message.author.id);
        const now = Date.now();
        const last = previous.last_xp_at ? new Date(previous.last_xp_at).getTime() : 0;
        const award = now - last >= 60_000 ? Math.floor(15 + Math.random() * 11) : 0;
        const totalXp = previous.total_xp + award;
        const level = levelForXp(totalXp);
        const nowIso = new Date(now).toISOString();

        db.prepare(`
          UPDATE member_stats
          SET total_xp = ?,
              level = ?,
              messages = messages + 1,
              last_xp_at = CASE WHEN ? > 0 THEN ? ELSE last_xp_at END,
              updated_at = ?
          WHERE guild_id = ? AND user_id = ?
        `).run(totalXp, level, award, nowIso, nowIso, message.guild.id, message.author.id);

        if (award > 0 && level > previous.level) {
          const settings = readSettings(message.guild.id);
          await announceLevelUp(message.guild, settings, message.channelId, message.author.id, level);
        }
      } catch (error) {
        console.error('[NAVARO] XP message handler failed:', error);
      }
    });
  }
};
