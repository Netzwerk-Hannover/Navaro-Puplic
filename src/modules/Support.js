import {
  Events,
  SlashCommandBuilder,
  PermissionFlagsBits,
  ChannelType,
  ActionRowBuilder,
  StringSelectMenuBuilder,
  ButtonBuilder,
  ButtonStyle
} from 'discord.js';
import { isModuleEnabled } from '../core/ModuleManager.js';
import { db, getGuild, upsertGuild } from '../core/Database.js';
import { createGuildEmbed } from '../core/Embed.js';

const configCommand = new SlashCommandBuilder()
  .setName('support-config')
  .setDescription('Konfiguriert das Support-Team und die Support-Bereiche')
  .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
  .addRoleOption((option) => option
    .setName('teamrolle')
    .setDescription('Rolle mit Zugriff auf Support-Anfragen')
    .setRequired(true))
  .addChannelOption((option) => option
    .setName('kategorie')
    .setDescription('Kategorie für private Text-Supportkanäle')
    .addChannelTypes(ChannelType.GuildCategory)
    .setRequired(false))
  .addChannelOption((option) => option
    .setName('logkanal')
    .setDescription('Kanal für neue Support- und Voice-Anfragen')
    .addChannelTypes(ChannelType.GuildText)
    .setRequired(false))
  .addChannelOption((option) => option
    .setName('warteraum')
    .setDescription('Voice-Kanal für Voice-Support-Anfragen')
    .addChannelTypes(ChannelType.GuildVoice)
    .setRequired(false));

const panelCommand = new SlashCommandBuilder()
  .setName('support-panel')
  .setDescription('Veröffentlicht das Support-Auswahlmenü')
  .setDefaultMemberPermissions(PermissionFlagsBits.ManageChannels);

const closeCommand = new SlashCommandBuilder()
  .setName('support-close')
  .setDescription('Schließt eine Support-Anfrage anhand ihrer ID')
  .addIntegerOption((option) => option
    .setName('id')
    .setDescription('Support-Anfrage-ID')
    .setMinValue(1)
    .setRequired(true));

function readSettings(guildId) {
  try {
    return JSON.parse(getGuild(guildId)?.settings || '{}');
  } catch {
    return {};
  }
}

function isStaff(interaction, settings) {
  if (interaction.memberPermissions?.has(PermissionFlagsBits.Administrator)) return true;
  const roles = interaction.member?.roles;
  return Boolean(settings.supportTeamRoleId && (roles?.cache?.has(settings.supportTeamRoleId) || (Array.isArray(roles) && roles.includes(settings.supportTeamRoleId))));
}

function actionsRow() {
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId('navaro:support:claim')
      .setLabel('Anfrage übernehmen')
      .setStyle(ButtonStyle.Primary),
    new ButtonBuilder()
      .setCustomId('navaro:support:close')
      .setLabel('Anfrage schließen')
      .setStyle(ButtonStyle.Danger)
  );
}

async function notifyTeam(guild, settings, content, embed) {
  if (!settings.supportLogChannelId) return false;
  const channel = await guild.channels.fetch(settings.supportLogChannelId).catch(() => null);
  if (!channel?.isTextBased() || typeof channel.send !== 'function') return false;
  await channel.send({
    content,
    embeds: embed ? [embed] : [],
    allowedMentions: { roles: [settings.supportTeamRoleId].filter(Boolean) }
  });
  return true;
}

async function closeRequest(guild, record, actorId) {
  if (record.channel_id) {
    const channel = await guild.channels.fetch(record.channel_id).catch(() => null);
    if (channel) {
      await channel.permissionOverwrites.edit(record.user_id, { SendMessages: false }).catch(() => {});
      await channel.send({
        embeds: [createGuildEmbed(guild.id, {
          title: 'Support-Anfrage geschlossen',
          description: `Geschlossen von <@${actorId}>.`
        })]
      }).catch(() => {});
    }
  }
  db.prepare("UPDATE support_requests SET status = 'closed', closed_at = ? WHERE id = ? AND guild_id = ?")
    .run(new Date().toISOString(), record.id, guild.id);
}

export default {
  id: 'support',
  name: 'Support',
  description: 'Support-Panel, private Text-Anfragen, Teamübernahme und optionaler Voice-Wartebereich',
  commands: [configCommand.toJSON(), panelCommand.toJSON(), closeCommand.toJSON()],

  async setup(client) {
    client.on(Events.InteractionCreate, async (interaction) => {
      if (!interaction.inGuild()) return;

      try {
        if (interaction.isChatInputCommand() && interaction.commandName === 'support-config') {
          if (!isModuleEnabled(interaction.guildId, 'support')) {
            return interaction.reply({ content: 'Aktiviere zuerst das Support-Modul über /setup.', ephemeral: true });
          }
          if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
            return interaction.reply({ content: 'Du benötigst „Server verwalten“.', ephemeral: true });
          }

          const teamRole = interaction.options.getRole('teamrolle', true);
          const category = interaction.options.getChannel('kategorie');
          const logChannel = interaction.options.getChannel('logkanal');
          const waitingRoom = interaction.options.getChannel('warteraum');
          const botMember = await interaction.guild.members.fetchMe();
          if (teamRole.position >= botMember.roles.highest.position) {
            return interaction.reply({ content: 'Die Support-Teamrolle muss unter der höchsten Bot-Rolle liegen.', ephemeral: true });
          }

          upsertGuild(interaction.guildId, interaction.guild.name);
          const settings = readSettings(interaction.guildId);
          settings.supportTeamRoleId = teamRole.id;
          if (category) settings.supportCategoryId = category.id;
          if (logChannel) settings.supportLogChannelId = logChannel.id;
          if (waitingRoom) settings.supportWaitingRoomId = waitingRoom.id;
          db.prepare('UPDATE guilds SET settings = ? WHERE guild_id = ?')
            .run(JSON.stringify(settings), interaction.guildId);

          const configured = [
            `Team: ${teamRole}`,
            category ? `Kategorie: ${category.name}` : null,
            logChannel ? `Protokoll: ${logChannel}` : null,
            waitingRoom ? `Voice-Warteraum: ${waitingRoom}` : null
          ].filter(Boolean).join('\n');
          return interaction.reply({ content: `Support-Konfiguration gespeichert.\n${configured}`, ephemeral: true });
        }

        if (interaction.isChatInputCommand() && interaction.commandName === 'support-panel') {
          if (!isModuleEnabled(interaction.guildId, 'support')) {
            return interaction.reply({ content: 'Das Support-Modul ist nicht aktiviert.', ephemeral: true });
          }
          if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageChannels)) {
            return interaction.reply({ content: 'Du benötigst „Kanäle verwalten“.', ephemeral: true });
          }
          const settings = readSettings(interaction.guildId);
          if (!settings.supportTeamRoleId) {
            return interaction.reply({ content: 'Konfiguriere zuerst das Support-Team mit /support-config.', ephemeral: true });
          }

          const menu = new StringSelectMenuBuilder()
            .setCustomId('navaro:support:request')
            .setPlaceholder('Wie möchtest du den Support kontaktieren?')
            .addOptions(
              { label: 'Text-Support', value: 'text', description: 'Erstelle einen privaten Support-Kanal' },
              { label: 'Voice-Support', value: 'voice', description: 'Warte im eingerichteten Voice-Warteraum' }
            );
          const embed = createGuildEmbed(interaction.guildId, {
            title: 'Support',
            description: 'Wähle aus, wie du Hilfe erhalten möchtest. Text-Anfragen öffnen einen privaten Kanal. Für Voice-Support wirst du in den konfigurierten Warteraum verschoben.'
          });
          await interaction.channel.send({
            embeds: [embed],
            components: [new ActionRowBuilder().addComponents(menu)]
          });
          return interaction.reply({ content: 'Das Support-Panel wurde erstellt.', ephemeral: true });
        }

        if (interaction.isChatInputCommand() && interaction.commandName === 'support-close') {
          if (!isModuleEnabled(interaction.guildId, 'support')) {
            return interaction.reply({ content: 'Das Support-Modul ist nicht aktiviert.', ephemeral: true });
          }
          const settings = readSettings(interaction.guildId);
          if (!isStaff(interaction, settings)) {
            return interaction.reply({ content: 'Nur das eingestellte Support-Team darf Anfragen schließen.', ephemeral: true });
          }
          const id = interaction.options.getInteger('id', true);
          const record = db.prepare("SELECT * FROM support_requests WHERE guild_id = ? AND id = ? AND status = 'open'")
            .get(interaction.guildId, id);
          if (!record) return interaction.reply({ content: 'Keine offene Support-Anfrage mit dieser ID gefunden.', ephemeral: true });
          await closeRequest(interaction.guild, record, interaction.user.id);
          return interaction.reply({ content: `Support-Anfrage #${id} wurde geschlossen.`, ephemeral: true });
        }

        if (interaction.isStringSelectMenu() && interaction.customId === 'navaro:support:request') {
          if (!isModuleEnabled(interaction.guildId, 'support')) {
            return interaction.reply({ content: 'Das Support-Modul ist nicht aktiviert.', ephemeral: true });
          }
          const settings = readSettings(interaction.guildId);
          if (!settings.supportTeamRoleId) {
            return interaction.reply({ content: 'Das Support-Team wurde noch nicht eingerichtet.', ephemeral: true });
          }

          const type = interaction.values[0];
          if (type === 'text') {
            const existing = db.prepare("SELECT * FROM support_requests WHERE guild_id = ? AND user_id = ? AND request_type = 'text' AND status = 'open' ORDER BY id DESC LIMIT 1")
              .get(interaction.guildId, interaction.user.id);
            if (existing?.channel_id) {
              const existingChannel = await interaction.guild.channels.fetch(existing.channel_id).catch(() => null);
              if (existingChannel) return interaction.reply({ content: `Du hast bereits eine offene Support-Anfrage: ${existingChannel}`, ephemeral: true });
              db.prepare("UPDATE support_requests SET status = 'closed', closed_at = ? WHERE id = ?")
                .run(new Date().toISOString(), existing.id);
            }

            await interaction.deferReply({ ephemeral: true });
            let channel;
            try {
              channel = await interaction.guild.channels.create({
                name: `support-${interaction.user.username.toLowerCase().replace(/[^a-z0-9-]/g, '').slice(0, 18) || 'user'}`,
                type: ChannelType.GuildText,
                parent: settings.supportCategoryId || undefined,
                topic: `NAVARO support | user=${interaction.user.id}`,
                permissionOverwrites: [
                  { id: interaction.guild.roles.everyone.id, deny: [PermissionFlagsBits.ViewChannel] },
                  {
                    id: interaction.user.id,
                    allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory, PermissionFlagsBits.AttachFiles]
                  },
                  {
                    id: client.user.id,
                    allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ManageChannels, PermissionFlagsBits.ReadMessageHistory]
                  },
                  {
                    id: settings.supportTeamRoleId,
                    allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory, PermissionFlagsBits.AttachFiles]
                  }
                ]
              });

              const inserted = db.prepare("INSERT INTO support_requests (guild_id, user_id, request_type, channel_id, status, created_at) VALUES (?, ?, 'text', ?, 'open', ?)")
                .run(interaction.guildId, interaction.user.id, channel.id, new Date().toISOString());
              const embed = createGuildEmbed(interaction.guildId, {
                title: `Support-Anfrage #${inserted.lastInsertRowid}`,
                description: `Hallo <@${interaction.user.id}>! Beschreibe dein Anliegen bitte hier. Das Support-Team wurde hinzugefügt.`
              });
              await channel.send({
                embeds: [embed],
                components: [actionsRow()],
                allowedMentions: { users: [interaction.user.id] }
              });
              return interaction.editReply({ content: `Dein Support-Kanal wurde erstellt: ${channel}` });
            } catch (error) {
              if (channel) await channel.delete('Support-Erstellung fehlgeschlagen').catch(() => {});
              throw error;
            }
          }

          if (type === 'voice') {
            if (!settings.supportWaitingRoomId) {
              return interaction.reply({ content: 'Der Voice-Warteraum wurde noch nicht eingerichtet.', ephemeral: true });
            }
            const member = await interaction.guild.members.fetch(interaction.user.id);
            if (!member.voice.channelId) {
              return interaction.reply({ content: 'Verbinde dich zuerst mit einem Voice-Kanal. Danach kannst du Voice-Support anfordern.', ephemeral: true });
            }
            const waitingRoom = await interaction.guild.channels.fetch(settings.supportWaitingRoomId).catch(() => null);
            if (!waitingRoom?.isVoiceBased()) {
              return interaction.reply({ content: 'Der konfigurierte Voice-Warteraum ist nicht verfügbar.', ephemeral: true });
            }
            await interaction.deferReply({ ephemeral: true });
            await member.voice.setChannel(waitingRoom, 'NAVARO: Voice-Support angefordert');
            const inserted = db.prepare("INSERT INTO support_requests (guild_id, user_id, request_type, status, created_at) VALUES (?, ?, 'voice', 'open', ?)")
              .run(interaction.guildId, interaction.user.id, new Date().toISOString());
            const embed = createGuildEmbed(interaction.guildId, {
              title: `Voice-Support #${inserted.lastInsertRowid}`,
              description: `Nutzer: <@${interaction.user.id}>\nWarteraum: ${waitingRoom}`
            });
            await notifyTeam(interaction.guild, settings, `<@&${settings.supportTeamRoleId}> Neue Voice-Support-Anfrage #${inserted.lastInsertRowid}`, embed)
              .catch((error) => console.error('[NAVARO] Voice support notification failed:', error));
            return interaction.editReply({ content: `Du wurdest in den Voice-Warteraum verschoben: ${waitingRoom}` });
          }
        }

        if (interaction.isButton() && ['navaro:support:claim', 'navaro:support:close'].includes(interaction.customId)) {
          if (!isModuleEnabled(interaction.guildId, 'support')) {
            return interaction.reply({ content: 'Das Support-Modul ist nicht aktiviert.', ephemeral: true });
          }
          const record = db.prepare("SELECT * FROM support_requests WHERE guild_id = ? AND channel_id = ? AND request_type = 'text' AND status = 'open' ORDER BY id DESC LIMIT 1")
            .get(interaction.guildId, interaction.channelId);
          if (!record) return interaction.reply({ content: 'Dieser Kanal ist keine offene NAVARO-Support-Anfrage.', ephemeral: true });

          const settings = readSettings(interaction.guildId);
          const staff = isStaff(interaction, settings);
          if (interaction.customId === 'navaro:support:claim') {
            if (!staff) return interaction.reply({ content: 'Nur das Support-Team darf Anfragen übernehmen.', ephemeral: true });
            if (record.claimed_by && record.claimed_by !== interaction.user.id) {
              return interaction.reply({ content: `Diese Anfrage wurde bereits von <@${record.claimed_by}> übernommen.`, ephemeral: true });
            }
            db.prepare('UPDATE support_requests SET claimed_by = ? WHERE id = ?')
              .run(interaction.user.id, record.id);
            return interaction.reply({ content: `Du hast Support-Anfrage #${record.id} übernommen.` });
          }

          if (interaction.user.id !== record.user_id && !staff) {
            return interaction.reply({ content: 'Nur der Ersteller oder das Support-Team darf diese Anfrage schließen.', ephemeral: true });
          }
          await interaction.deferReply({ ephemeral: true });
          await closeRequest(interaction.guild, record, interaction.user.id);
          await interaction.message.edit({ components: [] }).catch(() => {});
          return interaction.editReply({ content: `Support-Anfrage #${record.id} wurde geschlossen.` });
        }
      } catch (error) {
        console.error('[NAVARO] Support module error:', error);
        const message = 'Die Support-Aktion ist fehlgeschlagen. Prüfe Rollen, Voice-Rechte und Kanalberechtigungen.';
        if (interaction.isRepliable()) {
          if (interaction.deferred) await interaction.editReply({ content: message }).catch(() => {});
          else if (!interaction.replied) await interaction.reply({ content: message, ephemeral: true }).catch(() => {});
        }
      }
    });
  }
};
