import {
  Events,
  SlashCommandBuilder,
  PermissionFlagsBits,
  ChannelType
} from 'discord.js';
import { db } from '../core/Database.js';
import { isModuleEnabled } from '../core/ModuleManager.js';
import { createGuildEmbed } from '../core/Embed.js';

const symbols = ['1️⃣', '2️⃣', '3️⃣', '4️⃣', '5️⃣'];

const createCommand = new SlashCommandBuilder()
  .setName('poll')
  .setDescription('Erstellt eine Abstimmung mit bis zu fünf Antwortmöglichkeiten')
  .addStringOption((option) => option
    .setName('frage')
    .setDescription('Deine Abstimmungsfrage')
    .setMaxLength(220)
    .setRequired(true))
  .addStringOption((option) => option.setName('option1').setDescription('Erste Antwortmöglichkeit').setMaxLength(80).setRequired(true))
  .addStringOption((option) => option.setName('option2').setDescription('Zweite Antwortmöglichkeit').setMaxLength(80).setRequired(true))
  .addStringOption((option) => option.setName('option3').setDescription('Dritte Antwortmöglichkeit').setMaxLength(80).setRequired(false))
  .addStringOption((option) => option.setName('option4').setDescription('Vierte Antwortmöglichkeit').setMaxLength(80).setRequired(false))
  .addStringOption((option) => option.setName('option5').setDescription('Fünfte Antwortmöglichkeit').setMaxLength(80).setRequired(false))
  .addIntegerOption((option) => option
    .setName('dauer')
    .setDescription('Laufzeit in Minuten (Standard: 1440 = 24 Stunden)')
    .setMinValue(1)
    .setMaxValue(10080)
    .setRequired(false));

const closeCommand = new SlashCommandBuilder()
  .setName('poll-close')
  .setDescription('Beendet eine laufende Abstimmung')
  .setDefaultMemberPermissions(PermissionFlagsBits.ManageMessages)
  .addStringOption((option) => option
    .setName('nachrichten_id')
    .setDescription('Nachrichten-ID der Abstimmung')
    .setMinLength(17)
    .setMaxLength(20)
    .setRequired(true));

function pollEmbed(guildId, poll, counts = null) {
  const options = JSON.parse(poll.options);
  const fields = options.map((option, index) => ({
    name: symbols[index] + ' ' + option,
    value: counts ? String(counts[index] || 0) + ' Stimme(n)' : 'Stimme mit der Reaktion ab',
    inline: false
  }));

  return createGuildEmbed(guildId, {
    title: 'Abstimmung',
    description: poll.question,
    fields: [
      ...fields,
      {
        name: 'Status',
        value: poll.status === 'open' ? 'Läuft' : 'Beendet',
        inline: true
      },
      {
        name: 'Ende',
        value: poll.ends_at ? '<t:' + Math.floor(new Date(poll.ends_at).getTime() / 1000) + ':R>' : 'Manuell',
        inline: true
      }
    ]
  });
}

async function fetchCounts(message, options) {
  const counts = [];
  for (let index = 0; index < options.length; index += 1) {
    const reaction = message.reactions.cache.get(symbols[index]);
    if (!reaction) {
      counts.push(0);
      continue;
    }
    const users = await reaction.users.fetch().catch(() => null);
    counts.push(users ? users.filter((user) => !user.bot).size : Math.max(0, reaction.count - 1));
  }
  return counts;
}

async function finishPoll(client, poll) {
  if (poll.status !== 'open') return false;
  const guild = await client.guilds.fetch(poll.guild_id).catch(() => null);
  const channel = guild ? await guild.channels.fetch(poll.channel_id).catch(() => null) : null;
  const message = channel?.messages
    ? await channel.messages.fetch(poll.message_id).catch(() => null)
    : null;

  if (message) {
    const options = JSON.parse(poll.options);
    const counts = await fetchCounts(message, options);
    const updated = { ...poll, status: 'closed' };
    await message.edit({ embeds: [pollEmbed(poll.guild_id, updated, counts)] }).catch((error) => {
      console.error('[NAVARO] Poll edit failed:', error);
    });
  }

  db.prepare("UPDATE polls SET status = 'closed', closed_at = ? WHERE id = ? AND status = 'open'")
    .run(new Date().toISOString(), poll.id);
  return true;
}

export default {
  id: 'polls',
  name: 'Umfragen',
  description: 'Abstimmungen mit bis zu fünf Optionen, Reaktionen und automatischem Ende',
  commands: [createCommand.toJSON(), closeCommand.toJSON()],

  async setup(client) {
    client.on(Events.InteractionCreate, async (interaction) => {
      if (!interaction.isChatInputCommand() || !['poll', 'poll-close'].includes(interaction.commandName)) return;
      if (!interaction.inGuild()) {
        return interaction.reply({ content: 'Umfragen können nur auf einem Server erstellt oder verwaltet werden.', ephemeral: true });
      }
      if (!isModuleEnabled(interaction.guildId, 'polls')) {
        return interaction.reply({ content: 'Aktiviere zuerst das Umfragen-Modul über /setup.', ephemeral: true });
      }

      try {
        if (interaction.commandName === 'poll-close') {
          if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageMessages)) {
            return interaction.reply({ content: 'Du benötigst „Nachrichten verwalten“.', ephemeral: true });
          }
          const messageId = interaction.options.getString('nachrichten_id', true);
          const poll = db.prepare("SELECT * FROM polls WHERE guild_id = ? AND message_id = ? AND status = 'open'")
            .get(interaction.guildId, messageId);
          if (!poll) return interaction.reply({ content: 'Keine offene Abstimmung mit dieser Nachrichten-ID gefunden.', ephemeral: true });
          await interaction.deferReply({ ephemeral: true });
          await finishPoll(client, poll);
          return interaction.editReply({ content: 'Die Abstimmung wurde beendet.' });
        }

        if (!interaction.channel?.isTextBased() || typeof interaction.channel.send !== 'function') {
          return interaction.reply({ content: 'Erstelle die Abstimmung in einem Textkanal.', ephemeral: true });
        }
        const question = interaction.options.getString('frage', true).trim();
        const options = ['option1', 'option2', 'option3', 'option4', 'option5']
          .map((name) => interaction.options.getString(name))
          .filter((value) => typeof value === 'string' && value.trim())
          .map((value) => value.trim());
        if (options.length < 2) {
          return interaction.reply({ content: 'Eine Abstimmung benötigt mindestens zwei Antwortmöglichkeiten.', ephemeral: true });
        }
        if (new Set(options.map((value) => value.toLocaleLowerCase('de-DE'))).size !== options.length) {
          return interaction.reply({ content: 'Die Antwortmöglichkeiten müssen unterschiedlich sein.', ephemeral: true });
        }

        await interaction.deferReply({ ephemeral: true });
        const duration = interaction.options.getInteger('dauer') || 1440;
        const endsAt = new Date(Date.now() + duration * 60_000).toISOString();
        const temporary = {
          question,
          options: JSON.stringify(options),
          status: 'open',
          ends_at: endsAt
        };
        const message = await interaction.channel.send({
          embeds: [pollEmbed(interaction.guildId, temporary)],
          allowedMentions: { parse: [] }
        });

        try {
          for (let index = 0; index < options.length; index += 1) {
            await message.react(symbols[index]);
          }
          const inserted = db.prepare(`
            INSERT INTO polls (guild_id, channel_id, message_id, created_by, question, options, status, ends_at, created_at)
            VALUES (?, ?, ?, ?, ?, ?, 'open', ?, ?)
          `).run(
            interaction.guildId,
            interaction.channelId,
            message.id,
            interaction.user.id,
            question,
            JSON.stringify(options),
            endsAt,
            new Date().toISOString()
          );

          await interaction.editReply({ content: 'Die Abstimmung #' + inserted.lastInsertRowid + ' wurde erstellt: ' + message.url });
        } catch (error) {
          await message.delete().catch(() => {});
          throw error;
        }
      } catch (error) {
        console.error('[NAVARO] Poll module error:', error);
        const response = 'Die Abstimmung konnte nicht erstellt oder beendet werden. Prüfe die Bot-Berechtigungen.';
        if (interaction.deferred) await interaction.editReply({ content: response }).catch(() => {});
        else if (!interaction.replied) await interaction.reply({ content: response, ephemeral: true }).catch(() => {});
      }
    });

    const sweep = async () => {
      const expired = db.prepare("SELECT * FROM polls WHERE status = 'open' AND ends_at IS NOT NULL AND ends_at <= ?")
        .all(new Date().toISOString());
      for (const poll of expired) {
        try {
          await finishPoll(client, poll);
        } catch (error) {
          console.error('[NAVARO] Poll auto-close failed:', error);
        }
      }
    };
    void sweep();
    const timer = setInterval(() => { void sweep(); }, 60_000);
    timer.unref();
  }
};
