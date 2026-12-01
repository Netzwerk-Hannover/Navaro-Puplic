import {
  Events,
  SlashCommandBuilder,
  ActionRowBuilder,
  StringSelectMenuBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelType,
  PermissionFlagsBits,
  EmbedBuilder,
  AttachmentBuilder
} from 'discord.js';
import { isModuleEnabled } from '../core/ModuleManager.js';
import { db, upsertGuild, getGuild } from '../core/Database.js';

const configCommand = new SlashCommandBuilder()
  .setName('ticket-config')
  .setDescription('Ticket-Kategorie, Teamrolle und Protokollkanal konfigurieren')
  .setDefaultMemberPermissions(PermissionFlagsBits.ManageChannels)
  .addChannelOption(o => o.setName('kategorie').setDescription('Kategorie für neue Tickets').addChannelTypes(ChannelType.GuildCategory).setRequired(false))
  .addRoleOption(o => o.setName('teamrolle').setDescription('Rolle mit Zugriff auf Tickets').setRequired(false))
  .addChannelOption(o => o.setName('logkanal').setDescription('Kanal für Transkripte').addChannelTypes(ChannelType.GuildText).setRequired(false));

const panelCommand = new SlashCommandBuilder()
  .setName('ticket-panel')
  .setDescription('Erstellt das öffentliche Ticket-Auswahlmenü')
  .setDefaultMemberPermissions(PermissionFlagsBits.ManageChannels);

const reasons = {
  support: 'Support',
  technical: 'Technisches Problem',
  partnership: 'Partnerschaft',
  application: 'Bewerbung',
  other: 'Sonstiges'
};
const opening = new Set();

function settingsFor(guildId) {
  try { return JSON.parse(getGuild(guildId)?.settings || '{}'); } catch { return {}; }
}

function isStaff(interaction, settings) {
  if (interaction.memberPermissions?.has(PermissionFlagsBits.Administrator)) return true;
  return Boolean(settings.ticketStaffRoleId && interaction.member?.roles?.cache?.has(settings.ticketStaffRoleId));
}

function actions(closed) {
  const row = new ActionRowBuilder();
  if (closed) {
    row.addComponents(new ButtonBuilder().setCustomId('navaro:ticket:reopen').setLabel('Ticket wieder öffnen').setStyle(ButtonStyle.Success));
  } else {
    row.addComponents(
      new ButtonBuilder().setCustomId('navaro:ticket:claim').setLabel('Ticket übernehmen').setStyle(ButtonStyle.Primary),
      new ButtonBuilder().setCustomId('navaro:ticket:close').setLabel('Ticket schließen').setStyle(ButtonStyle.Danger)
    );
  }
  return row;
}

function feedbackRow() {
  const menu = new StringSelectMenuBuilder()
    .setCustomId('navaro:ticket:feedback')
    .setPlaceholder('Wie war dein Support?')
    .setMinValues(1)
    .setMaxValues(1)
    .addOptions(
      { label: '1 Stern · Unzufrieden', value: '1' },
      { label: '2 Sterne', value: '2' },
      { label: '3 Sterne · In Ordnung', value: '3' },
      { label: '4 Sterne', value: '4' },
      { label: '5 Sterne · Sehr zufrieden', value: '5' }
    );
  return new ActionRowBuilder().addComponents(menu);
}

async function createTranscript(channel) {
  const messages = [];
  let before;
  for (let page = 0; page < 10; page += 1) {
    const batch = await channel.messages.fetch({ limit: 100, ...(before ? { before } : {}) });
    if (!batch.size) break;
    messages.push(...batch.values());
    before = batch.last()?.id;
    if (batch.size < 100 || !before) break;
  }
  messages.sort((a, b) => a.createdTimestamp - b.createdTimestamp);
  const lines = messages.map(message => {
    const timestamp = new Date(message.createdTimestamp).toISOString();
    const files = [...message.attachments.values()].map(item => item.url).join(' ');
    const text = message.content || (message.embeds.length ? '[Embed]' : '');
    return '[' + timestamp + '] ' + (message.author?.tag || 'Unbekannt') + ': ' + text + (files ? ' | Dateien: ' + files : '');
  });
  const output = (lines.join('\n') || 'Keine Nachrichten vorhanden.').slice(0, 1500000);
  return new AttachmentBuilder(Buffer.from(output, 'utf8'), { name: 'ticket-' + channel.id + '-transkript.txt' });
}

async function sendTranscript(guild, settings, ticket, channel) {
  const target = await guild.channels.fetch(settings.ticketLogChannelId).catch(() => null);
  if (!target?.isTextBased() || typeof target.send !== 'function') return false;
  const file = await createTranscript(channel);
  const embed = new EmbedBuilder()
    .setTitle('Ticket geschlossen')
    .setDescription('Ticket: <#' + channel.id + '>\nErsteller: <@' + ticket.user_id + '>\nGrund: ' + (reasons[ticket.reason] || ticket.reason))
    .setTimestamp();
  await target.send({ embeds: [embed], files: [file] });
  return true;
}

export default {
  id: 'ticket',
  name: 'Tickets',
  description: 'Private Tickets mit Auswahlmenü, Teamrolle, Übernahme, Transkript und Feedback',
  commands: [panelCommand.toJSON(), configCommand.toJSON()],

  async setup(client) {
    client.on(Events.InteractionCreate, async interaction => {
      if (!interaction.inGuild()) return;
      try {
        if (interaction.isChatInputCommand() && interaction.commandName === 'ticket-config') {
          if (!isModuleEnabled(interaction.guildId, 'ticket')) return interaction.reply({ content: 'Aktiviere zuerst das Ticket-Modul über /setup.', ephemeral: true });
          if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageChannels)) return interaction.reply({ content: 'Du benötigst „Kanäle verwalten“.', ephemeral: true });

          const category = interaction.options.getChannel('kategorie');
          const role = interaction.options.getRole('teamrolle');
          const log = interaction.options.getChannel('logkanal');
          if (!category && !role && !log) return interaction.reply({ content: 'Gib mindestens eine Einstellung an.', ephemeral: true });
          if (role) {
            const bot = await interaction.guild.members.fetchMe();
            if (role.managed || role.id === interaction.guild.id || role.position >= bot.roles.highest.position) {
              return interaction.reply({ content: 'Die Ticket-Teamrolle muss unter der höchsten Bot-Rolle liegen und darf keine verwaltete Rolle sein.', ephemeral: true });
            }
          }
          upsertGuild(interaction.guildId, interaction.guild.name);
          const settings = settingsFor(interaction.guildId);
          if (category) settings.ticketCategoryId = category.id;
          if (role) settings.ticketStaffRoleId = role.id;
          if (log) settings.ticketLogChannelId = log.id;
          db.prepare('UPDATE guilds SET settings=? WHERE guild_id=?').run(JSON.stringify(settings), interaction.guildId);
          return interaction.reply({ content: 'Ticket-Einstellungen gespeichert.', ephemeral: true });
        }

        if (interaction.isChatInputCommand() && interaction.commandName === 'ticket-panel') {
          if (!isModuleEnabled(interaction.guildId, 'ticket')) return interaction.reply({ content: 'Das Ticket-Modul ist nicht aktiviert. Nutze zuerst /setup.', ephemeral: true });
          if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageChannels)) return interaction.reply({ content: 'Du benötigst „Kanäle verwalten“.', ephemeral: true });
          const settings = settingsFor(interaction.guildId);
          if (!settings.ticketStaffRoleId || !settings.ticketLogChannelId) {
            return interaction.reply({ content: 'Konfiguriere zuerst mit /setup unter Tickets eine Teamrolle und einen Transkriptkanal.', ephemeral: true });
          }
          const menu = new StringSelectMenuBuilder()
            .setCustomId('navaro:ticket:open')
            .setPlaceholder('Wähle den passenden Ticket-Grund')
            .addOptions(
              { label: 'Support', value: 'support', description: 'Allgemeine Hilfe und Fragen' },
              { label: 'Technisches Problem', value: 'technical', description: 'Fehler oder technische Schwierigkeiten' },
              { label: 'Partnerschaft', value: 'partnership', description: 'Anfragen zu Partnerschaften' },
              { label: 'Bewerbung', value: 'application', description: 'Bewerbungen und Rückfragen' },
              { label: 'Sonstiges', value: 'other', description: 'Andere Anliegen' }
            );
          const embed = new EmbedBuilder().setTitle('Support-Tickets').setDescription('Wähle im Menü den passenden Bereich aus. Anschließend wird ein privater Kanal für dein Anliegen erstellt.');
          await interaction.channel.send({ embeds: [embed], components: [new ActionRowBuilder().addComponents(menu)] });
          return interaction.reply({ content: 'Ticket-Panel wurde erstellt.', ephemeral: true });
        }

        if (interaction.isStringSelectMenu() && interaction.customId === 'navaro:ticket:open') {
          if (!isModuleEnabled(interaction.guildId, 'ticket')) return interaction.reply({ content: 'Das Ticket-Modul ist nicht aktiviert.', ephemeral: true });
          const key = interaction.guildId + ':' + interaction.user.id;
          if (opening.has(key)) return interaction.reply({ content: 'Deine Ticket-Erstellung läuft bereits.', ephemeral: true });

          const existing = db.prepare("SELECT * FROM tickets WHERE guild_id=? AND user_id=? AND status='open' ORDER BY id DESC LIMIT 1").get(interaction.guildId, interaction.user.id);
          if (existing) {
            const channel = await interaction.guild.channels.fetch(existing.channel_id).catch(() => null);
            if (channel) return interaction.reply({ content: 'Du hast bereits ein offenes Ticket: ' + channel, ephemeral: true });
            db.prepare("UPDATE tickets SET status='closed',closed_at=? WHERE channel_id=?").run(new Date().toISOString(), existing.channel_id);
          }

          const settings = settingsFor(interaction.guildId);
          if (!settings.ticketStaffRoleId || !settings.ticketLogChannelId) {
            return interaction.reply({ content: 'Das Ticket-System ist noch nicht vollständig konfiguriert. Bitte informiere das Team.', ephemeral: true });
          }
          opening.add(key);
          await interaction.deferReply({ ephemeral: true });
          let channel;
          try {
            const name = interaction.user.username.toLowerCase().replace(/[^a-z0-9-]/g, '').slice(0, 18) || 'user';
            const overwrites = [
              { id: interaction.guild.roles.everyone.id, deny: [PermissionFlagsBits.ViewChannel] },
              { id: interaction.user.id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory, PermissionFlagsBits.AttachFiles] },
              { id: client.user.id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ManageChannels, PermissionFlagsBits.ReadMessageHistory, PermissionFlagsBits.AttachFiles] },
              { id: settings.ticketStaffRoleId, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory, PermissionFlagsBits.AttachFiles] }
            ];
            channel = await interaction.guild.channels.create({
              name: 'ticket-' + name,
              type: ChannelType.GuildText,
              parent: settings.ticketCategoryId || undefined,
              topic: 'NAVARO ticket | owner=' + interaction.user.id + ' | reason=' + interaction.values[0],
              permissionOverwrites: overwrites
            });
            const inserted = db.prepare("INSERT INTO tickets(guild_id,user_id,channel_id,reason,status,created_at) VALUES(?,?,?,?, 'open', ?)").run(
              interaction.guildId, interaction.user.id, channel.id, interaction.values[0], new Date().toISOString()
            );
            const embed = new EmbedBuilder().setTitle('Ticket #' + inserted.lastInsertRowid + ' eröffnet')
              .setDescription('Hallo <@' + interaction.user.id + '>! Beschreibe dein Anliegen bitte möglichst genau.\n\nBereich: **' + (reasons[interaction.values[0]] || 'Sonstiges') + '**');
            await channel.send({
              embeds: [embed],
              components: [actions(false)],
              allowedMentions: { users: [interaction.user.id] }
            });
            return interaction.editReply({ content: 'Dein Ticket wurde erstellt: ' + channel });
          } catch (error) {
            if (channel) await channel.delete('Ticket-Erstellung fehlgeschlagen').catch(() => {});
            throw error;
          } finally {
            opening.delete(key);
          }
        }

        if (interaction.isStringSelectMenu() && interaction.customId === 'navaro:ticket:feedback') {
          if (!isModuleEnabled(interaction.guildId, 'ticket')) return interaction.reply({ content: 'Das Ticket-Modul ist nicht aktiviert.', ephemeral: true });
          const ticket = db.prepare('SELECT * FROM tickets WHERE guild_id=? AND channel_id=? ORDER BY id DESC LIMIT 1').get(interaction.guildId, interaction.channelId);
          if (!ticket || ticket.status !== 'closed') return interaction.reply({ content: 'Eine Bewertung ist erst nach dem Schließen des Tickets möglich.', ephemeral: true });
          if (ticket.user_id !== interaction.user.id) return interaction.reply({ content: 'Nur der Ticket-Ersteller kann bewerten.', ephemeral: true });
          const rating = Number(interaction.values[0]);
          if (!Number.isInteger(rating) || rating < 1 || rating > 5) return interaction.reply({ content: 'Ungültige Bewertung.', ephemeral: true });
          db.prepare(`INSERT INTO ticket_feedback(guild_id,channel_id,user_id,rating,created_at) VALUES(?,?,?,?,?)
            ON CONFLICT(guild_id,channel_id) DO UPDATE SET rating=excluded.rating,created_at=excluded.created_at`)
            .run(interaction.guildId, interaction.channelId, interaction.user.id, rating, new Date().toISOString());
          const settings = settingsFor(interaction.guildId);
          if (settings.ticketLogChannelId) {
            const target = await interaction.guild.channels.fetch(settings.ticketLogChannelId).catch(() => null);
            if (target?.isTextBased() && typeof target.send === 'function') {
              await target.send({ embeds: [new EmbedBuilder().setTitle('Ticketbewertung').setDescription('Ticket: <#' + interaction.channelId + '>\nErsteller: <@' + ticket.user_id + '>\nBewertung: **' + rating + '/5**')] }).catch(()=>{});
            }
          }
          return interaction.update({ content: 'Danke für deine Bewertung!', components: [] });
        }

        if (!interaction.isButton()) return;
        const action = interaction.customId;
        if (!['navaro:ticket:claim','navaro:ticket:close','navaro:ticket:reopen'].includes(action)) return;
        if (!isModuleEnabled(interaction.guildId, 'ticket')) return interaction.reply({ content: 'Das Ticket-Modul ist nicht aktiviert.', ephemeral: true });
        const ticket = db.prepare('SELECT * FROM tickets WHERE guild_id=? AND channel_id=? ORDER BY id DESC LIMIT 1').get(interaction.guildId, interaction.channelId);
        if (!ticket) return interaction.reply({ content: 'Dieser Kanal ist kein registriertes NAVARO-Ticket.', ephemeral: true });
        const settings = settingsFor(interaction.guildId);
        const staff = isStaff(interaction, settings);

        if (action === 'navaro:ticket:claim') {
          if (ticket.status !== 'open') return interaction.reply({ content: 'Geschlossene Tickets können nicht übernommen werden.', ephemeral: true });
          if (!staff) return interaction.reply({ content: 'Nur das Ticket-Team darf Tickets übernehmen.', ephemeral: true });
          const result = db.prepare("UPDATE tickets SET claimed_by=? WHERE guild_id=? AND channel_id=? AND status='open' AND (claimed_by IS NULL OR claimed_by=?)")
            .run(interaction.user.id, interaction.guildId, interaction.channelId, interaction.user.id);
          if (!result.changes) return interaction.reply({ content: 'Dieses Ticket wurde bereits von einem anderen Teammitglied übernommen.', ephemeral: true });
          return interaction.reply({ content: 'Ticket wurde von <@' + interaction.user.id + '> übernommen.' });
        }

        if (action === 'navaro:ticket:close') {
          if (ticket.status !== 'open') return interaction.reply({ content: 'Dieses Ticket ist bereits geschlossen.', ephemeral: true });
          if (interaction.user.id !== ticket.user_id && !staff) return interaction.reply({ content: 'Nur der Ersteller oder das Ticket-Team darf schließen.', ephemeral: true });
          await interaction.deferReply({ ephemeral: true });
          await interaction.channel.permissionOverwrites.edit(ticket.user_id, { SendMessages: false });
          let transcriptSent = false;
          try { transcriptSent = await sendTranscript(interaction.guild, settings, ticket, interaction.channel); }
          catch (error) { console.error('[NAVARO] Ticket transcript failed:', error); }
          db.prepare("UPDATE tickets SET status='closed',closed_at=? WHERE guild_id=? AND channel_id=?")
            .run(new Date().toISOString(), interaction.guildId, interaction.channelId);
          await interaction.message.edit({ components: [actions(true)] }).catch(()=>{});
          await interaction.channel.send({ embeds: [new EmbedBuilder().setTitle('Ticket geschlossen').setDescription('Geschlossen von <@' + interaction.user.id + '>.')] });
          await interaction.channel.send({
            embeds: [new EmbedBuilder().setTitle('Wie war dein Support?').setDescription('Bewerte deine Support-Erfahrung mit 1 bis 5 Sternen.')],
            components: [feedbackRow()]
          });
          return interaction.editReply({ content: transcriptSent ? 'Ticket geschlossen. Transkript gespeichert. Feedback ist optional.' : 'Ticket geschlossen. Transkript konnte nicht gespeichert werden; informiere bitte das Team.' });
        }

        if (action === 'navaro:ticket:reopen') {
          if (ticket.status !== 'closed') return interaction.reply({ content: 'Dieses Ticket ist nicht geschlossen.', ephemeral: true });
          if (interaction.user.id !== ticket.user_id && !staff) return interaction.reply({ content: 'Nur der Ersteller oder das Ticket-Team darf wieder öffnen.', ephemeral: true });
          await interaction.channel.permissionOverwrites.edit(ticket.user_id, {
            ViewChannel: true, SendMessages: true, ReadMessageHistory: true, AttachFiles: true
          });
          db.prepare("UPDATE tickets SET status='open',closed_at=NULL WHERE guild_id=? AND channel_id=?")
            .run(interaction.guildId, interaction.channelId);
          await interaction.message.edit({ components: [actions(false)] });
          return interaction.reply({ content: 'Ticket wurde wieder geöffnet.' });
        }
      } catch (error) {
        console.error('[NAVARO] Ticket module error:', error);
        const response = 'Ticket-Aktion fehlgeschlagen. Prüfe Rollen-Hierarchie und Bot-Berechtigungen.';
        if (interaction.isRepliable()) {
          if (interaction.deferred) await interaction.editReply({ content: response }).catch(()=>{});
          else if (!interaction.replied) await interaction.reply({ content: response, ephemeral: true }).catch(()=>{});
        }
      }
    });
  }
};
