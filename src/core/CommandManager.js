import {
  REST,
  Routes,
  SlashCommandBuilder,
  PermissionFlagsBits,
  ActionRowBuilder,
  StringSelectMenuBuilder
} from 'discord.js';
import { getModules } from './ModuleManager.js';
import { upsertGuild, getGuild, db } from './Database.js';
import { createGuildEmbed } from './Embed.js';

const setup = new SlashCommandBuilder()
  .setName('setup')
  .setDescription('NAVARO: Servermodule einrichten')
  .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
  .addIntegerOption((option) => option
    .setName('seite')
    .setDescription('Modulseite (je 25 Module)')
    .setMinValue(1)
    .setRequired(false));

const help = new SlashCommandBuilder()
  .setName('help')
  .setDescription('Zeigt die NAVARO-Hilfe');

const modulesCommand = new SlashCommandBuilder()
  .setName('modules')
  .setDescription('Zeigt aktivierte und verfügbare Module');

const pingCommand = new SlashCommandBuilder()
  .setName('ping')
  .setDescription('Zeigt die aktuelle Bot-Latenz');

const inviteCommand = new SlashCommandBuilder()
  .setName('invite')
  .setDescription('Zeigt den Einladungslink für deinen Discord-Server');

const botInfoCommand = new SlashCommandBuilder()
  .setName('botinfo')
  .setDescription('Zeigt Informationen über NAVARO Studios');

const serverInfoCommand = new SlashCommandBuilder()
  .setName('serverinfo')
  .setDescription('Zeigt Informationen über diesen Discord-Server');

const userInfoCommand = new SlashCommandBuilder()
  .setName('userinfo')
  .setDescription('Zeigt Informationen über ein Mitglied')
  .addUserOption((option) => option
    .setName('nutzer')
    .setDescription('Mitglied')
    .setRequired(false));

const design = new SlashCommandBuilder()
  .setName('design')
  .setDescription('Serverindividuelles Embed-Design')
  .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
  .addSubcommand((subcommand) => subcommand
    .setName('color')
    .setDescription('Embed-Farbe setzen oder vollständig deaktivieren')
    .addStringOption((option) => option
      .setName('wert')
      .setDescription('Hex-Farbcode wie #005aff oder off')
      .setMaxLength(7)
      .setRequired(true)))
  .addSubcommand((subcommand) => subcommand
    .setName('footer')
    .setDescription('Standard-Footer festlegen oder entfernen')
    .addStringOption((option) => option
      .setName('text')
      .setDescription('Leer lassen, um den Footer zu entfernen')
      .setMaxLength(200)
      .setRequired(false)))
  .addSubcommand((subcommand) => subcommand
    .setName('timestamp')
    .setDescription('Embed-Zeitstempel ein- oder ausschalten')
    .addBooleanOption((option) => option
      .setName('aktiv')
      .setDescription('Zeitstempel anzeigen')
      .setRequired(true)))
  .addSubcommand((subcommand) => subcommand
    .setName('thumbnail')
    .setDescription('Standard-Thumbnail setzen oder entfernen')
    .addStringOption((option) => option.setName('url').setDescription('HTTPS-Bildadresse oder off').setMaxLength(500).setRequired(true)))
  .addSubcommand((subcommand) => subcommand
    .setName('banner')
    .setDescription('Standard-Banner setzen oder entfernen')
    .addStringOption((option) => option.setName('url').setDescription('HTTPS-Bildadresse oder off').setMaxLength(500).setRequired(true)))
  .addSubcommand((subcommand) => subcommand
    .setName('preview')
    .setDescription('Zeigt eine Vorschau des aktuellen Designs'));

const owner = new SlashCommandBuilder()
  .setName('owner')
  .setDescription('NAVARO Owner-Verwaltung')
  .addSubcommand((subcommand) => subcommand
    .setName('lock')
    .setDescription('Server sperren')
    .addStringOption((option) => option.setName('server_id').setDescription('Discord Server-ID').setRequired(true)))
  .addSubcommand((subcommand) => subcommand
    .setName('unlock')
    .setDescription('Server entsperren')
    .addStringOption((option) => option.setName('server_id').setDescription('Discord Server-ID').setRequired(true)))
  .addSubcommand((subcommand) => subcommand
    .setName('disablemodules')
    .setDescription('Alle Module deaktivieren')
    .addStringOption((option) => option.setName('server_id').setDescription('Discord Server-ID').setRequired(true)))
  .addSubcommand((subcommand) => subcommand
    .setName('leave')
    .setDescription('Bot aus Server entfernen')
    .addStringOption((option) => option.setName('server_id').setDescription('Discord Server-ID').setRequired(true)));

const HEX_COLOR = /^#[0-9a-f]{6}$/i;

function readSettings(guildId) {
  try {
    return JSON.parse(getGuild(guildId)?.settings || '{}');
  } catch {
    return {};
  }
}

function enabledModules(guildId) {
  try {
    return JSON.parse(getGuild(guildId)?.modules || '[]');
  } catch {
    return [];
  }
}

function setupRow(page, modules, enabled) {
  const pageModules = modules.slice((page - 1) * 25, page * 25);
  if (!pageModules.length) return null;

  const menu = new StringSelectMenuBuilder()
    .setCustomId(`navaro:setup:modules:${page}`)
    .setPlaceholder(`Module auswählen · Seite ${page}`)
    .setMinValues(0)
    .setMaxValues(pageModules.length)
    .addOptions(pageModules.map((module) => ({
      label: String(module.name || module.id).slice(0, 100),
      value: module.id,
      description: String(module.description || module.name || module.id).slice(0, 100),
      default: enabled.includes(module.id)
    })));

  return new ActionRowBuilder().addComponents(menu);
}

function formatUptime(milliseconds) {
  const totalSeconds = Math.max(0, Math.floor(milliseconds / 1000));
  const days = Math.floor(totalSeconds / 86400);
  const hours = Math.floor((totalSeconds % 86400) / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  return [days ? days + 'd' : null, hours ? hours + 'h' : null, minutes + 'm'].filter(Boolean).join(' ');
}

function moduleSummary(modules, enabled) {
  if (!modules.length) return 'Es sind noch keine Module geladen.';
  return modules.map((module) => {
    const status = enabled.includes(module.id) ? '✅' : '▫️';
    const commands = (module.commands || []).map((command) => `/${command.name}`).join(', ');
    return `${status} **${module.name || module.id}** · ${module.description || 'Keine Beschreibung'}${commands ? `\n   ${commands}` : ''}`;
  }).join('\n').slice(0, 3900);
}

export async function registerCommands(client) {
  const rest = new REST({ version: '10' }).setToken(process.env.BOT_TOKEN);
  const moduleCommands = getModules().flatMap((module) => module.commands || []);
  const definitions = [
    setup.toJSON(),
    help.toJSON(),
    modulesCommand.toJSON(),
    pingCommand.toJSON(),
    inviteCommand.toJSON(),
    botInfoCommand.toJSON(),
    serverInfoCommand.toJSON(),
    userInfoCommand.toJSON(),
    design.toJSON(),
    owner.toJSON(),
    ...moduleCommands
  ];

  const seen = new Set();
  const duplicates = [];
  for (const command of definitions) {
    if (seen.has(command.name)) duplicates.push(command.name);
    seen.add(command.name);
  }
  if (duplicates.length) {
    throw new Error(`Doppelte Slash-Commands erkannt: ${[...new Set(duplicates)].join(', ')}`);
  }

  await rest.put(Routes.applicationCommands(process.env.BOT_CLIENT_ID), { body: definitions });
  console.log(`[NAVARO] ${definitions.length} globale Commands registriert.`);
}

export async function handleCommand(client, interaction) {
  try {
    if (interaction.isStringSelectMenu() && interaction.customId.startsWith('navaro:setup:modules:')) {
      if (!interaction.inGuild()) {
        return interaction.reply({ content: 'Nur auf einem Server nutzbar.', ephemeral: true });
      }
      if (!interaction.memberPermissions?.has(PermissionFlagsBits.Administrator)) {
        return interaction.reply({ content: 'Du benötigst Administratorrechte.', ephemeral: true });
      }
      if (getGuild(interaction.guildId)?.locked) {
        return interaction.reply({ content: 'Dieser Server ist für NAVARO gesperrt. Wende dich an den Bot-Support.', ephemeral: true });
      }

      const page = Number.parseInt(interaction.customId.split(':').at(-1), 10);
      const modules = getModules();
      const pageModules = modules.slice((page - 1) * 25, page * 25);
      if (!Number.isInteger(page) || page < 1 || !pageModules.length) {
        return interaction.reply({ content: 'Diese Modulseite existiert nicht mehr. Starte /setup erneut.', ephemeral: true });
      }

      const pageIds = new Set(pageModules.map((module) => module.id));
      const selectedOnPage = new Set(interaction.values.filter((id) => pageIds.has(id)));
      const previous = enabledModules(interaction.guildId);
      const selected = [...new Set([
        ...previous.filter((id) => !pageIds.has(id)),
        ...selectedOnPage
      ])];

      upsertGuild(interaction.guildId, interaction.guild.name);
      db.prepare('UPDATE guilds SET modules = ? WHERE guild_id = ?')
        .run(JSON.stringify(selected), interaction.guildId);

      return interaction.update({
        content: `Module gespeichert. Aktiv: ${selected.length}. Seite ${page}/${Math.max(1, Math.ceil(modules.length / 25))}. Du kannst die Auswahl hier weiter ändern oder mit /setup eine andere Seite öffnen.`,
        components: [setupRow(page, modules, selected)].filter(Boolean)
      });
    }

    if (!interaction.isChatInputCommand()) return;

    if (interaction.commandName === 'help') {
      const modules = getModules();
      const body = moduleSummary(modules, interaction.guildId ? enabledModules(interaction.guildId) : []);
      const embed = createGuildEmbed(interaction.guildId, {
        title: 'NAVARO Studios · Hilfe',
        description: `Nutze /setup zur Einrichtung und /modules für den Modulstatus.\n\n${body}`
      });
      return interaction.reply({ embeds: [embed], ephemeral: true });
    }

    if (interaction.commandName === 'ping') {
      const latency = Math.max(0, Math.round(client.ws.ping));
      return interaction.reply({
        embeds: [createGuildEmbed(interaction.guildId, {
          title: 'NAVARO · Verbindung',
          description: `WebSocket-Latenz: **${latency} ms**`
        })],
        ephemeral: true
      });
    }

    if (interaction.commandName === 'invite') {
      const inviteUrl = client.generateInvite({ scopes: ['bot', 'applications.commands'] });
      return interaction.reply({
        content: `Hier kannst du NAVARO Studios zu deinem Server hinzufügen:\n${inviteUrl}`,
        ephemeral: true
      });
    }

    if (interaction.commandName === 'botinfo') {
      const embed = createGuildEmbed(interaction.guildId, {
        title: 'NAVARO Studios · Bot-Informationen',
        description: 'Modularer Discord-Bot für Community-, Support-, Moderations- und Roleplay-Server.',
        thumbnail: client.user.displayAvatarURL({ extension: 'png', size: 256 }),
        fields: [
          { name: 'Server', value: client.guilds.cache.size.toLocaleString('de-DE'), inline: true },
          { name: 'WebSocket', value: Math.round(client.ws.ping) + ' ms', inline: true },
          { name: 'Laufzeit', value: formatUptime(client.uptime || 0), inline: true },
          { name: 'Node.js', value: process.version, inline: true },
          { name: 'Version', value: '1.0.0', inline: true }
        ]
      });
      return interaction.reply({ embeds: [embed], ephemeral: true });
    }

    if (interaction.commandName === 'serverinfo') {
      if (!interaction.inGuild()) {
        return interaction.reply({ content: 'Dieser Befehl muss auf einem Server genutzt werden.', ephemeral: true });
      }
      const guild = interaction.guild;
      const ownerMember = await guild.fetchOwner().catch(() => null);
      const embed = createGuildEmbed(guild.id, {
        title: guild.name,
        description: `Server-ID: ${guild.id}\nInhaber: ${ownerMember ? ownerMember.user.tag : 'Unbekannt'}`,
        thumbnail: guild.iconURL({ extension: 'png', size: 256 }) || undefined,
        fields: [
          { name: 'Mitglieder', value: guild.memberCount.toLocaleString('de-DE'), inline: true },
          { name: 'Kanäle', value: guild.channels.cache.size.toLocaleString('de-DE'), inline: true },
          { name: 'Rollen', value: guild.roles.cache.size.toLocaleString('de-DE'), inline: true },
          { name: 'Boost-Level', value: String(guild.premiumTier), inline: true },
          { name: 'Erstellt', value: `<t:${Math.floor(guild.createdTimestamp / 1000)}:D>`, inline: true }
        ]
      });
      return interaction.reply({ embeds: [embed], ephemeral: true });
    }

    if (interaction.commandName === 'userinfo') {
      if (!interaction.inGuild()) {
        return interaction.reply({ content: 'Dieser Befehl muss auf einem Server genutzt werden.', ephemeral: true });
      }
      const user = interaction.options.getUser('nutzer') || interaction.user;
      const member = await interaction.guild.members.fetch(user.id).catch(() => null);
      const embed = createGuildEmbed(interaction.guildId, {
        title: 'Mitgliedsinformationen',
        description: `Nutzer: <@${user.id}>\nID: ${user.id}`,
        thumbnail: user.displayAvatarURL({ extension: 'png', size: 256 }),
        fields: [
          { name: 'Konto erstellt', value: `<t:${Math.floor(user.createdTimestamp / 1000)}:D>`, inline: true },
          { name: 'Serverbeitritt', value: member?.joinedTimestamp ? `<t:${Math.floor(member.joinedTimestamp / 1000)}:D>` : 'Kein Servermitglied', inline: true },
          { name: 'Rollen', value: member ? String(Math.max(0, member.roles.cache.size - 1)) : '—', inline: true }
        ]
      });
      return interaction.reply({ embeds: [embed], ephemeral: true });
    }

    if (interaction.commandName === 'modules') {
      if (!interaction.inGuild()) {
        return interaction.reply({ content: 'Dieser Befehl muss auf einem Server genutzt werden.', ephemeral: true });
      }
      const modules = getModules();
      const enabled = enabledModules(interaction.guildId);
      const embed = createGuildEmbed(interaction.guildId, {
        title: 'Modulübersicht',
        description: moduleSummary(modules, enabled),
        footer: `Aktiviert: ${enabled.length} / ${modules.length}`
      });
      return interaction.reply({ embeds: [embed], ephemeral: true });
    }

    if (interaction.commandName === 'design') {
      if (!interaction.inGuild()) {
        return interaction.reply({ content: 'Das Design kann nur auf einem Server geändert werden.', ephemeral: true });
      }
      if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
        return interaction.reply({ content: 'Du benötigst „Server verwalten“.', ephemeral: true });
      }

      upsertGuild(interaction.guildId, interaction.guild.name);
      const settings = readSettings(interaction.guildId);
      settings.design ||= {};
      const subcommand = interaction.options.getSubcommand();

      if (subcommand === 'color') {
        const value = interaction.options.getString('wert', true).trim();
        if (value.toLowerCase() === 'off') {
          settings.design.colorEnabled = false;
        } else {
          if (!HEX_COLOR.test(value)) {
            return interaction.reply({ content: 'Bitte nutze einen Hex-Farbcode wie #005aff oder den Wert off.', ephemeral: true });
          }
          settings.design.color = value.toLowerCase();
          settings.design.colorEnabled = true;
        }
        db.prepare('UPDATE guilds SET settings = ? WHERE guild_id = ?')
          .run(JSON.stringify(settings), interaction.guildId);
        return interaction.reply({
          content: value.toLowerCase() === 'off'
            ? 'Die Embed-Farbe ist vollständig deaktiviert. Es wird keine Ersatzfarbe gesetzt.'
            : `Die Embed-Farbe wurde auf ${value.toLowerCase()} gesetzt.`,
          ephemeral: true
        });
      }

      if (subcommand === 'footer') {
        settings.design.footer = interaction.options.getString('text') || '';
        db.prepare('UPDATE guilds SET settings = ? WHERE guild_id = ?')
          .run(JSON.stringify(settings), interaction.guildId);
        return interaction.reply({
          content: settings.design.footer ? 'Der Standard-Footer wurde gespeichert.' : 'Der Standard-Footer wurde deaktiviert.',
          ephemeral: true
        });
      }

      if (subcommand === 'timestamp') {
        settings.design.timestamp = interaction.options.getBoolean('aktiv', true);
        db.prepare('UPDATE guilds SET settings = ? WHERE guild_id = ?')
          .run(JSON.stringify(settings), interaction.guildId);
        return interaction.reply({
          content: `Embed-Zeitstempel: ${settings.design.timestamp ? 'aktiviert' : 'deaktiviert'}.`,
          ephemeral: true
        });
      }

      if (subcommand === 'thumbnail' || subcommand === 'banner') {
        const value = interaction.options.getString('url', true).trim();
        const key = subcommand === 'thumbnail' ? 'thumbnail' : 'image';
        if (value.toLowerCase() === 'off') {
          delete settings.design[key];
        } else {
          let parsed;
          try { parsed = new URL(value); } catch {
            return interaction.reply({ content: 'Die Bildadresse ist ungültig. Nutze eine HTTPS-Adresse oder off.', ephemeral: true });
          }
          if (parsed.protocol !== 'https:') {
            return interaction.reply({ content: 'Aus Sicherheitsgründen sind nur HTTPS-Bildadressen erlaubt.', ephemeral: true });
          }
          settings.design[key] = value;
        }
        db.prepare('UPDATE guilds SET settings = ? WHERE guild_id = ?')
          .run(JSON.stringify(settings), interaction.guildId);
        return interaction.reply({
          content: value.toLowerCase() === 'off'
            ? (subcommand === 'thumbnail' ? 'Das Standard-Thumbnail wurde entfernt.' : 'Das Standard-Banner wurde entfernt.')
            : (subcommand === 'thumbnail' ? 'Das Standard-Thumbnail wurde gespeichert.' : 'Das Standard-Banner wurde gespeichert.'),
          ephemeral: true
        });
      }

      const embed = createGuildEmbed(interaction.guildId, {
        title: 'Design-Vorschau',
        description: 'So sehen die zentral gestalteten NAVARO-Embeds auf diesem Server aus.',
        fields: [
          { name: 'Farbe', value: settings.design.colorEnabled === false ? 'Deaktiviert' : (settings.design.color || process.env.DEFAULT_EMBED_COLOR || '#005aff'), inline: true },
          { name: 'Zeitstempel', value: settings.design.timestamp === false ? 'Deaktiviert' : 'Aktiviert', inline: true },
          { name: 'Thumbnail', value: settings.design.thumbnail ? 'Konfiguriert' : 'Nicht gesetzt', inline: true },
          { name: 'Banner', value: settings.design.image ? 'Konfiguriert' : 'Nicht gesetzt', inline: true }
        ]
      });
      return interaction.reply({ embeds: [embed], ephemeral: true });
    }

    if (interaction.commandName === 'setup') {
      if (!interaction.inGuild()) {
        return interaction.reply({ content: 'Nur auf einem Server nutzbar.', ephemeral: true });
      }
      if (!interaction.memberPermissions?.has(PermissionFlagsBits.Administrator)) {
        return interaction.reply({ content: 'Du benötigst Administratorrechte.', ephemeral: true });
      }
      if (getGuild(interaction.guildId)?.locked) {
        return interaction.reply({ content: 'Dieser Server ist für NAVARO gesperrt. Wende dich an den Bot-Support.', ephemeral: true });
      }

      upsertGuild(interaction.guildId, interaction.guild.name);
      const modules = getModules();
      if (!modules.length) {
        return interaction.reply({ content: 'Aktuell sind keine Module verfügbar.', ephemeral: true });
      }

      const page = interaction.options.getInteger('seite') || 1;
      const totalPages = Math.max(1, Math.ceil(modules.length / 25));
      if (page > totalPages) {
        return interaction.reply({ content: `Diese Seite gibt es nicht. Verfügbar: 1 bis ${totalPages}.`, ephemeral: true });
      }

      const enabled = enabledModules(interaction.guildId);
      return interaction.reply({
        content: `Wähle die Module für diesen Server. Eine erneute Auswahl ersetzt nur die Auswahl der angezeigten Seite. Seite ${page}/${totalPages}.`,
        components: [setupRow(page, modules, enabled)].filter(Boolean),
        ephemeral: true
      });
    }

    if (interaction.commandName === 'owner') {
      if (interaction.user.id !== process.env.BOT_OWNER_ID) {
        return interaction.reply({ content: 'Nur der Bot-Owner darf diesen Command verwenden.', ephemeral: true });
      }

      const id = interaction.options.getString('server_id', true);
      const subcommand = interaction.options.getSubcommand();
      const target = client.guilds.cache.get(id);
      if (!target) {
        return interaction.reply({ content: 'Der Bot ist nicht in diesem Server.', ephemeral: true });
      }

      upsertGuild(id, target.name);
      if (subcommand === 'lock') db.prepare('UPDATE guilds SET locked = 1 WHERE guild_id = ?').run(id);
      else if (subcommand === 'unlock') db.prepare('UPDATE guilds SET locked = 0 WHERE guild_id = ?').run(id);
      else if (subcommand === 'disablemodules') db.prepare("UPDATE guilds SET modules = '[]' WHERE guild_id = ?").run(id);
      else if (subcommand === 'leave') {
        await target.leave();
        return interaction.reply({ content: 'Bot hat den Server verlassen.', ephemeral: true });
      }

      return interaction.reply({ content: 'Owner-Aktion ausgeführt.', ephemeral: true });
    }
  } catch (error) {
    console.error('[NAVARO] Command error:', error);
    if (interaction.isRepliable() && !interaction.replied && !interaction.deferred) {
      await interaction.reply({
        content: 'Ein Fehler ist aufgetreten. Das Ereignis wurde protokolliert.',
        ephemeral: true
      }).catch(() => {});
    }
  }
}
