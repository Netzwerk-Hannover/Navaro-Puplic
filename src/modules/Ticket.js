import {
  Events,
  SlashCommandBuilder,
  ActionRowBuilder,
  StringSelectMenuBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelType,
  PermissionFlagsBits,
  AttachmentBuilder
} from 'discord.js';
import { isModuleEnabled } from '../core/ModuleManager.js';
import { db, upsertGuild, getGuild } from '../core/Database.js';
import { createGuildEmbed } from '../core/Embed.js';

const configCommand = new SlashCommandBuilder()
  .setName('ticket-config')
  .setDescription('Ticket-Kategorie, Teamrolle und Protokollkanal konfigurieren')
  .setDefaultMemberPermissions(PermissionFlagsBits.ManageChannels)
  .addChannelOption((option) => option
    .setName('kategorie')
    .setDescription('Kategorie für neue Tickets')
    .addChannelTypes(ChannelType.GuildCategory)
    .setRequired(false))
  .addRoleOption((option) => option
    .setName('teamrolle')
    .setDescription('Rolle mit Zugriff auf Tickets')
    .setRequired(false))
  .addChannelOption((option) => option
    .setName('logkanal')
    .setDescription('Kanal für Ticket-Transkripte')
    .addChannelTypes(ChannelType.GuildText)
    .setRequired(false));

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

const openingTickets = new Set();

function readGuildSettings(guildId) {
  try {
    return JSON.parse(getGuild(guildId)?.settings || '{}');
  } catch {
    return {};
  }
}

function isStaff(interaction, settings) {
  if (interaction.memberPermissions?.has(PermissionFlagsBits.Administrator)) return true;
  const roles = interaction.member?.roles;
  return Boolean(settings.ticketStaffRoleId && (roles?.cache?.has(settings.ticketStaffRoleId) || (Array.isArray(roles) && roles.includes(settings.ticketStaffRoleId))));
}

function ticketFeedbackRow() {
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

function ticketActions(closed = false) {
  const row = new ActionRowBuilder();
  if (!closed) {
    row.addComponents(
      new ButtonBuilder()
        .setCustomId('navaro:ticket:claim')
        .setLabel('Ticket übernehmen')
        .setStyle(ButtonStyle.Primary),
      new ButtonBuilder()
        .setCustomId('navaro:ticket:close')
        .setLabel('Ticket schließen')
        .setStyle(ButtonStyle.Danger)
    );
  } else {
    row.addComponents(
      new ButtonBuilder()
        .setCustomId('navaro:ticket:reopen')
        .setLabel('Ticket wieder öffnen')
        .setStyle(ButtonStyle.Success)
    );
  }
  return row;
}

async function createTranscript(channel) {
  const collected = [];
  let before;
  for (let page = 0; page < 10; page += 1) {
    const batch = await channel.messages.fetch({ limit: 100, ...(before ? { before } : {}) });
    if (!batch.size) break;
    collected.push(...batch.values());
    before = batch.last().id;
    if (batch.size < 100) break;
  }

  collected.sort((a, b) => a.createdTimestamp - b.createdTimestamp);
  const lines = collected.map((message) => {
    const timestamp = new Date(message.createdTimestamp).toISOString();
    const attachments = [...message.attachments.values()].map((item) => item.url).join(' ');
    const content = message.content || (message.embeds.length ? '[Embed]' : '');
    return `[${timestamp}] ${message.author?.tag || 'Unbekannt'}: ${content}${attachments ? ` | Dateien: ${attachments}` : ''}`;
  });

  const text = lines.join('\n') || 'Keine Nachrichten im Ticket vorhanden.';
  return new AttachmentBuilder(
    Buffer.from(text.slice(0, 1_500_000), 'utf8'),
    { name: `ticket-${channel.id}-transkript.txt` }
  );
}

async function sendTranscript(guild, settings, ticket, channel) {
  if (!settings.ticketLogChannelId) return false;
  const logChannel = await guild.channels.fetch(settings.ticketLogChannelId).catch(() => null);
  if (!logChannel?.isTextBased() || typeof logChannel.send !== 'function') return false;

  const transcript = await createTranscript(channel);
  const embed = createGuildEmbed(guild.id, {
    title: 'Ticket geschlossen',
    description: `Ticket: <#${channel.id}>\nErsteller: <@${ticket.user_id}>\nGrund: **${reasons[ticket.reason] || ticket.reason}**`,
    timestamp: true
  });

  await logChannel.send({ embeds: [embed], files: [transcript] });
  return true;
}

export default {
  id: 'ticket',
  name: 'Tickets',
  description: 'Private Tickets mit Auswahlmenü, Teamzugriff, Übernahme, Wiederöffnung und Transkript',
  commands: [panelCommand.toJSON(), configCommand.toJSON()],

  async setup(client) {
    client.on(Events.InteractionCreate, async (interaction) => {
      if (!interaction.inGuild()) return;

      try {
        if (interaction.isChatInputCommand() && interaction.commandName === 'ticket-config') {
          if (!isModuleEnabled(interaction.guildId, 'ticket')) {
            return interaction.reply({ content: 'Aktiviere zuerst das Ticket-Modul über /setup.', ephemeral: true });
          }
          if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageChannels)) {
            return interaction.reply({ content: 'Du benötigst „Kanäle verwalten“.', ephemeral: true });
          }

          const category = interaction.options.getChannel('kategorie');
          const staffRole = interaction.options.getRole('teamrolle');
          const logChannel = interaction.options.getChannel('logkanal');
          if (!category && !staffRole && !logChannel) {
            return interaction.reply({
              content: 'Gib mindestens eine Einstellung an: Kategorie, Teamrolle oder Logkanal.',
              ephemeral: true
            });
          }
          if (staffRole && staffRole.position >= interaction.guild.members.me.roles.highest.position) {
            return interaction.reply({
              content: 'Die Ticket-Teamrolle muss unter der höchsten Bot-Rolle stehen.',
              ephemeral: true
            });
          }

          upsertGuild(interaction.guildId, interaction.guild.name);
          const settings = readGuildSettings(interaction.guildId);
          if (category) settings.ticketCategoryId = category.id;
          if (staffRole) settings.ticketStaffRoleId = staffRole.id;
          if (logChannel) settings.ticketLogChannelId = logChannel.id;
          db.prepare('UPDATE guilds SET settings = ? WHERE guild_id = ?')
            .run(JSON.stringify(settings), interaction.guildId);

          const configured = [
            category ? `Kategorie: ${category.name}` : null,
            staffRole ? `Teamrolle: ${staffRole.name}` : null,
            logChannel ? `Protokoll: ${logChannel}` : null
          ].filter(Boolean).join('\n');
          return interaction.reply({ content: `Ticket-Einstellungen gespeichert.\n${configured}`, ephemeral: true });
        }

        if (interaction.isChatInputCommand() && interaction.commandName === 'ticket-panel') {
          if (!isModuleEnabled(interaction.guildId, 'ticket')) {
            return interaction.reply({ content: 'Das Ticket-Modul ist nicht aktiviert. Nutze zuerst /setup.', ephemeral: true });
          }
          if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageChannels)) {
            return interaction.reply({ content: 'Du benötigst „Kanäle verwalten“.', ephemeral: true });
          }
          const settings = readGuildSettings(interaction.guildId);
          if (!settings.ticketStaffRoleId || !settings.ticketLogChannelId) {
            return interaction.reply({
              content: 'Konfiguriere zuerst mit /ticket-config eine Ticket-Teamrolle und einen Protokollkanal. So sind private Tickets und Transkripte zuverlässig abgedeckt.',
              ephemeral: true
            });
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

          const embed = createGuildEmbed(interaction.guildId, {
            title: 'Support-Tickets',
            description: 'Wähle im Menü den passenden Bereich aus. Anschließend wird ein privater Kanal für dein Anliegen erstellt.'
          });
          await interaction.channel.send({
            embeds: [embed],
            components: [new ActionRowBuilder().addComponents(menu)]
          });
          return interaction.reply({ content: 'Das Ticket-Panel wurde erstellt.', ephemeral: true });
        }

        if (interaction.isStringSelectMenu() && interaction.customId === 'navaro:ticket:feedback') {
          if (!isModuleEnabled(interaction.guildId, 'ticket')) {
            return interaction.reply({ content: 'Das Ticket-Modul ist nicht aktiviert.', ephemeral: true });
          }
          const ticket = db.prepare(
            'SELECT * FROM tickets WHERE guild_id = ? AND channel_id = ? ORDER BY id DESC LIMIT 1'
          ).get(interaction.guildId, interaction.channelId);
          if (!ticket || ticket.status !== 'closed') {
            return interaction.reply({ content: 'Eine Bewertung ist erst nach dem Schließen des Tickets möglich.', ephemeral: true });
          }
          if (ticket.user_id !== interaction.user.id) {
            return interaction.reply({ content: 'Nur der Ersteller dieses Tickets kann die Bewertung abgeben.', ephemeral: true });
          }

          const rating = Number.parseInt(interaction.values[0], 10);
          if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
            return interaction.reply({ content: 'Diese Bewertung ist ungültig.', ephemeral: true });
          }
          db.prepare(`
            INSERT INTO ticket_feedback (guild_id, channel_id, user_id, rating, created_at)
            VALUES (?, ?, ?, ?, ?)
            ON CONFLICT(guild_id, channel_id) DO UPDATE SET
              rating = excluded.rating,
              created_at = excluded.created_at
          `).run(interaction.guildId, interaction.channelId, interaction.user.id, rating, new Date().toISOString());

          const settings = readGuildSettings(interaction.guildId);
          if (settings.ticketLogChannelId) {
            const logChannel = await interaction.guild.channels.fetch(settings.ticketLogChannelId).catch(() => null);
            if (logChannel?.isTextBased() && typeof logChannel.send === 'function') {
              await logChannel.send({
                embeds: [createGuildEmbed(interaction.guildId, {
                  title: 'Ticketbewertung erhalten',
                  description: `Ticket: <#${interaction.channelId}>\nErsteller: <@${ticket.user_id}>\nBewertung: **${rating}/5 Sternen**`
                })]
              }).catch((error) => console.error('[NAVARO] Ticket feedback log failed:', error));
            }
          }

          return interaction.update({
            content: 'Danke für deine Bewertung!',
            embeds: interaction.message.embeds,
            components: []
          });
        }

        if (interaction.isStringSelectMenu() && interaction.customId === 'navaro:ticket:open') {
          if (!isModuleEnabled(interaction.guildId, 'ticket')) {
            return interaction.reply({ content: 'Das Ticket-Modul ist nicht aktiviert.', ephemeral: true });
          }

          const key = `${interaction.guildId}:${interaction.user.id}`;
          if (openingTickets.has(key)) {
            return interaction.reply({ content: 'Deine Ticket-Erstellung läuft bereits.', ephemeral: true });
          }

          const existing = db.prepare(
            "SELECT channel_id FROM tickets WHERE guild_id = ? AND user_id = ? AND status = 'open' ORDER BY id DESC LIMIT 1"
          ).get(interaction.guildId, interaction.user.id);

          if (existing) {
            const existingChannel = await interaction.guild.channels.fetch(existing.channel_id).catch(() => null);
            if (existingChannel) {
              return interaction.reply({ content: `Du hast bereits ein offenes Ticket: ${existingChannel}`, ephemeral: true });
            }
            db.prepare("UPDATE tickets SET status = 'closed', closed_at = ? WHERE channel_id = ?")
              .run(new Date().toISOString(), existing.channel_id);
          }

          openingTickets.add(key);
          await interaction.deferReply({ ephemeral: true });

          let channel;
          try {
            const settings = readGuildSettings(interaction.guildId);
            const reason = interaction.values[0];
            const safeName = interaction.user.username.toLowerCase().replace(/[^a-z0-9-]/g, '').slice(0, 18) || 'user';
            const permissionOverwrites = [
              {
                id: interaction.guild.roles.everyone.id,
                deny: [PermissionFlagsBits.ViewChannel]
              },
              {
                id: interaction.user.id,
                allow: [
                  PermissionFlagsBits.ViewChannel,
                  PermissionFlagsBits.SendMessages,
                  PermissionFlagsBits.ReadMessageHistory,
                  PermissionFlagsBits.AttachFiles
                ]
              },
              {
                id: client.user.id,
                allow: [
                  PermissionFlagsBits.ViewChannel,
                  PermissionFlagsBits.SendMessages,
                  PermissionFlagsBits.ManageChannels,
                  PermissionFlagsBits.ReadMessageHistory,
                  PermissionFlagsBits.AttachFiles
                ]
              }
            ];

            if (settings.ticketStaffRoleId) {
              permissionOverwrites.push({
                id: settings.ticketStaffRoleId,
                allow: [
                  PermissionFlagsBits.ViewChannel,
                  PermissionFlagsBits.SendMessages,
                  PermissionFlagsBits.ReadMessageHistory,
                  PermissionFlagsBits.AttachFiles
                ]
              });
            }

            channel = await interaction.guild.channels.create({
              name: `ticket-${safeName}`,
              type: ChannelType.GuildText,
              parent: settings.ticketCategoryId || undefined,
              topic: `NAVARO ticket | owner=${interaction.user.id} | reason=${reason}`,
              permissionOverwrites
            });

            db.prepare(
              "INSERT INTO tickets (guild_id, user_id, channel_id, reason, status, created_at) VALUES (?, ?, ?, ?, 'open', ?)"
            ).run(interaction.guildId, interaction.user.id, channel.id, reason, new Date().toISOString());

            const embed = createGuildEmbed(interaction.guildId, {
              title: 'Ticket eröffnet',
              description: `Hallo <@${interaction.user.id}>! Beschreibe dein Anliegen bitte möglichst genau.\n\n**Bereich:** ${reasons[reason] || reason}\n**Status:** Offen`
            });
            await channel.send({
              embeds: [embed],
              components: [ticketActions(false)],
              allowedMentions: { users: [interaction.user.id] }
            });

            return interaction.editReply({ content: `Dein Ticket wurde erstellt: ${channel}` });
          } catch (error) {
            if (channel) await channel.delete('Ticket-Erstellung fehlgeschlagen').catch(() => {});
            throw error;
          } finally {
            openingTickets.delete(key);
          }
        }

        if (!interaction.isButton()) return;
        const action = interaction.customId;
        if (!['navaro:ticket:claim', 'navaro:ticket:close', 'navaro:ticket:reopen'].includes(action)) return;
        if (!isModuleEnabled(interaction.guildId, 'ticket')) {
          return interaction.reply({ content: 'Das Ticket-Modul ist nicht aktiviert.', ephemeral: true });
        }

        const ticket = db.prepare(
          'SELECT * FROM tickets WHERE guild_id = ? AND channel_id = ? ORDER BY id DESC LIMIT 1'
        ).get(interaction.guildId, interaction.channelId);
        if (!ticket) {
          return interaction.reply({ content: 'Dieser Kanal ist nicht als NAVARO-Ticket registriert.', ephemeral: true });
        }

        const settings = readGuildSettings(interaction.guildId);
        const staff = isStaff(interaction, settings);

        if (action === 'navaro:ticket:claim') {
          if (ticket.status !== 'open') {
            return interaction.reply({ content: 'Geschlossene Tickets können nicht übernommen werden.', ephemeral: true });
          }
          if (!staff) {
            return interaction.reply({ content: 'Nur das eingestellte Ticket-Team kann Tickets übernehmen.', ephemeral: true });
          }
          if (ticket.claimed_by && ticket.claimed_by !== interaction.user.id) {
            return interaction.reply({ content: `Dieses Ticket wurde bereits von <@${ticket.claimed_by}> übernommen.`, ephemeral: true });
          }

          db.prepare('UPDATE tickets SET claimed_by = ? WHERE channel_id = ?')
            .run(interaction.user.id, interaction.channelId);
          return interaction.reply({
            content: `Du hast dieses Ticket übernommen. Zuständig: <@${interaction.user.id}>.`,
            ephemeral: false,
            allowedMentions: { users: [interaction.user.id] }
          });
        }

        if (action === 'navaro:ticket:close') {
          if (ticket.status !== 'open') {
            return interaction.reply({ content: 'Dieses Ticket ist bereits geschlossen.', ephemeral: true });
          }
          if (interaction.user.id !== ticket.user_id && !staff) {
            return interaction.reply({ content: 'Nur der Ticket-Ersteller oder das Ticket-Team darf schließen.', ephemeral: true });
          }

          await interaction.deferReply({ ephemeral: true });
          await interaction.channel.permissionOverwrites.edit(ticket.user_id, {
            SendMessages: false
          });

          let transcriptSent = false;
          try {
            transcriptSent = await sendTranscript(interaction.guild, settings, ticket, interaction.channel) === true;
          } catch (error) {
            console.error('[NAVARO] Ticket transcript failed:', error);
          }

          db.prepare("UPDATE tickets SET status = 'closed', closed_at = ? WHERE channel_id = ?")
            .run(new Date().toISOString(), interaction.channelId);

          await interaction.message.edit({ components: [ticketActions(true)] }).catch(() => {});
          await interaction.channel.send({
            embeds: [createGuildEmbed(interaction.guildId, {
              title: 'Ticket geschlossen',
              description: `Dieses Ticket wurde von <@${interaction.user.id}> geschlossen. Das Team kann es bei Bedarf wieder öffnen.`
            })],
            allowedMentions: { users: [interaction.user.id] }
          });
          await interaction.channel.send({
            embeds: [createGuildEmbed(interaction.guildId, {
              title: 'Wie war dein Support?',
              description: 'Bewerte deine Support-Erfahrung mit einer Auswahl von 1 bis 5 Sternen.'
            })],
            components: [ticketFeedbackRow()]
          });
          return interaction.editReply({ content: transcriptSent
            ? 'Ticket geschlossen. Das Transkript wurde gespeichert. Eine Bewertung ist optional.'
            : 'Ticket geschlossen. Das Transkript konnte nicht gespeichert werden. Eine Bewertung ist optional.' });
        }

        if (action === 'navaro:ticket:reopen') {
          if (ticket.status !== 'closed') {
            return interaction.reply({ content: 'Dieses Ticket ist nicht geschlossen.', ephemeral: true });
          }
          if (interaction.user.id !== ticket.user_id && !staff) {
            return interaction.reply({ content: 'Nur der Ticket-Ersteller oder das Ticket-Team darf wieder öffnen.', ephemeral: true });
          }

          await interaction.channel.permissionOverwrites.edit(ticket.user_id, {
            ViewChannel: true,
            SendMessages: true,
            ReadMessageHistory: true
          });
          db.prepare("UPDATE tickets SET status = 'open', closed_at = NULL WHERE channel_id = ?")
            .run(interaction.channelId);
          await interaction.message.edit({ components: [ticketActions(false)] });
          return interaction.reply({
            content: `Ticket wurde von <@${interaction.user.id}> wieder geöffnet.`,
            allowedMentions: { users: [interaction.user.id] }
          });
        }
      } catch (error) {
        console.error('[NAVARO] Ticket module error:', error);
        if (interaction.isRepliable()) {
          const message = 'Die Ticket-Aktion ist fehlgeschlagen. Prüfe die Bot-Berechtigungen und die Ticket-Konfiguration.';
          if (interaction.deferred) {
            await interaction.editReply({ content: message }).catch(() => {});
          } else if (!interaction.replied) {
            await interaction.reply({ content: message, ephemeral: true }).catch(() => {});
          }
        }
      }
    });
  }
};
