import { REST, Routes, SlashCommandBuilder, PermissionFlagsBits } from 'discord.js';
import { getPublicCommands } from './ModuleManager.js';
import { setupCommand, handleSetupInteraction } from './SetupDashboard.js';
import { upsertGuild, db } from './Database.js';

const help = new SlashCommandBuilder()
  .setName('help')
  .setDescription('Zeigt NAVARO-Informationen und Funktionsbefehle');

const owner = new SlashCommandBuilder()
  .setName('owner')
  .setDescription('NAVARO Owner-Verwaltung')
  .addSubcommand(s => s.setName('lock').setDescription('Server sperren')
    .addStringOption(o => o.setName('server_id').setDescription('Discord Server-ID').setRequired(true)))
  .addSubcommand(s => s.setName('unlock').setDescription('Server entsperren')
    .addStringOption(o => o.setName('server_id').setDescription('Discord Server-ID').setRequired(true)))
  .addSubcommand(s => s.setName('disablemodules').setDescription('Alle Module deaktivieren')
    .addStringOption(o => o.setName('server_id').setDescription('Discord Server-ID').setRequired(true)))
  .addSubcommand(s => s.setName('leave').setDescription('Bot aus Server entfernen')
    .addStringOption(o => o.setName('server_id').setDescription('Discord Server-ID').setRequired(true)));

export async function registerCommands(client) {
  const rest = new REST({ version: '10' }).setToken(process.env.BOT_TOKEN);
  const commands = [setupCommand.toJSON(), help.toJSON(), owner.toJSON(), ...getPublicCommands()];
  await rest.put(Routes.applicationCommands(process.env.BOT_CLIENT_ID), { body: commands });
  console.log('[NAVARO] ' + commands.length + ' globale Commands registriert; Einstellungen laufen zentral über /setup.');
}

export async function handleCommand(client, interaction) {
  try {
    if (await handleSetupInteraction(interaction)) return;
    if (!interaction.isChatInputCommand()) return;

    if (interaction.commandName === 'help') {
      return interaction.reply({
        content: '**NAVARO Studios**\nNutze /setup, um Module zu aktivieren und sämtliche Servereinstellungen zentral zu verwalten. Funktionsbefehle stehen je nach aktiviertem Modul zur Verfügung. Im Kanal #navaro-readme findest du die ausführliche Anleitung.',
        ephemeral: true
      });
    }

    if (interaction.commandName === 'owner') {
      if (interaction.user.id !== process.env.BOT_OWNER_ID) {
        return interaction.reply({ content: 'Nur der Bot-Owner darf diesen Befehl verwenden.', ephemeral: true });
      }
      const id = interaction.options.getString('server_id', true);
      const sub = interaction.options.getSubcommand();
      const target = client.guilds.cache.get(id);
      if (!target) return interaction.reply({ content: 'Der Bot ist nicht in diesem Server.', ephemeral: true });
      upsertGuild(id, target.name);

      if (sub === 'lock') db.prepare('UPDATE guilds SET locked=1 WHERE guild_id=?').run(id);
      else if (sub === 'unlock') db.prepare('UPDATE guilds SET locked=0 WHERE guild_id=?').run(id);
      else if (sub === 'disablemodules') db.prepare("UPDATE guilds SET modules='[]' WHERE guild_id=?").run(id);
      else if (sub === 'leave') {
        await target.leave();
        return interaction.reply({ content: 'Bot hat den Server verlassen.', ephemeral: true });
      }
      return interaction.reply({ content: 'Owner-Aktion ausgeführt.', ephemeral: true });
    }
  } catch (error) {
    console.error('[NAVARO] Command error:', error);
    if (interaction.isRepliable() && !interaction.replied && !interaction.deferred) {
      await interaction.reply({ content: 'Ein Fehler ist aufgetreten. Das Ereignis wurde protokolliert.', ephemeral: true }).catch(() => {});
    }
  }
}
