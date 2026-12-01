import {
  SlashCommandBuilder,
  PermissionFlagsBits,
  EmbedBuilder
} from 'discord.js';
import { db, getGuild, upsertGuild } from '../core/Database.js';
import { isModuleEnabled } from '../core/ModuleManager.js';
import { createGuildEmbed } from '../core/Embed.js';

const factionCommand = new SlashCommandBuilder()
  .setName('fraktion')
  .setDescription('Verwaltet Fraktionen und ihre Mitglieder')
  .addSubcommand((subcommand) => subcommand
    .setName('create')
    .setDescription('Erstellt eine Fraktion')
    .addStringOption((option) => option.setName('name').setDescription('Fraktionsname').setMaxLength(80).setRequired(true))
    .addUserOption((option) => option.setName('leitung').setDescription('Fraktionsleitung').setRequired(true))
    .addStringOption((option) => option.setName('beschreibung').setDescription('Informationen zur Fraktion').setMaxLength(800).setRequired(false))
    .addRoleOption((option) => option.setName('rolle').setDescription('Optionale Discord-Rolle der Fraktion').setRequired(false)))
  .addSubcommand((subcommand) => subcommand
    .setName('delete')
    .setDescription('Entfernt eine Fraktion aus der Verwaltung')
    .addIntegerOption((option) => option.setName('id').setDescription('Fraktions-ID').setMinValue(1).setRequired(true)))
  .addSubcommand((subcommand) => subcommand
    .setName('list')
    .setDescription('Listet alle Fraktionen auf'))
  .addSubcommand((subcommand) => subcommand
    .setName('info')
    .setDescription('Zeigt die Informationen einer Fraktion')
    .addIntegerOption((option) => option.setName('id').setDescription('Fraktions-ID').setMinValue(1).setRequired(true)))
  .addSubcommand((subcommand) => subcommand
    .setName('member-add')
    .setDescription('Fügt ein Mitglied einer Fraktion hinzu')
    .addIntegerOption((option) => option.setName('id').setDescription('Fraktions-ID').setMinValue(1).setRequired(true))
    .addUserOption((option) => option.setName('nutzer').setDescription('Mitglied').setRequired(true))
    .addStringOption((option) => option.setName('rang').setDescription('Fraktionsrang').setMaxLength(60).setRequired(false)))
  .addSubcommand((subcommand) => subcommand
    .setName('member-remove')
    .setDescription('Entfernt ein Mitglied aus einer Fraktion')
    .addIntegerOption((option) => option.setName('id').setDescription('Fraktions-ID').setMinValue(1).setRequired(true))
    .addUserOption((option) => option.setName('nutzer').setDescription('Mitglied').setRequired(true)))
  .addSubcommand((subcommand) => subcommand
    .setName('members')
    .setDescription('Zeigt die Mitglieder einer Fraktion')
    .addIntegerOption((option) => option.setName('id').setDescription('Fraktions-ID').setMinValue(1).setRequired(true)));

const dutyCommand = new SlashCommandBuilder()
  .setName('dienst')
  .setDescription('Startet, beendet oder zeigt Fraktionsdienstzeiten')
  .addSubcommand((subcommand) => subcommand
    .setName('start')
    .setDescription('Beginnt eine Dienstzeit')
    .addIntegerOption((option) => option.setName('fraktion').setDescription('Fraktions-ID (optional, wenn du nur einer Fraktion angehörst)').setMinValue(1).setRequired(false)))
  .addSubcommand((subcommand) => subcommand
    .setName('stop')
    .setDescription('Beendet deine laufende Dienstzeit'))
  .addSubcommand((subcommand) => subcommand
    .setName('status')
    .setDescription('Zeigt aktuell laufende Dienstzeiten'));

const dutyTopCommand = new SlashCommandBuilder()
  .setName('dienst-top')
  .setDescription('Zeigt die längsten gespeicherten Dienstzeiten');

const rulesCommand = new SlashCommandBuilder()
  .setName('rp-rules')
  .setDescription('Verwaltet das Roleplay-Regelwerk dieses Servers')
  .addSubcommand((subcommand) => subcommand
    .setName('set')
    .setDescription('Speichert das Roleplay-Regelwerk')
    .addStringOption((option) => option
      .setName('text')
      .setDescription('Regelwerktext')
      .setMaxLength(4000)
      .setRequired(true)))
  .addSubcommand((subcommand) => subcommand
    .setName('show')
    .setDescription('Zeigt das gespeicherte Roleplay-Regelwerk'));

async function fetchFaction(guildId, factionId) {
  return db.prepare('SELECT * FROM rp_factions WHERE guild_id = ? AND id = ?')
    .get(guildId, factionId);
}

function factionEmbed(guildId, title, description, fields = []) {
  return createGuildEmbed(guildId, { title, description, fields });
}

function formatDuration(seconds) {
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  return `${hours} Std. ${minutes} Min.`;
}

function canManage(interaction) {
  return interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)
    || interaction.memberPermissions?.has(PermissionFlagsBits.Administrator);
}

const restrictedPermissions = [
  PermissionFlagsBits.Administrator,
  PermissionFlagsBits.ManageGuild,
  PermissionFlagsBits.ManageRoles,
  PermissionFlagsBits.ManageChannels,
  PermissionFlagsBits.KickMembers,
  PermissionFlagsBits.BanMembers,
  PermissionFlagsBits.ModerateMembers,
  PermissionFlagsBits.ManageMessages,
  PermissionFlagsBits.ManageWebhooks
];

function safeFactionRole(role, botMember) {
  return Boolean(role && role.id !== role.guild.id && !role.managed
    && role.position < botMember.roles.highest.position
    && !role.permissions.any(restrictedPermissions));
}

export default {
  id: 'roleplay',
  name: 'Fraktionen & Dienst',
  description: 'Servergetrennte Fraktionsverwaltung, Mitgliederränge und persistente Dienstzeiten',
  commands: [factionCommand.toJSON(), dutyCommand.toJSON(), dutyTopCommand.toJSON(), rulesCommand.toJSON()],

  async setup(client) {
    client.on('interactionCreate', async (interaction) => {
      if (!interaction.isChatInputCommand()
        || !['fraktion', 'dienst', 'dienst-top', 'rp-rules'].includes(interaction.commandName)) return;
      if (!interaction.inGuild()) {
        return interaction.reply({ content: 'Die Roleplay-Verwaltung ist nur auf einem Server verfügbar.', ephemeral: true });
      }
      if (!isModuleEnabled(interaction.guildId, 'roleplay')) {
        return interaction.reply({ content: 'Aktiviere zuerst das Roleplay-Modul über /setup.', ephemeral: true });
      }

      try {
        const guildId = interaction.guildId;

        if (interaction.commandName === 'rp-rules') {
          const action = interaction.options.getSubcommand();
          if (action === 'set') {
            if (!canManage(interaction)) {
              return interaction.reply({ content: 'Du benötigst „Server verwalten“, um das Regelwerk zu ändern.', ephemeral: true });
            }
            const text = interaction.options.getString('text', true).trim();
            upsertGuild(guildId, interaction.guild.name);
            const settings = (() => {
              try { return JSON.parse(getGuild(guildId)?.settings || '{}'); } catch { return {}; }
            })();
            settings.rpRulesText = text;
            db.prepare('UPDATE guilds SET settings = ? WHERE guild_id = ?')
              .run(JSON.stringify(settings), guildId);
            return interaction.reply({ content: 'Das Roleplay-Regelwerk wurde gespeichert.', ephemeral: true });
          }

          let rules = '';
          try { rules = JSON.parse(getGuild(guildId)?.settings || '{}').rpRulesText || ''; } catch {}
          if (!rules) {
            return interaction.reply({ content: 'Für diesen Server wurde noch kein Roleplay-Regelwerk hinterlegt.', ephemeral: true });
          }
          return interaction.reply({
            embeds: [factionEmbed(guildId, 'Roleplay-Regelwerk', rules)],
            ephemeral: true
          });
        }

        if (interaction.commandName === 'fraktion') {
          const action = interaction.options.getSubcommand();

          if (['create', 'delete', 'member-add', 'member-remove'].includes(action) && !canManage(interaction)) {
            return interaction.reply({ content: 'Du benötigst „Server verwalten“, um Fraktionen oder Mitglieder zu verwalten.', ephemeral: true });
          }

          if (action === 'create') {
            const name = interaction.options.getString('name', true).trim();
            const leader = interaction.options.getUser('leitung', true);
            const description = interaction.options.getString('beschreibung') || 'Keine Beschreibung hinterlegt.';
            const role = interaction.options.getRole('rolle');
            let roleId = null;

            if (role) {
              const botMember = await interaction.guild.members.fetchMe();
              if (!safeFactionRole(role, botMember)) {
                return interaction.reply({ content: 'Die Fraktionsrolle muss unter der höchsten Bot-Rolle liegen und darf keine Administratorrechte besitzen.', ephemeral: true });
              }
              roleId = role.id;
            }
            const leaderMember = await interaction.guild.members.fetch(leader.id).catch(() => null);
            if (!leaderMember) {
              return interaction.reply({ content: 'Die Fraktionsleitung muss Mitglied dieses Servers sein.', ephemeral: true });
            }

            try {
              const created = db.prepare(`
                INSERT INTO rp_factions (guild_id, name, role_id, leader_id, description, created_at)
                VALUES (?, ?, ?, ?, ?, ?)
              `).run(guildId, name, roleId, leader.id, description, new Date().toISOString());
              const factionId = Number(created.lastInsertRowid);
              const alreadyHadRole = Boolean(role && leaderMember.roles.cache.has(role.id));
              try {
                db.prepare(`
                  INSERT INTO rp_faction_members (guild_id, faction_id, user_id, rank_name, joined_at)
                  VALUES (?, ?, ?, 'Leitung', ?)
                `).run(guildId, factionId, leader.id, new Date().toISOString());

                if (role && !alreadyHadRole) {
                  await leaderMember.roles.add(role, `NAVARO: Fraktionsleitung für ${name}`);
                }
              } catch (error) {
                db.prepare('DELETE FROM rp_faction_members WHERE guild_id = ? AND faction_id = ?').run(guildId, factionId);
                db.prepare('DELETE FROM rp_factions WHERE guild_id = ? AND id = ?').run(guildId, factionId);
                if (role && !alreadyHadRole && leaderMember.roles.cache.has(role.id)) {
                  await leaderMember.roles.remove(role, 'NAVARO: Fraktionserstellung zurückgerollt').catch(() => {});
                }
                throw error;
              }

              return interaction.reply({
                content: `Fraktion **${name}** wurde erstellt. ID: #${factionId}. Leitung: <@${leader.id}>.`,
                ephemeral: true
              });
            } catch (error) {
              if (String(error.message).includes('UNIQUE constraint failed')) {
                return interaction.reply({ content: 'Eine Fraktion mit diesem Namen existiert bereits.', ephemeral: true });
              }
              throw error;
            }
          }

          if (action === 'delete') {
            const id = interaction.options.getInteger('id', true);
            const faction = await fetchFaction(guildId, id);
            if (!faction) return interaction.reply({ content: 'Diese Fraktion wurde nicht gefunden.', ephemeral: true });
            db.prepare('DELETE FROM rp_faction_members WHERE guild_id = ? AND faction_id = ?').run(guildId, id);
            db.prepare('UPDATE rp_duty_sessions SET ended_at = ?, duration_seconds = CAST((julianday(?) - julianday(started_at)) * 86400 AS INTEGER) WHERE guild_id = ? AND faction_id = ? AND ended_at IS NULL')
              .run(new Date().toISOString(), new Date().toISOString(), guildId, id);
            db.prepare('DELETE FROM rp_factions WHERE guild_id = ? AND id = ?').run(guildId, id);
            return interaction.reply({ content: `Fraktion **${faction.name}** (#${id}) wurde aus der Verwaltung entfernt. Die Discord-Rolle selbst bleibt bestehen.`, ephemeral: true });
          }

          if (action === 'list') {
            const rows = db.prepare('SELECT id, name, leader_id, role_id FROM rp_factions WHERE guild_id = ? ORDER BY name COLLATE NOCASE')
              .all(guildId);
            const description = rows.length
              ? rows.map((row) => `**#${row.id} · ${row.name}**\nLeitung: <@${row.leader_id}>${row.role_id ? ` · Rolle: <@&${row.role_id}>` : ''}`).join('\n\n')
              : 'Es wurden noch keine Fraktionen angelegt.';
            return interaction.reply({ embeds: [factionEmbed(guildId, 'Fraktionsübersicht', description)], ephemeral: true });
          }

          const factionId = interaction.options.getInteger('id', true);
          const faction = await fetchFaction(guildId, factionId);
          if (!faction) return interaction.reply({ content: 'Diese Fraktion wurde nicht gefunden.', ephemeral: true });

          if (action === 'info') {
            const count = db.prepare('SELECT COUNT(*) AS count FROM rp_faction_members WHERE guild_id = ? AND faction_id = ?')
              .get(guildId, factionId).count;
            return interaction.reply({
              embeds: [factionEmbed(guildId, `Fraktion · ${faction.name}`, faction.description, [
                { name: 'ID', value: `#${faction.id}`, inline: true },
                { name: 'Leitung', value: `<@${faction.leader_id}>`, inline: true },
                { name: 'Mitglieder', value: String(count), inline: true },
                ...(faction.role_id ? [{ name: 'Rolle', value: `<@&${faction.role_id}>`, inline: true }] : [])
              ])],
              ephemeral: true
            });
          }

          if (action === 'members') {
            const rows = db.prepare('SELECT user_id, rank_name, joined_at FROM rp_faction_members WHERE guild_id = ? AND faction_id = ? ORDER BY rank_name, joined_at')
              .all(guildId, factionId);
            const description = rows.length
              ? rows.slice(0, 40).map((row) => `<@${row.user_id}> · **${row.rank_name}** · seit <t:${Math.floor(new Date(row.joined_at).getTime() / 1000)}:d>`).join('\n')
              : 'Diese Fraktion hat noch keine Mitglieder.';
            return interaction.reply({ embeds: [factionEmbed(guildId, `Mitglieder · ${faction.name}`, description)], ephemeral: true });
          }

          if (action === 'member-add') {
            const user = interaction.options.getUser('nutzer', true);
            const rank = interaction.options.getString('rang') || 'Mitglied';
            const member = await interaction.guild.members.fetch(user.id).catch(() => null);
            if (!member) return interaction.reply({ content: 'Dieses Mitglied befindet sich nicht auf dem Server.', ephemeral: true });

            let assignedRole = null;
            const alreadyHadRole = Boolean(faction.role_id && member.roles.cache.has(faction.role_id));
            if (faction.role_id) {
              assignedRole = await interaction.guild.roles.fetch(faction.role_id).catch(() => null);
              const botMember = await interaction.guild.members.fetchMe();
              if (!assignedRole || !safeFactionRole(assignedRole, botMember)) {
                return interaction.reply({ content: 'Die Fraktionsrolle ist nicht mehr verfügbar oder kann nicht vergeben werden.', ephemeral: true });
              }
              if (!alreadyHadRole) await member.roles.add(assignedRole, `NAVARO: Aufnahme in ${faction.name}`);
            }
            try {
              db.prepare(`
                INSERT INTO rp_faction_members (guild_id, faction_id, user_id, rank_name, joined_at)
                VALUES (?, ?, ?, ?, ?)
                ON CONFLICT(guild_id, faction_id, user_id) DO UPDATE SET rank_name = excluded.rank_name
              `).run(guildId, factionId, user.id, rank, new Date().toISOString());
            } catch (error) {
              if (assignedRole && !alreadyHadRole) {
                await member.roles.remove(assignedRole, 'NAVARO: Fraktionsaufnahme zurückgerollt').catch(() => {});
              }
              throw error;
            }
            return interaction.reply({ content: `<@${user.id}> wurde als **${rank}** zu **${faction.name}** hinzugefügt.`, ephemeral: true });
          }

          if (action === 'member-remove') {
            const user = interaction.options.getUser('nutzer', true);
            const membership = db.prepare('SELECT user_id FROM rp_faction_members WHERE guild_id = ? AND faction_id = ? AND user_id = ?')
              .get(guildId, factionId, user.id);
            if (!membership) return interaction.reply({ content: 'Dieses Mitglied gehört nicht zu dieser Fraktion.', ephemeral: true });
            if (faction.role_id) {
              const member = await interaction.guild.members.fetch(user.id).catch(() => null);
              const role = await interaction.guild.roles.fetch(faction.role_id).catch(() => null);
              if (member && role && member.roles.cache.has(role.id)) {
                await member.roles.remove(role, `NAVARO: Austritt aus ${faction.name}`);
              }
            }
            db.prepare('DELETE FROM rp_faction_members WHERE guild_id = ? AND faction_id = ? AND user_id = ?')
              .run(guildId, factionId, user.id);
            return interaction.reply({ content: `<@${user.id}> wurde aus **${faction.name}** entfernt.`, ephemeral: true });
          }
        }

        if (interaction.commandName === 'dienst') {
          const action = interaction.options.getSubcommand();
          if (action === 'start') {
            const active = db.prepare('SELECT id FROM rp_duty_sessions WHERE guild_id = ? AND user_id = ? AND ended_at IS NULL')
              .get(guildId, interaction.user.id);
            if (active) return interaction.reply({ content: 'Du bist bereits im Dienst. Beende zuerst deine laufende Dienstzeit mit /dienst stop.', ephemeral: true });

            let factionId = interaction.options.getInteger('fraktion');
            if (factionId) {
              const membership = db.prepare('SELECT faction_id FROM rp_faction_members WHERE guild_id = ? AND faction_id = ? AND user_id = ?')
                .get(guildId, factionId, interaction.user.id);
              if (!membership) return interaction.reply({ content: 'Du bist kein Mitglied dieser Fraktion.', ephemeral: true });
            } else {
              const memberships = db.prepare('SELECT faction_id FROM rp_faction_members WHERE guild_id = ? AND user_id = ?')
                .all(guildId, interaction.user.id);
              if (memberships.length !== 1) {
                return interaction.reply({ content: memberships.length
                  ? 'Du bist in mehreren Fraktionen. Gib die Fraktions-ID mit an.'
                  : 'Du bist keiner Fraktion zugeordnet.',
                  ephemeral: true
                });
              }
              factionId = memberships[0].faction_id;
            }

            const faction = await fetchFaction(guildId, factionId);
            if (!faction) return interaction.reply({ content: 'Diese Fraktion wurde nicht gefunden.', ephemeral: true });
            const startedAt = new Date().toISOString();
            db.prepare('INSERT INTO rp_duty_sessions (guild_id, user_id, faction_id, started_at) VALUES (?, ?, ?, ?)')
              .run(guildId, interaction.user.id, factionId, startedAt);
            return interaction.reply({ content: `Du bist jetzt für **${faction.name}** im Dienst. Start: <t:${Math.floor(new Date(startedAt).getTime() / 1000)}:T>.`, ephemeral: true });
          }

          if (action === 'stop') {
            const active = db.prepare('SELECT * FROM rp_duty_sessions WHERE guild_id = ? AND user_id = ? AND ended_at IS NULL ORDER BY id DESC LIMIT 1')
              .get(guildId, interaction.user.id);
            if (!active) return interaction.reply({ content: 'Du hast aktuell keine laufende Dienstzeit.', ephemeral: true });
            const endedAt = new Date();
            const seconds = Math.max(0, Math.floor((endedAt.getTime() - new Date(active.started_at).getTime()) / 1000));
            db.prepare('UPDATE rp_duty_sessions SET ended_at = ?, duration_seconds = ? WHERE id = ? AND ended_at IS NULL')
              .run(endedAt.toISOString(), seconds, active.id);
            const faction = await fetchFaction(guildId, active.faction_id);
            return interaction.reply({
              content: `Dein Dienst für **${faction?.name || 'Fraktion'}** wurde beendet. Dauer: **${formatDuration(seconds)}**.`,
              ephemeral: true
            });
          }

          const rows = db.prepare(`
            SELECT d.user_id, d.faction_id, d.started_at, f.name AS faction_name
            FROM rp_duty_sessions d
            LEFT JOIN rp_factions f ON f.guild_id = d.guild_id AND f.id = d.faction_id
            WHERE d.guild_id = ? AND d.ended_at IS NULL
            ORDER BY d.started_at ASC LIMIT 25
          `).all(guildId);
          const description = rows.length
            ? rows.map((row) => `<@${row.user_id}> · **${row.faction_name || 'Fraktion entfernt'}** · seit <t:${Math.floor(new Date(row.started_at).getTime() / 1000)}:R>`).join('\n')
            : 'Aktuell ist niemand im Dienst.';
          return interaction.reply({ embeds: [factionEmbed(guildId, 'Aktueller Dienststatus', description)], ephemeral: true });
        }

        if (interaction.commandName === 'dienst-top') {
          const rows = db.prepare(`
            SELECT user_id, SUM(duration_seconds) AS total_seconds
            FROM rp_duty_sessions
            WHERE guild_id = ? AND ended_at IS NOT NULL
            GROUP BY user_id
            ORDER BY total_seconds DESC
            LIMIT 10
          `).all(guildId);
          const description = rows.length
            ? rows.map((row, index) => `**${index + 1}.** <@${row.user_id}> · ${formatDuration(row.total_seconds)}`).join('\n')
            : 'Es wurden noch keine Dienstzeiten abgeschlossen.';
          return interaction.reply({ embeds: [factionEmbed(guildId, 'Dienst-Rangliste', description)], ephemeral: true });
        }
      } catch (error) {
        console.error('[NAVARO] Roleplay module error:', error);
        const message = 'Die Fraktions- oder Dienstaktion ist fehlgeschlagen. Prüfe Rollen, Rechte und Fraktionsdaten.';
        if (interaction.isRepliable()) {
          if (interaction.deferred) await interaction.editReply({ content: message }).catch(() => {});
          else if (!interaction.replied) await interaction.reply({ content: message, ephemeral: true }).catch(() => {});
        }
      }
    });
  }
};
