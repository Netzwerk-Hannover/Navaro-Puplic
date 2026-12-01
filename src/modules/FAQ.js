import { Events, SlashCommandBuilder, PermissionFlagsBits } from 'discord.js';
import { isModuleEnabled } from '../core/ModuleManager.js';
import { db } from '../core/Database.js';
import { createGuildEmbed } from '../core/Embed.js';

const command = new SlashCommandBuilder()
  .setName('faq')
  .setDescription('Durchsucht und verwaltet häufige Fragen')
  .addSubcommand((subcommand) => subcommand
    .setName('add')
    .setDescription('Einen FAQ-Eintrag erstellen')
    .addStringOption((option) => option.setName('frage').setDescription('Häufige Frage').setMaxLength(200).setRequired(true))
    .addStringOption((option) => option.setName('antwort').setDescription('Antwort auf die Frage').setMaxLength(1500).setRequired(true))
    .addStringOption((option) => option.setName('kategorie').setDescription('Kategorie').setMaxLength(60).setRequired(false)))
  .addSubcommand((subcommand) => subcommand
    .setName('remove')
    .setDescription('Einen FAQ-Eintrag löschen')
    .addIntegerOption((option) => option.setName('id').setDescription('FAQ-ID').setMinValue(1).setRequired(true)))
  .addSubcommand((subcommand) => subcommand
    .setName('search')
    .setDescription('FAQ-Einträge suchen')
    .addStringOption((option) => option.setName('text').setDescription('Suchbegriff').setMinLength(2).setMaxLength(100).setRequired(true)))
  .addSubcommand((subcommand) => subcommand
    .setName('list')
    .setDescription('FAQ-Einträge anzeigen')
    .addStringOption((option) => option.setName('kategorie').setDescription('Optionale Kategorie').setMaxLength(60).setRequired(false)));

function faqEmbed(guildId, title, rows) {
  const fields = rows.slice(0, 25).map((row) => ({
    name: `#${row.id} · ${row.question}`.slice(0, 256),
    value: `**Kategorie:** ${row.category}\n${row.answer}`.slice(0, 1024),
    inline: false
  }));
  return createGuildEmbed(guildId, {
    title,
    description: rows.length ? 'Gespeicherte FAQ-Einträge für diesen Server:' : 'Keine passenden FAQ-Einträge gefunden.',
    fields
  });
}

export default {
  id: 'faq',
  name: 'FAQ',
  description: 'Servergetrennte FAQ-Datenbank mit Kategorien, Suche, Liste und Verwaltung',
  commands: [command.toJSON()],

  async setup(client) {
    client.on(Events.InteractionCreate, async (interaction) => {
      if (!interaction.isChatInputCommand() || interaction.commandName !== 'faq') return;
      if (!interaction.inGuild()) {
        return interaction.reply({ content: 'FAQ ist nur auf einem Server verfügbar.', ephemeral: true });
      }
      if (!isModuleEnabled(interaction.guildId, 'faq')) {
        return interaction.reply({ content: 'Aktiviere zuerst das FAQ-Modul über /setup.', ephemeral: true });
      }

      try {
        const subcommand = interaction.options.getSubcommand();

        if (subcommand === 'add') {
          if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
            return interaction.reply({ content: 'Du benötigst „Server verwalten“, um FAQ-Einträge anzulegen.', ephemeral: true });
          }
          const question = interaction.options.getString('frage', true).trim();
          const answer = interaction.options.getString('antwort', true).trim();
          const category = interaction.options.getString('kategorie')?.trim() || 'Allgemein';
          const result = db.prepare(`
            INSERT INTO faq_entries (guild_id, category, question, answer, created_by, created_at)
            VALUES (?, ?, ?, ?, ?, ?)
          `).run(interaction.guildId, category, question, answer, interaction.user.id, new Date().toISOString());
          return interaction.reply({ content: `FAQ-Eintrag #${result.lastInsertRowid} wurde gespeichert.`, ephemeral: true });
        }

        if (subcommand === 'remove') {
          if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
            return interaction.reply({ content: 'Du benötigst „Server verwalten“, um FAQ-Einträge zu löschen.', ephemeral: true });
          }
          const id = interaction.options.getInteger('id', true);
          const result = db.prepare('DELETE FROM faq_entries WHERE guild_id = ? AND id = ?')
            .run(interaction.guildId, id);
          return interaction.reply({
            content: result.changes ? `FAQ-Eintrag #${id} wurde gelöscht.` : 'Dieser FAQ-Eintrag wurde nicht gefunden.',
            ephemeral: true
          });
        }

        let rows;
        let title;
        if (subcommand === 'search') {
          const term = interaction.options.getString('text', true).trim();
          const pattern = `%${term.replace(/[\\%_]/g, '\\$&')}%`;
          rows = db.prepare(`
            SELECT id, category, question, answer
            FROM faq_entries
            WHERE guild_id = ? AND (question LIKE ? ESCAPE '\\' OR answer LIKE ? ESCAPE '\\')
            ORDER BY id DESC LIMIT 10
          `).all(interaction.guildId, pattern, pattern);
          title = `FAQ-Suche: ${term}`;
        } else {
          const category = interaction.options.getString('kategorie');
          rows = category
            ? db.prepare('SELECT id, category, question, answer FROM faq_entries WHERE guild_id = ? AND category = ? ORDER BY id DESC LIMIT 25').all(interaction.guildId, category)
            : db.prepare('SELECT id, category, question, answer FROM faq_entries WHERE guild_id = ? ORDER BY id DESC LIMIT 25').all(interaction.guildId);
          title = category ? `FAQ · ${category}` : 'FAQ-Übersicht';
        }

        const embed = faqEmbed(interaction.guildId, title, rows);
        return interaction.reply({ embeds: [embed], ephemeral: true });
      } catch (error) {
        console.error('[NAVARO] FAQ module error:', error);
        const message = 'Die FAQ-Aktion ist fehlgeschlagen. Prüfe die Eingaben und versuche es erneut.';
        if (interaction.deferred) await interaction.editReply({ content: message }).catch(() => {});
        else if (!interaction.replied) await interaction.reply({ content: message, ephemeral: true }).catch(() => {});
      }
    });
  }
};
