import {
  SlashCommandBuilder, PermissionFlagsBits, EmbedBuilder, ActionRowBuilder,
  StringSelectMenuBuilder, ChannelSelectMenuBuilder, RoleSelectMenuBuilder,
  ButtonBuilder, ButtonStyle, ModalBuilder, TextInputBuilder, TextInputStyle, ChannelType
} from 'discord.js';
import { getModules } from './ModuleManager.js';
import { db, getGuild, upsertGuild } from './Database.js';

export const setupCommand = new SlashCommandBuilder()
  .setName('setup')
  .setDescription('Öffnet die zentrale NAVARO-Serververwaltung')
  .setDefaultMemberPermissions(PermissionFlagsBits.Administrator);

const pages = [
  ['ticket', 'Tickets', 'Ticket-Kategorie, Teamrolle und Transkriptkanal'],
  ['welcome', 'Willkommen', 'Begrüßungskanal und Nachricht für neue Mitglieder'],
  ['leave', 'Verlassen', 'Kanal und Nachricht beim Verlassen'],
  ['logs', 'Server-Logs', 'Ereigniskanal und optionale Nachrichteninhalte'],
  ['moderation', 'Moderation', 'Kanal für Moderationsprotokolle'],
  ['verification', 'Verifizierung', 'Zielrolle, Vorrolle und Protokollkanal'],
  ['selfroles', 'Selfroles', 'Rollen für das öffentliche Selfrole-Menü freigeben'],
  ['suggestions', 'Vorschläge', 'Vorschlagskanal und optionale Teamrolle'],
  ['reports', 'Meldungen', 'Meldekanal und optionale Teamrolle'],
  ['automod', 'AutoMod', 'Nachrichtenfilter und Spam-Schutz'],
  ['autoroles', 'Auto-Rolle', 'Rolle für neue Mitglieder'],
  ['tempvoice', 'TempVoice', 'Sprachkanal zum Erstellen temporärer Räume'],
  ['statistics', 'Statistik', 'Voice-Kanal und Namensvorlage für Mitgliederzahlen'],
  ['leveling', 'Levelsystem', 'Kanal für Levelaufstiegsnachrichten'],
  ['birthdays', 'Geburtstage', 'Geburtstagskanal und Zeitzone']
].map(([id, name, description]) => ({ id, name, description }));

const channelTypes = {
  ticketCategoryId: [ChannelType.GuildCategory],
  ticketLogChannelId: [ChannelType.GuildText],
  welcomeChannelId: [ChannelType.GuildText],
  leaveChannelId: [ChannelType.GuildText],
  auditLogChannelId: [ChannelType.GuildText],
  modLogChannelId: [ChannelType.GuildText],
  verifyLogChannelId: [ChannelType.GuildText],
  suggestionChannelId: [ChannelType.GuildText],
  reportChannelId: [ChannelType.GuildText],
  tempVoiceTriggerId: [ChannelType.GuildVoice],
  statsChannelId: [ChannelType.GuildVoice],
  levelChannelId: [ChannelType.GuildText],
  birthdayChannelId: [ChannelType.GuildText]
};

const channelLabels = {
  ticketCategoryId: 'Ticket-Kategorie auswählen',
  ticketLogChannelId: 'Ticket-Transkriptkanal auswählen',
  welcomeChannelId: 'Willkommenskanal auswählen',
  leaveChannelId: 'Verlassen-Kanal auswählen',
  auditLogChannelId: 'Server-Logkanal auswählen',
  modLogChannelId: 'Moderations-Logkanal auswählen',
  verifyLogChannelId: 'Verifizierungs-Logkanal auswählen',
  suggestionChannelId: 'Vorschlagskanal auswählen',
  reportChannelId: 'Meldekanal auswählen',
  tempVoiceTriggerId: 'TempVoice-Startkanal auswählen',
  statsChannelId: 'Statistik-Voice-Kanal auswählen',
  levelChannelId: 'Levelaufstiegs-Kanal auswählen',
  birthdayChannelId: 'Geburtstags-Kanal auswählen'
};

const roleLabels = {
  ticketStaffRoleId: 'Ticket-Teamrolle auswählen',
  verifyRoleId: 'Verifizierungsrolle auswählen',
  verifyPreRoleId: 'Optionale Vorrolle auswählen',
  suggestionTeamRoleId: 'Optionale Vorschlags-Teamrolle auswählen',
  reportTeamRoleId: 'Optionale Melde-Teamrolle auswählen',
  autoRoleId: 'Auto-Rolle auswählen'
};

const clearLabels = {
  ticketCategoryId: 'Ticket-Kategorie entfernen',
  welcomeChannelId: 'Willkommenskanal entfernen',
  leaveChannelId: 'Verlassen-Kanal entfernen',
  auditLogChannelId: 'Server-Logkanal entfernen',
  modLogChannelId: 'Moderations-Logkanal entfernen',
  suggestionChannelId: 'Vorschlagskanal entfernen',
  reportChannelId: 'Meldekanal entfernen',
  verifyPreRoleId: 'Vorrolle entfernen',
  verifyLogChannelId: 'Verifizierungs-Logkanal entfernen',
  suggestionTeamRoleId: 'Vorschlags-Teamrolle entfernen',
  reportTeamRoleId: 'Melde-Teamrolle entfernen',
  autoRoleId: 'Auto-Rolle entfernen',
  tempVoiceTriggerId: 'TempVoice deaktivieren',
  statsChannelId: 'Statistik-Kanal entfernen',
  levelChannelId: 'Level-Kanal entfernen',
  birthdayChannelId: 'Geburtstags-Kanal entfernen',
  selfRoles: 'Alle Selfroles entfernen'
};

function readSettings(guildId) {
  try { return JSON.parse(getGuild(guildId)?.settings || '{}'); }
  catch { return {}; }
}

function saveSettings(guildId, guildName, settings) {
  upsertGuild(guildId, guildName);
  db.prepare('UPDATE guilds SET settings=? WHERE guild_id=?').run(JSON.stringify(settings), guildId);
}

function selectedModules(guildId) {
  try {
    const value = JSON.parse(getGuild(guildId)?.modules || '[]');
    return Array.isArray(value) ? value : [];
  } catch { return []; }
}

function dashboardEmbed(guild) {
  const active = selectedModules(guild.id);
  const moduleList = getModules()
    .map(module => (active.includes(module.id) ? '🟢 ' : '⚪ ') + '**' + module.name + '**')
    .join('\n') || 'Keine Module gefunden.';
  const guideId = readSettings(guild.id).setupGuideChannelId;
  return new EmbedBuilder()
    .setTitle('NAVARO Studios · Serververwaltung')
    .setDescription(
      'Hier verwaltest du die Einrichtung dieses Servers zentral. Aktiviere zuerst die gewünschten Module und öffne danach den passenden Einstellungsbereich.\n\n' +
      '**Module**\n' + moduleList +
      '\n\n**Anleitung**\n' + (guideId ? 'Die README liegt in <#' + guideId + '>.' : 'Der README-Kanal wird automatisch erstellt, sobald der Bot die nötigen Kanalrechte hat.') +
      '\n\nÄnderungen werden direkt für diesen Server gespeichert.'
    )
    .setFooter({ text: 'Nur Administratoren können dieses Dashboard verwenden.' });
}

function dashboardComponents(guildId, moduleList = getModules()) {
  const active = new Set(selectedModules(guildId));
  const modules = moduleList.slice(0, 25);
  const moduleMenu = new StringSelectMenuBuilder()
    .setCustomId('navaro:setup:modules')
    .setPlaceholder('Module aktivieren oder deaktivieren')
    .setMinValues(0)
    .setMaxValues(Math.max(1, modules.length))
    .addOptions(modules.map(module => ({
      label: module.name.slice(0, 100),
      value: module.id,
      description: (module.description || module.name).slice(0, 100),
      default: active.has(module.id)
    })));
  const settingsMenu = new StringSelectMenuBuilder()
    .setCustomId('navaro:setup:page')
    .setPlaceholder('Einstellungsbereich öffnen')
    .setMinValues(1)
    .setMaxValues(1)
    .addOptions(pages.map(page => ({
      label: page.name,
      value: page.id,
      description: page.description.slice(0, 100)
    })));
  return [
    new ActionRowBuilder().addComponents(moduleMenu),
    new ActionRowBuilder().addComponents(settingsMenu)
  ];
}

function channelRow(key) {
  return new ActionRowBuilder().addComponents(
    new ChannelSelectMenuBuilder()
      .setCustomId('navaro:setup:channel:' + key)
      .setPlaceholder(channelLabels[key])
      .setChannelTypes(...channelTypes[key])
      .setMinValues(1)
      .setMaxValues(1)
  );
}

function roleRow(key) {
  return new ActionRowBuilder().addComponents(
    new RoleSelectMenuBuilder()
      .setCustomId('navaro:setup:role:' + key)
      .setPlaceholder(roleLabels[key])
      .setMinValues(1)
      .setMaxValues(1)
  );
}

function buttons(...items) {
  return new ActionRowBuilder().addComponents(...items);
}

function button(customId, label, style = ButtonStyle.Secondary) {
  return new ButtonBuilder().setCustomId(customId).setLabel(label).setStyle(style);
}

function backButton() {
  return buttons(button('navaro:setup:back', 'Zurück zur Übersicht', ButtonStyle.Primary));
}

function clearButton(key) {
  return button('navaro:setup:clear:' + key, clearLabels[key], ButtonStyle.Danger);
}

function settingMention(guild, id, type = 'channel') {
  if (!id) return 'Nicht festgelegt';
  const object = type === 'role' ? guild.roles.cache.get(id) : guild.channels.cache.get(id);
  if (!object) return 'Gespeichert, aber nicht mehr vorhanden';
  return type === 'role' ? '<@&' + id + '>' : '<#' + id + '>';
}

function pageEmbed(guild, pageId) {
  const page = pages.find(item => item.id === pageId);
  const settings = readSettings(guild.id);
  const autoMod = settings.autoMod || {};
  const embed = new EmbedBuilder()
    .setTitle('NAVARO Setup · ' + (page?.name || 'Einstellungen'))
    .setDescription((page?.description || 'Servereinstellungen') + '\n\nÄnderungen werden sofort gespeichert. Mit der Schaltfläche unten kommst du zurück zur Übersicht.');
  const add = (name, value) => embed.addFields({ name, value: String(value).slice(0, 1024), inline: false });

  if (pageId === 'ticket') {
    add('Ticket-Kategorie', settingMention(guild, settings.ticketCategoryId));
    add('Ticket-Teamrolle', settingMention(guild, settings.ticketStaffRoleId, 'role'));
    add('Transkriptkanal', settingMention(guild, settings.ticketLogChannelId));
  } else if (pageId === 'welcome') {
    add('Kanal', settingMention(guild, settings.welcomeChannelId));
    add('Nachricht', settings.welcomeMessage || 'Nicht festgelegt. Platzhalter: {user}, {server}.');
  } else if (pageId === 'leave') {
    add('Kanal', settingMention(guild, settings.leaveChannelId));
    add('Nachricht', settings.leaveMessage || 'Nicht festgelegt. Platzhalter: {user}, {server}.');
  } else if (pageId === 'logs') {
    add('Logkanal', settingMention(guild, settings.auditLogChannelId));
    add('Nachrichteninhalte speichern', settings.auditLogMessageContent ? 'Aktiviert' : 'Deaktiviert');
  } else if (pageId === 'moderation') {
    add('Moderations-Logkanal', settingMention(guild, settings.modLogChannelId));
  } else if (pageId === 'verification') {
    add('Verifizierungsrolle', settingMention(guild, settings.verifyRoleId, 'role'));
    add('Vorrolle', settingMention(guild, settings.verifyPreRoleId, 'role'));
    add('Logkanal', settingMention(guild, settings.verifyLogChannelId));
  } else if (pageId === 'selfroles') {
    const roles = Array.isArray(settings.selfRoles) ? settings.selfRoles : [];
    add('Freigegebene Rollen', roles.length ? roles.map(id => settingMention(guild, id, 'role')).join('\n') : 'Noch keine Rollen freigegeben.');
  } else if (pageId === 'suggestions') {
    add('Vorschlagskanal', settingMention(guild, settings.suggestionChannelId));
    add('Teamrolle', settingMention(guild, settings.suggestionTeamRoleId, 'role'));
  } else if (pageId === 'reports') {
    add('Meldekanal', settingMention(guild, settings.reportChannelId));
    add('Teamrolle', settingMention(guild, settings.reportTeamRoleId, 'role'));
  } else if (pageId === 'automod') {
    add('Externe Links blockieren', autoMod.blockLinks ? 'Aktiviert' : 'Deaktiviert');
    add('Discord-Einladungen blockieren', autoMod.blockInvites ? 'Aktiviert' : 'Deaktiviert');
    add('Maximale Erwähnungen', autoMod.maxMentions ?? 'Nicht festgelegt');
    add('Spam-Grenze (Nachrichten in 5 Sekunden)', autoMod.spamLimit ?? 6);
    add('Blockierte Wörter', Array.isArray(autoMod.blockedWords) && autoMod.blockedWords.length ? autoMod.blockedWords.join(', ') : 'Keine');
    add('Timeout bei Spam (Minuten)', autoMod.spamTimeoutMinutes ?? 0);
  } else if (pageId === 'autoroles') {
    add('Rolle für neue Mitglieder', settingMention(guild, settings.autoRoleId, 'role'));
  } else if (pageId === 'tempvoice') {
    add('Startkanal', settingMention(guild, settings.tempVoiceTriggerId));
  } else if (pageId === 'statistics') {
    add('Voice-Kanal', settingMention(guild, settings.statsChannelId));
    add('Namensvorlage', settings.statsTemplate || 'Nicht festgelegt. Platzhalter: {members}, {bots}, {humans}, {boosts}.');
  } else if (pageId === 'leveling') {
    add('Levelaufstiegs-Kanal', settingMention(guild, settings.levelChannelId));
  } else if (pageId === 'birthdays') {
    add('Geburtstagskanal', settingMention(guild, settings.birthdayChannelId));
    add('Zeitzone', settings.birthdayTimezone || 'Europe/Berlin');
  }
  return embed;
}

function pageComponents(pageId, settings) {
  const rows = [];
  if (pageId === 'ticket') {
    rows.push(channelRow('ticketCategoryId'), roleRow('ticketStaffRoleId'), channelRow('ticketLogChannelId'));
    rows.push(buttons(clearButton('ticketCategoryId')));
  } else if (pageId === 'welcome') {
    rows.push(channelRow('welcomeChannelId'));
    rows.push(buttons(button('navaro:setup:modal:welcome', 'Begrüßungstext bearbeiten', ButtonStyle.Primary), clearButton('welcomeChannelId')));
  } else if (pageId === 'leave') {
    rows.push(channelRow('leaveChannelId'));
    rows.push(buttons(button('navaro:setup:modal:leave', 'Verlassen-Text bearbeiten', ButtonStyle.Primary), clearButton('leaveChannelId')));
  } else if (pageId === 'logs') {
    rows.push(channelRow('auditLogChannelId'));
    rows.push(buttons(button('navaro:setup:toggle:auditLogMessageContent', settings.auditLogMessageContent ? 'Nachrichteninhalte: EIN' : 'Nachrichteninhalte: AUS')));
  } else if (pageId === 'moderation') {
    rows.push(channelRow('modLogChannelId'));
  } else if (pageId === 'verification') {
    rows.push(roleRow('verifyRoleId'), roleRow('verifyPreRoleId'), channelRow('verifyLogChannelId'));
    rows.push(buttons(clearButton('verifyPreRoleId'), clearButton('verifyLogChannelId')));
  } else if (pageId === 'selfroles') {
    rows.push(new ActionRowBuilder().addComponents(
      new RoleSelectMenuBuilder()
        .setCustomId('navaro:setup:selfroles')
        .setPlaceholder('Selfrole-Auswahl festlegen (ersetzt die bisherige Liste)')
        .setMinValues(1)
        .setMaxValues(25)
    ));
    rows.push(buttons(clearButton('selfRoles')));
  } else if (pageId === 'suggestions') {
    rows.push(channelRow('suggestionChannelId'), roleRow('suggestionTeamRoleId'));
    rows.push(buttons(clearButton('suggestionTeamRoleId')));
  } else if (pageId === 'reports') {
    rows.push(channelRow('reportChannelId'), roleRow('reportTeamRoleId'));
    rows.push(buttons(clearButton('reportTeamRoleId')));
  } else if (pageId === 'automod') {
    const autoMod = settings.autoMod || {};
    rows.push(buttons(
      button('navaro:setup:toggle:autoMod.blockLinks', autoMod.blockLinks ? 'Links blockieren: EIN' : 'Links blockieren: AUS', autoMod.blockLinks ? ButtonStyle.Success : ButtonStyle.Secondary),
      button('navaro:setup:toggle:autoMod.blockInvites', autoMod.blockInvites ? 'Einladungen blockieren: EIN' : 'Einladungen blockieren: AUS', autoMod.blockInvites ? ButtonStyle.Success : ButtonStyle.Secondary),
      button('navaro:setup:modal:automod', 'Weitere Filter bearbeiten', ButtonStyle.Primary)
    ));
  } else if (pageId === 'autoroles') {
    rows.push(roleRow('autoRoleId'));
    rows.push(buttons(clearButton('autoRoleId')));
  } else if (pageId === 'tempvoice') {
    rows.push(channelRow('tempVoiceTriggerId'));
    rows.push(buttons(clearButton('tempVoiceTriggerId')));
  } else if (pageId === 'statistics') {
    rows.push(channelRow('statsChannelId'));
    rows.push(buttons(button('navaro:setup:modal:statistics', 'Namensvorlage bearbeiten', ButtonStyle.Primary), clearButton('statsChannelId')));
  } else if (pageId === 'leveling') {
    rows.push(channelRow('levelChannelId'));
    rows.push(buttons(clearButton('levelChannelId')));
  } else if (pageId === 'birthdays') {
    rows.push(channelRow('birthdayChannelId'));
    rows.push(buttons(button('navaro:setup:modal:birthdays', 'Zeitzone bearbeiten', ButtonStyle.Primary), clearButton('birthdayChannelId')));
  }
  rows.push(backButton());
  return rows;
}

function safeAssignableRole(role, botMember) {
  return Boolean(role && role.id !== role.guild.id && !role.managed
    && !role.permissions.has(PermissionFlagsBits.Administrator)
    && role.position < botMember.roles.highest.position);
}

function openModal(interaction, kind, settings) {
  const titles = {
    welcome: 'Willkommensnachricht',
    leave: 'Verlassen-Nachricht',
    statistics: 'Statistik-Vorlage',
    birthdays: 'Geburtstags-Zeitzone',
    automod: 'AutoMod-Einstellungen'
  };
  const modal = new ModalBuilder()
    .setCustomId('navaro:setup:submit:' + kind)
    .setTitle(titles[kind]);

  const input = (id, label, value, style = TextInputStyle.Short, required = false, max = 500) => {
    const field = new TextInputBuilder().setCustomId(id).setLabel(label).setStyle(style)
      .setRequired(required).setMaxLength(max);
    const text = String(value ?? '').slice(0, max);
    if (text) field.setValue(text);
    return new ActionRowBuilder().addComponents(field);
  };

  if (kind === 'welcome') {
    modal.addComponents(input('value', 'Nachricht · {user} und {server} möglich', settings.welcomeMessage, TextInputStyle.Paragraph, true, 1800));
  } else if (kind === 'leave') {
    modal.addComponents(input('value', 'Nachricht · {user} und {server} möglich', settings.leaveMessage, TextInputStyle.Paragraph, true, 1800));
  } else if (kind === 'statistics') {
    modal.addComponents(input('value', 'Statistik-Namensvorlage', settings.statsTemplate || 'Mitglieder: {members}', TextInputStyle.Short, true, 90));
  } else if (kind === 'birthdays') {
    modal.addComponents(input('value', 'IANA-Zeitzone', settings.birthdayTimezone || 'Europe/Berlin', TextInputStyle.Short, true, 80));
  } else if (kind === 'automod') {
    const config = settings.autoMod || {};
    modal.addComponents(
      input('maxMentions', 'Max. Erwähnungen (1–20, leer = aus)', config.maxMentions ?? '', TextInputStyle.Short, false, 2),
      input('spamLimit', 'Spam-Grenze in 5 Sekunden (3–10)', config.spamLimit ?? 6, TextInputStyle.Short, true, 2),
      input('blockedWords', 'Blockwörter, kommasepariert', Array.isArray(config.blockedWords) ? config.blockedWords.join(', ') : '', TextInputStyle.Paragraph, false, 500),
      input('spamTimeoutMinutes', 'Spam-Timeout in Minuten (0–1440)', config.spamTimeoutMinutes ?? 0, TextInputStyle.Short, true, 4)
    );
  }
  return interaction.showModal(modal);
}

async function replyError(interaction, content) {
  if (interaction.isRepliable() && !interaction.replied && !interaction.deferred) {
    await interaction.reply({ content, ephemeral: true }).catch(() => {});
  }
}


export function validateSetupUiBuilders(moduleList = getModules()) {
  const testSettings = {
    autoMod: { blockLinks: true, blockInvites: false, maxMentions: 5, spamLimit: 6, blockedWords: ['test'], spamTimeoutMinutes: 0 },
    selfRoles: []
  };
  const rows = [
    ...dashboardComponents('navaro-setup-builder-check', moduleList),
    ...pages.flatMap(page => pageComponents(page.id, testSettings))
  ];
  for (const row of rows) {
    const data = row.toJSON();
    if (!Array.isArray(data.components) || data.components.length < 1 || data.components.length > 5) {
      throw new Error('Invalid Discord action row in unified setup dashboard.');
    }
  }

  const modalInteraction = {
    showModal(modal) {
      const data = modal.toJSON();
      if (!data.components?.length || data.components.length > 5) {
        throw new Error('Invalid modal layout in unified setup dashboard.');
      }
      return data;
    }
  };
  for (const kind of ['welcome', 'leave', 'statistics', 'birthdays', 'automod']) {
    openModal(modalInteraction, kind, {
      welcomeMessage: 'Willkommen {user}',
      leaveMessage: '{user} hat den Server verlassen',
      statsTemplate: 'Mitglieder: {members}',
      birthdayTimezone: 'Europe/Berlin',
      autoMod: testSettings.autoMod
    });
  }
  return { pages: pages.length, rows: rows.length, modals: 5 };
}

export async function handleSetupInteraction(interaction) {
  const isSetupCommand = interaction.isChatInputCommand() && interaction.commandName === 'setup';
  const customId = interaction.customId || '';
  const isSetupComponent = customId.startsWith('navaro:setup:');
  if (!isSetupCommand && !isSetupComponent) return false;

  if (!interaction.inGuild()) {
    await replyError(interaction, 'Das Setup kann nur auf einem Discord-Server verwendet werden.');
    return true;
  }
  if (!interaction.memberPermissions?.has(PermissionFlagsBits.Administrator)) {
    await replyError(interaction, 'Du benötigst Administratorrechte, um NAVARO einzurichten.');
    return true;
  }
  if (getGuild(interaction.guildId)?.locked) {
    await replyError(interaction, 'Dieser Server ist für NAVARO gesperrt.');
    return true;
  }
  upsertGuild(interaction.guildId, interaction.guild.name);

  if (isSetupCommand) {
    await interaction.reply({
      embeds: [dashboardEmbed(interaction.guild)],
      components: dashboardComponents(interaction.guildId),
      ephemeral: true
    });
    return true;
  }

  if (interaction.isStringSelectMenu() && customId === 'navaro:setup:modules') {
    const valid = new Set(getModules().map(module => module.id));
    const selected = [...new Set(interaction.values.filter(id => valid.has(id)))];
    db.prepare('UPDATE guilds SET modules=? WHERE guild_id=?').run(JSON.stringify(selected), interaction.guildId);
    await interaction.update({
      embeds: [dashboardEmbed(interaction.guild)],
      components: dashboardComponents(interaction.guildId)
    });
    return true;
  }

  if (interaction.isStringSelectMenu() && customId === 'navaro:setup:page') {
    const pageId = interaction.values[0];
    if (!pages.some(page => page.id === pageId)) {
      await replyError(interaction, 'Dieser Einstellungsbereich ist nicht verfügbar.');
      return true;
    }
    const settings = readSettings(interaction.guildId);
    await interaction.update({
      embeds: [pageEmbed(interaction.guild, pageId)],
      components: pageComponents(pageId, settings)
    });
    return true;
  }

  if (interaction.isRoleSelectMenu() && customId === 'navaro:setup:selfroles') {
    const botMember = await interaction.guild.members.fetchMe();
    const accepted = [];
    for (const id of interaction.values) {
      const role = await interaction.guild.roles.fetch(id).catch(() => null);
      if (safeAssignableRole(role, botMember)) accepted.push(id);
    }
    if (accepted.length !== interaction.values.length) {
      await replyError(interaction, 'Mindestens eine Rolle ist zu hoch, verwaltet oder hat Administratorrechte. Es wurde nichts gespeichert.');
      return true;
    }
    const settings = readSettings(interaction.guildId);
    settings.selfRoles = accepted;
    saveSettings(interaction.guildId, interaction.guild.name, settings);
    await interaction.update({
      embeds: [pageEmbed(interaction.guild, 'selfroles')],
      components: pageComponents('selfroles', settings)
    });
    return true;
  }

  if (interaction.isChannelSelectMenu() && customId.startsWith('navaro:setup:channel:')) {
    const key = customId.split(':').at(-1);
    const allowed = channelTypes[key];
    const channel = await interaction.guild.channels.fetch(interaction.values[0]).catch(() => null);
    if (!allowed || !channel || !allowed.includes(channel.type)) {
      await replyError(interaction, 'Dieser Kanaltyp ist für diese Einstellung nicht zulässig.');
      return true;
    }
    const settings = readSettings(interaction.guildId);
    settings[key] = channel.id;
    saveSettings(interaction.guildId, interaction.guild.name, settings);
    const pageByKey = {
      ticketCategoryId: 'ticket', ticketLogChannelId: 'ticket', welcomeChannelId: 'welcome',
      leaveChannelId: 'leave', auditLogChannelId: 'logs', modLogChannelId: 'moderation',
      verifyLogChannelId: 'verification', suggestionChannelId: 'suggestions',
      reportChannelId: 'reports', tempVoiceTriggerId: 'tempvoice', statsChannelId: 'statistics',
      levelChannelId: 'leveling', birthdayChannelId: 'birthdays'
    };
    const pageId = pageByKey[key];
    await interaction.update({
      embeds: [pageEmbed(interaction.guild, pageId)],
      components: pageComponents(pageId, settings)
    });
    return true;
  }

  if (interaction.isRoleSelectMenu() && customId.startsWith('navaro:setup:role:')) {
    const key = customId.split(':').at(-1);
    if (!roleLabels[key]) {
      await replyError(interaction, 'Diese Rollen-Einstellung ist nicht verfügbar.');
      return true;
    }
    const role = await interaction.guild.roles.fetch(interaction.values[0]).catch(() => null);
    if (!role || role.id === interaction.guild.id || role.managed) {
      await replyError(interaction, 'Diese Rolle kann nicht verwendet werden.');
      return true;
    }
    if (['ticketStaffRoleId', 'verifyRoleId', 'verifyPreRoleId', 'autoRoleId'].includes(key)) {
      const botMember = await interaction.guild.members.fetchMe();
      if (!safeAssignableRole(role, botMember)) {
        await replyError(interaction, 'Diese Rolle liegt über der Bot-Rolle oder besitzt Administratorrechte. Sie kann nicht verwendet werden.');
        return true;
      }
    }
    const settings = readSettings(interaction.guildId);
    settings[key] = role.id;
    saveSettings(interaction.guildId, interaction.guild.name, settings);
    const pageByKey = {
      ticketStaffRoleId: 'ticket', verifyRoleId: 'verification', verifyPreRoleId: 'verification',
      suggestionTeamRoleId: 'suggestions', reportTeamRoleId: 'reports', autoRoleId: 'autoroles'
    };
    const pageId = pageByKey[key];
    await interaction.update({
      embeds: [pageEmbed(interaction.guild, pageId)],
      components: pageComponents(pageId, settings)
    });
    return true;
  }

  if (interaction.isButton() && customId === 'navaro:setup:back') {
    await interaction.update({
      embeds: [dashboardEmbed(interaction.guild)],
      components: dashboardComponents(interaction.guildId)
    });
    return true;
  }

  if (interaction.isButton() && customId.startsWith('navaro:setup:clear:')) {
    const key = customId.split(':').at(-1);
    const settings = readSettings(interaction.guildId);
    if (key === 'selfRoles') settings.selfRoles = [];
    else if (Object.hasOwn(clearLabels, key)) delete settings[key];
    else {
      await replyError(interaction, 'Diese Einstellung kann nicht entfernt werden.');
      return true;
    }
    saveSettings(interaction.guildId, interaction.guild.name, settings);
    const pageByKey = {
      ticketCategoryId: 'ticket', welcomeChannelId: 'welcome', leaveChannelId: 'leave',
      auditLogChannelId: 'logs', modLogChannelId: 'moderation', verifyPreRoleId: 'verification',
      verifyLogChannelId: 'verification', suggestionTeamRoleId: 'suggestions',
      suggestionChannelId: 'suggestions', reportTeamRoleId: 'reports', reportChannelId: 'reports', selfRoles: 'selfroles',
      autoRoleId: 'autoroles', tempVoiceTriggerId: 'tempvoice', statsChannelId: 'statistics',
      levelChannelId: 'leveling', birthdayChannelId: 'birthdays'
    };
    const pageId = pageByKey[key];
    await interaction.update({
      embeds: [pageEmbed(interaction.guild, pageId)],
      components: pageComponents(pageId, settings)
    });
    return true;
  }

  if (interaction.isButton() && customId.startsWith('navaro:setup:toggle:')) {
    const key = customId.slice('navaro:setup:toggle:'.length);
    const settings = readSettings(interaction.guildId);
    if (key === 'auditLogMessageContent') {
      settings.auditLogMessageContent = !settings.auditLogMessageContent;
    } else if (key === 'autoMod.blockLinks' || key === 'autoMod.blockInvites') {
      settings.autoMod ||= {};
      const nestedKey = key.split('.')[1];
      settings.autoMod[nestedKey] = !settings.autoMod[nestedKey];
    } else {
      await replyError(interaction, 'Diese Option kann nicht umgeschaltet werden.');
      return true;
    }
    saveSettings(interaction.guildId, interaction.guild.name, settings);
    const pageId = key === 'auditLogMessageContent' ? 'logs' : 'automod';
    await interaction.update({
      embeds: [pageEmbed(interaction.guild, pageId)],
      components: pageComponents(pageId, settings)
    });
    return true;
  }

  if (interaction.isButton() && customId.startsWith('navaro:setup:modal:')) {
    const kind = customId.split(':').at(-1);
    if (!['welcome', 'leave', 'statistics', 'birthdays', 'automod'].includes(kind)) {
      await replyError(interaction, 'Dieses Einstellungsformular ist nicht verfügbar.');
      return true;
    }
    await openModal(interaction, kind, readSettings(interaction.guildId));
    return true;
  }

  if (interaction.isModalSubmit() && customId.startsWith('navaro:setup:submit:')) {
    const kind = customId.split(':').at(-1);
    const settings = readSettings(interaction.guildId);
    if (kind === 'welcome' || kind === 'leave') {
      const value = interaction.fields.getTextInputValue('value').trim();
      if (!value) {
        await replyError(interaction, 'Die Nachricht darf nicht leer sein.');
        return true;
      }
      settings[kind === 'welcome' ? 'welcomeMessage' : 'leaveMessage'] = value;
    } else if (kind === 'statistics') {
      const value = interaction.fields.getTextInputValue('value').trim();
      if (!value) {
        await replyError(interaction, 'Die Statistik-Vorlage darf nicht leer sein.');
        return true;
      }
      settings.statsTemplate = value;
    } else if (kind === 'birthdays') {
      const timezone = interaction.fields.getTextInputValue('value').trim();
      try {
        new Intl.DateTimeFormat('de-DE', { timeZone: timezone }).format(new Date());
      } catch {
        await replyError(interaction, 'Diese Zeitzone ist ungültig. Beispiel: Europe/Berlin.');
        return true;
      }
      settings.birthdayTimezone = timezone;
    } else if (kind === 'automod') {
      const readNumber = (field, label, min, max, optional = false) => {
        const raw = interaction.fields.getTextInputValue(field).trim();
        if (optional && !raw) return null;
        const value = Number(raw);
        if (!Number.isInteger(value) || value < min || value > max) {
          throw new Error(label + ': Wert muss zwischen ' + min + ' und ' + max + ' liegen.');
        }
        return value;
      };
      try {
        settings.autoMod ||= {};
        const maxMentions = readNumber('maxMentions', 'Erwähnungsgrenze', 1, 20, true);
        if (maxMentions === null) delete settings.autoMod.maxMentions;
        else settings.autoMod.maxMentions = maxMentions;
        settings.autoMod.spamLimit = readNumber('spamLimit', 'Spam-Grenze', 3, 10);
        const words = interaction.fields.getTextInputValue('blockedWords')
          .split(',').map(word => word.trim().toLocaleLowerCase('de-DE')).filter(Boolean).slice(0, 50);
        settings.autoMod.blockedWords = [...new Set(words)];
        settings.autoMod.spamTimeoutMinutes = readNumber('spamTimeoutMinutes', 'Spam-Timeout', 0, 1440);
      } catch (error) {
        await replyError(interaction, error.message);
        return true;
      }
    } else {
      await replyError(interaction, 'Dieses Formular ist nicht verfügbar.');
      return true;
    }
    saveSettings(interaction.guildId, interaction.guild.name, settings);
    await interaction.reply({ content: 'Einstellung erfolgreich gespeichert. Das Setup-Dashboard bleibt geöffnet.', ephemeral: true });
    return true;
  }

  return true;
}
