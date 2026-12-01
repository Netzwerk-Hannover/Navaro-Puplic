import {
  Events,
  SlashCommandBuilder,
  PermissionFlagsBits,
  ChannelType
} from 'discord.js';
import { isModuleEnabled } from '../core/ModuleManager.js';
import { db, getGuild, upsertGuild } from '../core/Database.js';
import { createGuildEmbed } from '../core/Embed.js';

const applicationQuestions = {
  team: [
    'Warum möchtest du Teil des Teams werden?',
    'Welche Erfahrungen bringst du für diese Aufgabe mit?',
    'Wie viel Zeit kannst du ungefähr pro Woche investieren?'
  ],
  support: [
    'Wobei benötigst du Unterstützung?',
    'Was hast du bereits versucht, um das Problem zu lösen?',
    'Gibt es zusätzliche Informationen oder Fehlermeldungen?'
  ],
  partnership: [
    'Wie heißt dein Server oder Projekt und worum geht es dort?',
    'Wie groß und aktiv ist deine Community ungefähr?',
    'Was stellst du dir von einer Partnerschaft mit NAVARO Studios vor?'
  ],
  faction: [
    'Für welche Fraktion oder Organisation bewirbst du dich?',
    'Welche Erfahrung bringst du für diese Rolle mit?',
    'Warum sollten wir dich auswählen?'
  ]
};

const applyCommand = new SlashCommandBuilder()
  .setName('apply')
  .setDescription('Startet eine Bewerbung per privater Nachricht')
  .addStringOption((option) => option
    .setName('art')
    .setDescription('Art der Bewerbung')
    .setRequired(true)
    .addChoices(
      { name: 'Team', value: 'team' },
      { name: 'Support', value: 'support' },
      { name: 'Partnerschaft', value: 'partnership' },
      { name: 'Fraktion', value: 'faction' }
    ));

const cancelCommand = new SlashCommandBuilder()
  .setName('apply-cancel')
  .setDescription('Bricht deine laufende Bewerbung ab');

const configCommand = new SlashCommandBuilder()
  .setName('application-config')
  .setDescription('Konfiguriert den Bewerbungskanal')
  .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
  .addChannelOption((option) => option
    .setName('kanal')
    .setDescription('Kanal für eingehende Bewerbungen')
    .addChannelTypes(ChannelType.GuildText)
    .setRequired(true))
  .addRoleOption((option) => option
    .setName('teamrolle')
    .setDescription('Optionale Rolle, die bei neuen Bewerbungen erwähnt wird')
    .setRequired(false));

const questionsCommand = new SlashCommandBuilder()
  .setName('application-questions')
  .setDescription('Legt individuelle Fragen für eine Bewerbungsart fest')
  .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
  .addStringOption((option) => option
    .setName('art')
    .setDescription('Bewerbungsart')
    .setRequired(true)
    .addChoices(
      { name: 'Team', value: 'team' },
      { name: 'Support', value: 'support' },
      { name: 'Partnerschaft', value: 'partnership' },
      { name: 'Fraktion', value: 'faction' }
    ))
  .addStringOption((option) => option.setName('frage1').setDescription('Erste Frage').setMaxLength(250).setRequired(true))
  .addStringOption((option) => option.setName('frage2').setDescription('Zweite Frage').setMaxLength(250).setRequired(true))
  .addStringOption((option) => option.setName('frage3').setDescription('Dritte Frage').setMaxLength(250).setRequired(false))
  .addStringOption((option) => option.setName('frage4').setDescription('Vierte Frage').setMaxLength(250).setRequired(false))
  .addStringOption((option) => option.setName('frage5').setDescription('Fünfte Frage').setMaxLength(250).setRequired(false));

const reviewCommand = new SlashCommandBuilder()
  .setName('application-review')
  .setDescription('Entscheidet über eine Bewerbung')
  .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
  .addIntegerOption((option) => option.setName('id').setDescription('Bewerbungs-ID').setMinValue(1).setRequired(true))
  .addStringOption((option) => option
    .setName('status')
    .setDescription('Entscheidung')
    .setRequired(true)
    .addChoices(
      { name: 'Angenommen', value: 'accepted' },
      { name: 'Abgelehnt', value: 'rejected' }
    ));

const statusLabels = {
  pending: 'Offen',
  accepted: 'Angenommen',
  rejected: 'Abgelehnt'
};

function readSettings(guildId) {
  try {
    return JSON.parse(getGuild(guildId)?.settings || '{}');
  } catch {
    return {};
  }
}

function getQuestions(guildId, type) {
  const custom = readSettings(guildId).applicationQuestions?.[type];
  return Array.isArray(custom) && custom.length >= 2
    ? custom
    : (applicationQuestions[type] || []);
}

async function sendApplicationLog(client, record, answers) {
  const guild = await client.guilds.fetch(record.guild_id).catch(() => null);
  if (!guild) return false;
  const settings = readSettings(guild.id);
  if (!settings.applicationLogChannelId) return false;

  const channel = await guild.channels.fetch(settings.applicationLogChannelId).catch(() => null);
  if (!channel?.isTextBased() || typeof channel.send !== 'function') return false;

  const questions = getQuestions(record.guild_id, record.application_type);
  const fields = questions.map((question, index) => ({
    name: question.slice(0, 256),
    value: String(answers[index] || 'Keine Antwort').slice(0, 1024),
    inline: false
  }));
  const embed = createGuildEmbed(guild.id, {
    title: `Bewerbung #${record.id} · ${record.application_type}`,
    description: `Bewerber: <@${record.user_id}>\nStatus: Offen`,
    fields
  });
  const teamPing = settings.applicationTeamRoleId ? `<@&${settings.applicationTeamRoleId}> Neue Bewerbung #${record.id}` : `Neue Bewerbung #${record.id}`;
  await channel.send({
    content: teamPing,
    embeds: [embed],
    allowedMentions: { roles: settings.applicationTeamRoleId ? [settings.applicationTeamRoleId] : [] }
  });
  return true;
}

export default {
  id: 'applications',
  name: 'Bewerbungen',
  description: 'Persistente Bewerbungsdialoge per DM mit Fragen, Teamprotokoll und Annahme/Ablehnung',
  commands: [applyCommand.toJSON(), cancelCommand.toJSON(), configCommand.toJSON(), questionsCommand.toJSON(), reviewCommand.toJSON()],

  async setup(client) {
    client.on(Events.InteractionCreate, async (interaction) => {
      if (!interaction.isChatInputCommand()
        || !['apply', 'apply-cancel', 'application-config', 'application-questions', 'application-review'].includes(interaction.commandName)) return;
      if (!interaction.inGuild()) {
        return interaction.reply({ content: 'Nutze diesen Befehl auf dem Server, auf dem du dich bewerben möchtest.', ephemeral: true });
      }
      if (!isModuleEnabled(interaction.guildId, 'applications')) {
        return interaction.reply({ content: 'Aktiviere zuerst das Bewerbungsmodul über /setup.', ephemeral: true });
      }

      try {
        if (interaction.commandName === 'application-config') {
          if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
            return interaction.reply({ content: 'Du benötigst „Server verwalten“.', ephemeral: true });
          }
          const channel = interaction.options.getChannel('kanal', true);
          const teamRole = interaction.options.getRole('teamrolle');
          upsertGuild(interaction.guildId, interaction.guild.name);
          const settings = readSettings(interaction.guildId);
          settings.applicationLogChannelId = channel.id;
          settings.applicationTeamRoleId = teamRole?.id || null;
          db.prepare('UPDATE guilds SET settings = ? WHERE guild_id = ?')
            .run(JSON.stringify(settings), interaction.guildId);
          return interaction.reply({ content: `Bewerbungsprotokoll gespeichert: ${channel}.`, ephemeral: true });
        }

        if (interaction.commandName === 'application-questions') {
          if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
            return interaction.reply({ content: 'Du benötigst „Server verwalten“.', ephemeral: true });
          }
          const type = interaction.options.getString('art', true);
          const questions = ['frage1', 'frage2', 'frage3', 'frage4', 'frage5']
            .map((name) => interaction.options.getString(name))
            .filter((value) => typeof value === 'string' && value.trim())
            .map((value) => value.trim());
          if (questions.length < 2) {
            return interaction.reply({ content: 'Es müssen mindestens zwei Fragen vorhanden sein.', ephemeral: true });
          }
          upsertGuild(interaction.guildId, interaction.guild.name);
          const settings = readSettings(interaction.guildId);
          settings.applicationQuestions ||= {};
          settings.applicationQuestions[type] = questions;
          db.prepare('UPDATE guilds SET settings = ? WHERE guild_id = ?')
            .run(JSON.stringify(settings), interaction.guildId);
          return interaction.reply({
            content: `Die individuellen Fragen für ${type} wurden gespeichert (${questions.length} Fragen).`,
            ephemeral: true
          });
        }

        if (interaction.commandName === 'application-review') {
          if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
            return interaction.reply({ content: 'Du benötigst „Server verwalten“.', ephemeral: true });
          }
          const id = interaction.options.getInteger('id', true);
          const status = interaction.options.getString('status', true);
          const record = db.prepare('SELECT * FROM applications WHERE guild_id = ? AND id = ?')
            .get(interaction.guildId, id);
          if (!record) return interaction.reply({ content: 'Diese Bewerbung wurde nicht gefunden.', ephemeral: true });
          if (record.status !== 'pending') {
            return interaction.reply({ content: `Diese Bewerbung wurde bereits entschieden: ${statusLabels[record.status] || record.status}.`, ephemeral: true });
          }

          db.prepare('UPDATE applications SET status = ?, decided_by = ?, updated_at = ? WHERE guild_id = ? AND id = ?')
            .run(status, interaction.user.id, new Date().toISOString(), interaction.guildId, id);

          const user = await client.users.fetch(record.user_id).catch(() => null);
          if (user) {
            await user.send(
              status === 'accepted'
                ? `Deine Bewerbung #${id} auf **${interaction.guild.name}** wurde angenommen.`
                : `Deine Bewerbung #${id} auf **${interaction.guild.name}** wurde leider abgelehnt.`
            ).catch(() => {});
          }
          return interaction.reply({
            content: `Bewerbung #${id} wurde ${status === 'accepted' ? 'angenommen' : 'abgelehnt'}.${user ? ' Der Bewerber wurde per DM benachrichtigt.' : ' Die DM konnte nicht zugestellt werden.'}`,
            ephemeral: true
          });
        }

        if (interaction.commandName === 'apply-cancel') {
          const session = db.prepare('SELECT guild_id FROM application_sessions WHERE user_id = ?')
            .get(interaction.user.id);
          if (!session || session.guild_id !== interaction.guildId) {
            return interaction.reply({ content: 'Du hast auf diesem Server keine laufende Bewerbung.', ephemeral: true });
          }
          db.prepare('DELETE FROM application_sessions WHERE user_id = ? AND guild_id = ?')
            .run(interaction.user.id, interaction.guildId);
          return interaction.reply({ content: 'Deine laufende Bewerbung wurde abgebrochen.', ephemeral: true });
        }

        const settings = readSettings(interaction.guildId);
        if (!settings.applicationLogChannelId) {
          return interaction.reply({ content: 'Das Bewerbungssystem ist noch nicht eingerichtet. Das Team muss /application-config nutzen.', ephemeral: true });
        }
        const existing = db.prepare('SELECT guild_id FROM application_sessions WHERE user_id = ?')
          .get(interaction.user.id);
        if (existing) {
          return interaction.reply({ content: 'Du hast bereits eine laufende Bewerbung. Beende sie zuerst per DM oder nutze /apply-cancel.', ephemeral: true });
        }

        const type = interaction.options.getString('art', true);
        const questions = getQuestions(interaction.guildId, type);
        if (!questions) return interaction.reply({ content: 'Diese Bewerbungsart ist nicht verfügbar.', ephemeral: true });

        await interaction.deferReply({ ephemeral: true });
        const dm = await interaction.user.createDM();
        db.prepare(`
          INSERT INTO application_sessions (user_id, guild_id, application_type, answers, current_question, created_at)
          VALUES (?, ?, ?, '[]', 0, ?)
        `).run(interaction.user.id, interaction.guildId, type, new Date().toISOString());

        try {
          await dm.send(`Deine **${type}**-Bewerbung auf **${interaction.guild.name}** beginnt.\n\n**Frage 1/${questions.length}:** ${questions[0]}\n\nAntworte direkt auf diese Nachricht. Mit /apply-cancel kannst du abbrechen.`);
          return interaction.editReply({ content: 'Ich habe dir eine DM geschickt. Beantworte die Fragen dort nacheinander.' });
        } catch (error) {
          db.prepare('DELETE FROM application_sessions WHERE user_id = ?').run(interaction.user.id);
          throw error;
        }
      } catch (error) {
        console.error('[NAVARO] Application module error:', error);
        const message = 'Das Bewerbungssystem konnte nicht gestartet oder verarbeitet werden. Prüfe, ob deine DMs geöffnet sind.';
        if (interaction.deferred) await interaction.editReply({ content: message }).catch(() => {});
        else if (!interaction.replied) await interaction.reply({ content: message, ephemeral: true }).catch(() => {});
      }
    });

    client.on(Events.GuildMemberRemove, (member) => {
      db.prepare('DELETE FROM application_sessions WHERE guild_id = ? AND user_id = ?')
        .run(member.guild.id, member.id);
    });

    client.on(Events.MessageCreate, async (message) => {
      if (message.author.bot || message.guild) return;
      const session = db.prepare('SELECT * FROM application_sessions WHERE user_id = ?')
        .get(message.author.id);
      if (!session) return;

      try {
        const questions = getQuestions(session.guild_id, session.application_type);
        if (!questions) {
          db.prepare('DELETE FROM application_sessions WHERE user_id = ?').run(message.author.id);
          return message.reply('Diese Bewerbungsart ist nicht mehr verfügbar. Bitte starte eine neue Bewerbung.');
        }

        const answerText = [
          message.content.trim(),
          ...[...message.attachments.values()].map((attachment) => attachment.url)
        ].filter(Boolean).join('\n').slice(0, 2000);
        if (!answerText) {
          return message.reply('Bitte sende eine Textantwort oder eine Datei mit einer kurzen Erklärung.');
        }

        const answers = JSON.parse(session.answers || '[]');
        answers.push(answerText);
        const nextQuestion = session.current_question + 1;

        if (nextQuestion < questions.length) {
          db.prepare('UPDATE application_sessions SET answers = ?, current_question = ? WHERE user_id = ?')
            .run(JSON.stringify(answers), nextQuestion, message.author.id);
          return message.reply(`**Frage ${nextQuestion + 1}/${questions.length}:** ${questions[nextQuestion]}`);
        }

        const inserted = db.prepare(`
          INSERT INTO applications (guild_id, user_id, application_type, answers, status, created_at, updated_at)
          VALUES (?, ?, ?, ?, 'pending', ?, ?)
        `).run(
          session.guild_id,
          message.author.id,
          session.application_type,
          JSON.stringify(answers),
          new Date().toISOString(),
          new Date().toISOString()
        );
        const applicationId = Number(inserted.lastInsertRowid);
        db.prepare('DELETE FROM application_sessions WHERE user_id = ?').run(message.author.id);

        const record = {
          id: applicationId,
          guild_id: session.guild_id,
          user_id: message.author.id,
          application_type: session.application_type
        };
        let logged = false;
        try {
          logged = await sendApplicationLog(client, record, answers);
        } catch (error) {
          console.error('[NAVARO] Application log failed:', error);
        }

        await message.reply(
          `Danke! Deine Bewerbung #${applicationId} wurde gespeichert.${logged ? ' Das Team wurde benachrichtigt.' : ' Das Teamprotokoll konnte nicht erreicht werden; die Bewerbung ist trotzdem gespeichert.'}`
        );
      } catch (error) {
        console.error('[NAVARO] Application DM handler failed:', error);
        await message.reply('Deine Antwort konnte nicht gespeichert werden. Bitte sende sie erneut oder wende dich an das Serverteam.').catch(() => {});
      }
    });
  }
};
