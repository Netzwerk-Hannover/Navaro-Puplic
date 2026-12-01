import { SlashCommandBuilder, PermissionFlagsBits, ChannelType } from 'discord.js';
import { isModuleEnabled } from '../core/ModuleManager.js';
import { db, getGuild, upsertGuild } from '../core/Database.js';
import { createGuildEmbed } from '../core/Embed.js';

const birthdayCommand = new SlashCommandBuilder()
  .setName('birthday')
  .setDescription('Verwaltet deinen Geburtstag auf diesem Server')
  .addSubcommand((subcommand) => subcommand
    .setName('set')
    .setDescription('Geburtstag speichern')
    .addStringOption((option) => option
      .setName('datum')
      .setDescription('Format TT.MM., z. B. 24.12.')
      .setMinLength(5)
      .setMaxLength(5)
      .setRequired(true)))
  .addSubcommand((subcommand) => subcommand
    .setName('remove')
    .setDescription('Gespeicherten Geburtstag löschen'))
  .addSubcommand((subcommand) => subcommand
    .setName('list')
    .setDescription('Nächste gespeicherte Geburtstage anzeigen'));

const configCommand = new SlashCommandBuilder()
  .setName('birthday-config')
  .setDescription('Konfiguriert Geburtstagsnachrichten')
  .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
  .addChannelOption((option) => option
    .setName('kanal')
    .setDescription('Kanal für Geburtstagsnachrichten')
    .addChannelTypes(ChannelType.GuildText)
    .setRequired(true))
  .addStringOption((option) => option
    .setName('zeitzone')
    .setDescription('IANA-Zeitzone, Standard: Europe/Berlin')
    .setMaxLength(80)
    .setRequired(false));

function readSettings(guildId) {
  try {
    return JSON.parse(getGuild(guildId)?.settings || '{}');
  } catch {
    return {};
  }
}

function parseBirthday(value) {
  const match = /^(0[1-9]|[12][0-9]|3[01])\.(0[1-9]|1[0-2])\.$/.exec(value);
  if (!match) return null;
  const day = Number(match[1]);
  const month = Number(match[2]);
  const check = new Date(Date.UTC(2024, month - 1, day));
  if (check.getUTCMonth() !== month - 1 || check.getUTCDate() !== day) return null;
  return { day, month };
}

function dateInTimezone(timeZone) {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).formatToParts(new Date());
  const get = (type) => Number(parts.find((part) => part.type === type)?.value);
  return { year: get('year'), month: get('month'), day: get('day') };
}

let sweepRunning = false;

async function sendTodaysBirthdays(client) {
  if (sweepRunning) return;
  sweepRunning = true;

  try {
    const guilds = db.prepare('SELECT guild_id, settings FROM guilds').all();
    for (const guildRow of guilds) {
      let settings;
      try {
        settings = JSON.parse(guildRow.settings || '{}');
      } catch {
        continue;
      }

      if (!settings.birthdayChannelId || !isModuleEnabled(guildRow.guild_id, 'birthdays')) continue;
      const timezone = settings.birthdayTimezone || 'Europe/Berlin';
      let today;
      try {
        today = dateInTimezone(timezone);
      } catch {
        console.error('[NAVARO] Invalid birthday timezone for guild:', guildRow.guild_id);
        continue;
      }

      const rows = db.prepare(
        'SELECT * FROM birthdays WHERE guild_id = ? AND month = ? AND day = ? AND last_year < ?'
      ).all(guildRow.guild_id, today.month, today.day, today.year);
      if (!rows.length) continue;

      const guild = await client.guilds.fetch(guildRow.guild_id).catch(() => null);
      if (!guild) continue;
      const channel = await guild.channels.fetch(settings.birthdayChannelId).catch(() => null);
      if (!channel?.isTextBased() || typeof channel.send !== 'function') continue;

      for (const birthday of rows) {
        try {
          const member = await guild.members.fetch(birthday.user_id).catch(() => null);
          if (!member) {
            db.prepare('UPDATE birthdays SET last_year = ? WHERE guild_id = ? AND user_id = ?')
              .run(today.year, guild.id, birthday.user_id);
            continue;
          }

          const embed = createGuildEmbed(guild.id, {
            title: 'Alles Gute zum Geburtstag! 🎂',
            description: `Wir wünschen <@${member.id}> einen wunderschönen Geburtstag und ein tolles neues Lebensjahr!`,
            thumbnail: member.user.displayAvatarURL({ extension: 'png', size: 256 })
          });
          await channel.send({
            embeds: [embed],
            allowedMentions: { users: [member.id] }
          });
          db.prepare('UPDATE birthdays SET last_year = ? WHERE guild_id = ? AND user_id = ?')
            .run(today.year, guild.id, birthday.user_id);
        } catch (error) {
          console.error('[NAVARO] Birthday announcement failed:', error);
        }
      }
    }
  } finally {
    sweepRunning = false;
  }
}

export default {
  id: 'birthdays',
  name: 'Geburtstage',
  description: 'Geburtstage pro Server speichern und am passenden Tag automatisch gratulieren',
  commands: [birthdayCommand.toJSON(), configCommand.toJSON()],

  async setup(client) {
    client.on('interactionCreate', async (interaction) => {
      if (!interaction.isChatInputCommand() || !['birthday', 'birthday-config'].includes(interaction.commandName)) return;
      if (!interaction.inGuild()) {
        return interaction.reply({ content: 'Geburtstage können nur auf einem Server verwaltet werden.', ephemeral: true });
      }
      if (!isModuleEnabled(interaction.guildId, 'birthdays')) {
        return interaction.reply({ content: 'Aktiviere zuerst das Geburtstagsmodul über /setup.', ephemeral: true });
      }

      try {
        if (interaction.commandName === 'birthday-config') {
          if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
            return interaction.reply({ content: 'Du benötigst „Server verwalten“.', ephemeral: true });
          }
          const channel = interaction.options.getChannel('kanal', true);
          const timezone = interaction.options.getString('zeitzone') || 'Europe/Berlin';
          try {
            new Intl.DateTimeFormat('en-GB', { timeZone: timezone });
          } catch {
            return interaction.reply({ content: 'Diese Zeitzone ist ungültig. Nutze eine IANA-Zeitzone wie Europe/Berlin.', ephemeral: true });
          }

          upsertGuild(interaction.guildId, interaction.guild.name);
          const settings = readSettings(interaction.guildId);
          settings.birthdayChannelId = channel.id;
          settings.birthdayTimezone = timezone;
          db.prepare('UPDATE guilds SET settings = ? WHERE guild_id = ?')
            .run(JSON.stringify(settings), interaction.guildId);
          return interaction.reply({
            content: `Geburtstagsnachrichten werden in ${channel} gesendet. Zeitzone: ${timezone}.`,
            ephemeral: true
          });
        }

        const subcommand = interaction.options.getSubcommand();
        if (subcommand === 'set') {
          const parsed = parseBirthday(interaction.options.getString('datum', true));
          if (!parsed) {
            return interaction.reply({ content: 'Ungültiges Datum. Bitte nutze TT.MM., zum Beispiel 24.12.', ephemeral: true });
          }
          db.prepare(`
            INSERT INTO birthdays (guild_id, user_id, month, day, last_year, created_at)
            VALUES (?, ?, ?, ?, 0, ?)
            ON CONFLICT(guild_id, user_id) DO UPDATE SET
              month = excluded.month,
              day = excluded.day,
              last_year = 0
          `).run(interaction.guildId, interaction.user.id, parsed.month, parsed.day, new Date().toISOString());
          return interaction.reply({ content: `Dein Geburtstag am ${String(parsed.day).padStart(2, '0')}.${String(parsed.month).padStart(2, '0')}. wurde gespeichert.`, ephemeral: true });
        }

        if (subcommand === 'remove') {
          const result = db.prepare('DELETE FROM birthdays WHERE guild_id = ? AND user_id = ?')
            .run(interaction.guildId, interaction.user.id);
          return interaction.reply({
            content: result.changes ? 'Dein gespeicherter Geburtstag wurde gelöscht.' : 'Du hast hier keinen Geburtstag gespeichert.',
            ephemeral: true
          });
        }

        const today = dateInTimezone(readSettings(interaction.guildId).birthdayTimezone || 'Europe/Berlin');
        const rows = db.prepare('SELECT user_id, month, day FROM birthdays WHERE guild_id = ? ORDER BY month, day')
          .all(interaction.guildId);
        const ranked = rows.map((row) => {
          let days = (Date.UTC(today.year, row.month - 1, row.day) - Date.UTC(today.year, today.month - 1, today.day)) / 86_400_000;
          if (days < 0) {
            const yearLength = (Date.UTC(today.year + 1, 0, 1) - Date.UTC(today.year, 0, 1)) / 86_400_000;
            days += yearLength;
          }
          return { ...row, days };
        }).sort((a, b) => a.days - b.days).slice(0, 15);
        const embed = createGuildEmbed(interaction.guildId, {
          title: 'Gespeicherte Geburtstage',
          description: ranked.length
            ? ranked.map((row) => `<@${row.user_id}> · ${String(row.day).padStart(2, '0')}.${String(row.month).padStart(2, '0')}. · in ${row.days} Tag(en)`).join('\n')
            : 'Es wurden noch keine Geburtstage gespeichert.'
        });
        return interaction.reply({ embeds: [embed], ephemeral: true });
      } catch (error) {
        console.error('[NAVARO] Birthday module error:', error);
        const message = 'Die Geburtstagsaktion ist fehlgeschlagen. Prüfe die Konfiguration und versuche es erneut.';
        if (interaction.deferred) await interaction.editReply({ content: message }).catch(() => {});
        else if (!interaction.replied) await interaction.reply({ content: message, ephemeral: true }).catch(() => {});
      }
    });

    void sendTodaysBirthdays(client);
    const timer = setInterval(() => { void sendTodaysBirthdays(client); }, 60_000);
    timer.unref();
  }
};
