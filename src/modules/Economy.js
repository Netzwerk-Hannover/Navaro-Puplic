import {
  SlashCommandBuilder,
  PermissionFlagsBits,
  EmbedBuilder
} from 'discord.js';
import { db, getGuild } from '../core/Database.js';
import { isModuleEnabled } from '../core/ModuleManager.js';
import { createGuildEmbed } from '../core/Embed.js';

const balanceCommand = new SlashCommandBuilder()
  .setName('balance')
  .setDescription('Zeigt dein Guthaben oder das eines Mitglieds')
  .addUserOption((option) => option.setName('nutzer').setDescription('Optionales Mitglied').setRequired(false));

const dailyCommand = new SlashCommandBuilder()
  .setName('daily')
  .setDescription('Fordert deine tägliche Belohnung an');

const inventoryCommand = new SlashCommandBuilder()
  .setName('inventory')
  .setDescription('Zeigt dein Inventar');

const leaderboardCommand = new SlashCommandBuilder()
  .setName('coins-top')
  .setDescription('Zeigt die reichsten Mitglieder dieses Servers');

const shopCommand = new SlashCommandBuilder()
  .setName('shop')
  .setDescription('Verwaltet den serverinternen Shop')
  .addSubcommand((subcommand) => subcommand
    .setName('list')
    .setDescription('Zeigt alle Shop-Artikel'))
  .addSubcommand((subcommand) => subcommand
    .setName('add')
    .setDescription('Fügt einen Shop-Artikel hinzu')
    .addStringOption((option) => option.setName('id').setDescription('Eindeutige Artikel-ID, z. B. vip-rolle').setMaxLength(32).setRequired(true))
    .addStringOption((option) => option.setName('name').setDescription('Artikelname').setMaxLength(80).setRequired(true))
    .addStringOption((option) => option.setName('beschreibung').setDescription('Artikelbeschreibung').setMaxLength(300).setRequired(true))
    .addIntegerOption((option) => option.setName('preis').setDescription('Preis in Server-Coins').setMinValue(1).setMaxValue(100000000).setRequired(true))
    .addRoleOption((option) => option.setName('rolle').setDescription('Optionale Rolle, die beim Kauf vergeben wird').setRequired(false)))
  .addSubcommand((subcommand) => subcommand
    .setName('remove')
    .setDescription('Entfernt einen Artikel')
    .addStringOption((option) => option.setName('id').setDescription('Artikel-ID').setMaxLength(32).setRequired(true)))
  .addSubcommand((subcommand) => subcommand
    .setName('buy')
    .setDescription('Kauft einen Artikel')
    .addStringOption((option) => option.setName('id').setDescription('Artikel-ID').setMaxLength(32).setRequired(true)));

const adminCommand = new SlashCommandBuilder()
  .setName('coins-admin')
  .setDescription('Verwaltet Server-Coins')
  .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
  .addSubcommand((subcommand) => subcommand
    .setName('add')
    .setDescription('Gibt einem Mitglied Coins')
    .addUserOption((option) => option.setName('nutzer').setDescription('Empfänger').setRequired(true))
    .addIntegerOption((option) => option.setName('betrag').setDescription('Anzahl Coins').setMinValue(1).setMaxValue(100000000).setRequired(true)))
  .addSubcommand((subcommand) => subcommand
    .setName('remove')
    .setDescription('Zieht einem Mitglied Coins ab')
    .addUserOption((option) => option.setName('nutzer').setDescription('Mitglied').setRequired(true))
    .addIntegerOption((option) => option.setName('betrag').setDescription('Anzahl Coins').setMinValue(1).setMaxValue(100000000).setRequired(true)));

const configCommand = new SlashCommandBuilder()
  .setName('economy-config')
  .setDescription('Legt die tägliche Coin-Belohnung fest')
  .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
  .addIntegerOption((option) => option
    .setName('daily')
    .setDescription('Belohnung für /daily (Standard: 100)')
    .setMinValue(1)
    .setMaxValue(100000)
    .setRequired(true));

function readSettings(guildId) {
  try {
    return JSON.parse(getGuild(guildId)?.settings || '{}');
  } catch {
    return {};
  }
}

function ensureAccount(guildId, userId) {
  const now = new Date().toISOString();
  db.prepare(`
    INSERT INTO economy_accounts (guild_id, user_id, balance, created_at, updated_at)
    VALUES (?, ?, 0, ?, ?)
    ON CONFLICT(guild_id, user_id) DO NOTHING
  `).run(guildId, userId, now, now);
  return db.prepare('SELECT * FROM economy_accounts WHERE guild_id = ? AND user_id = ?')
    .get(guildId, userId);
}

function safeShopRole(role, botMember) {
  const restricted = [
    PermissionFlagsBits.Administrator,
    PermissionFlagsBits.ManageGuild,
    PermissionFlagsBits.ManageRoles,
    PermissionFlagsBits.ManageChannels,
    PermissionFlagsBits.KickMembers,
    PermissionFlagsBits.BanMembers,
    PermissionFlagsBits.ModerateMembers,
    PermissionFlagsBits.ManageWebhooks
  ];
  return Boolean(role && role.id !== role.guild.id && !role.managed
    && role.position < botMember.roles.highest.position
    && !role.permissions.any(restricted));
}

function coinsEmbed(guildId, title, description, fields = []) {
  return createGuildEmbed(guildId, { title, description, fields });
}

const purchaseLocks = new Set();

export default {
  id: 'economy',
  name: 'Währung & Shop',
  description: 'Servergetrennte Coins, Daily-Belohnungen, Shop, kaufbare Rollen, Inventar und Rangliste',
  commands: [
    balanceCommand.toJSON(),
    dailyCommand.toJSON(),
    inventoryCommand.toJSON(),
    leaderboardCommand.toJSON(),
    shopCommand.toJSON(),
    adminCommand.toJSON(),
    configCommand.toJSON()
  ],

  async setup(client) {
    client.on('interactionCreate', async (interaction) => {
      const handled = [
        'balance', 'daily', 'inventory', 'coins-top',
        'shop', 'coins-admin', 'economy-config'
      ];
      if (!interaction.isChatInputCommand() || !handled.includes(interaction.commandName)) return;
      if (!interaction.inGuild()) {
        return interaction.reply({ content: 'Die Wirtschaft ist nur innerhalb eines Servers verfügbar.', ephemeral: true });
      }
      if (!isModuleEnabled(interaction.guildId, 'economy')) {
        return interaction.reply({ content: 'Aktiviere zuerst das Wirtschaftsmodul über /setup.', ephemeral: true });
      }

      try {
        const guildId = interaction.guildId;
        const now = new Date();

        if (interaction.commandName === 'economy-config') {
          if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
            return interaction.reply({ content: 'Du benötigst „Server verwalten“.', ephemeral: true });
          }
          const reward = interaction.options.getInteger('daily', true);
          const settings = readSettings(guildId);
          settings.economyDailyReward = reward;
          db.prepare('UPDATE guilds SET settings = ? WHERE guild_id = ?')
            .run(JSON.stringify(settings), guildId);
          return interaction.reply({ content: `Die tägliche Belohnung beträgt jetzt ${reward} Coins.`, ephemeral: true });
        }

        if (interaction.commandName === 'balance') {
          const target = interaction.options.getUser('nutzer') || interaction.user;
          if (target.id !== interaction.user.id
            && !interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
            return interaction.reply({ content: 'Du darfst nur dein eigenes Guthaben ansehen.', ephemeral: true });
          }
          const account = ensureAccount(guildId, target.id);
          const embed = coinsEmbed(guildId, 'Kontostand', `Mitglied: <@${target.id}>\nGuthaben: **${account.balance.toLocaleString('de-DE')} Coins**`);
          return interaction.reply({ embeds: [embed], ephemeral: true });
        }

        if (interaction.commandName === 'daily') {
          const account = ensureAccount(guildId, interaction.user.id);
          const reward = readSettings(guildId).economyDailyReward || 100;
          const cooldownMs = 20 * 60 * 60 * 1000;
          const lastClaim = account.last_daily ? new Date(account.last_daily).getTime() : 0;
          if (lastClaim && now.getTime() - lastClaim < cooldownMs) {
            const nextAt = Math.floor((lastClaim + cooldownMs) / 1000);
            return interaction.reply({ content: `Du hast deine tägliche Belohnung bereits abgeholt. Die nächste gibt es <t:${nextAt}:R>.`, ephemeral: true });
          }

          const changed = db.prepare(`
            UPDATE economy_accounts
            SET balance = balance + ?, last_daily = ?, updated_at = ?
            WHERE guild_id = ? AND user_id = ?
              AND (last_daily IS NULL OR last_daily <= ?)
          `).run(reward, now.toISOString(), now.toISOString(), guildId, interaction.user.id, new Date(now.getTime() - cooldownMs).toISOString());

          if (!changed.changes) {
            return interaction.reply({ content: 'Deine tägliche Belohnung wurde gerade bereits abgeholt. Versuche es später erneut.', ephemeral: true });
          }
          db.prepare('INSERT INTO economy_transactions (guild_id, user_id, action, amount, created_at) VALUES (?, ?, ?, ?, ?)')
            .run(guildId, interaction.user.id, 'daily', reward, now.toISOString());
          const updated = ensureAccount(guildId, interaction.user.id);
          return interaction.reply({
            embeds: [coinsEmbed(guildId, 'Daily-Belohnung', `Du erhältst **${reward} Coins**.\nNeuer Kontostand: **${updated.balance.toLocaleString('de-DE')} Coins**.`)],
            ephemeral: true
          });
        }

        if (interaction.commandName === 'coins-top') {
          const rows = db.prepare('SELECT user_id, balance FROM economy_accounts WHERE guild_id = ? ORDER BY balance DESC, user_id ASC LIMIT 10')
            .all(guildId);
          const description = rows.length
            ? rows.map((row, index) => `**${index + 1}.** <@${row.user_id}> · ${row.balance.toLocaleString('de-DE')} Coins`).join('\n')
            : 'Noch keine Kontostände vorhanden.';
          return interaction.reply({ embeds: [coinsEmbed(guildId, 'Coin-Rangliste', description)], ephemeral: true });
        }

        if (interaction.commandName === 'inventory') {
          ensureAccount(guildId, interaction.user.id);
          const rows = db.prepare(`
            SELECT i.item_id, i.quantity, s.name
            FROM economy_inventory i
            LEFT JOIN economy_shop_items s
              ON s.guild_id = i.guild_id AND s.item_id = i.item_id
            WHERE i.guild_id = ? AND i.user_id = ? AND i.quantity > 0
            ORDER BY s.name, i.item_id
          `).all(guildId, interaction.user.id);
          const description = rows.length
            ? rows.map((row) => `**${row.name || row.item_id}** · ${row.quantity}x`).join('\n')
            : 'Dein Inventar ist noch leer.';
          return interaction.reply({ embeds: [coinsEmbed(guildId, 'Inventar', description)], ephemeral: true });
        }

        if (interaction.commandName === 'coins-admin') {
          if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
            return interaction.reply({ content: 'Du benötigst „Server verwalten“.', ephemeral: true });
          }
          const action = interaction.options.getSubcommand();
          const target = interaction.options.getUser('nutzer', true);
          const amount = interaction.options.getInteger('betrag', true);
          ensureAccount(guildId, target.id);

          let changed;
          if (action === 'add') {
            changed = db.prepare('UPDATE economy_accounts SET balance = balance + ?, updated_at = ? WHERE guild_id = ? AND user_id = ?')
              .run(amount, now.toISOString(), guildId, target.id);
          } else {
            changed = db.prepare('UPDATE economy_accounts SET balance = balance - ?, updated_at = ? WHERE guild_id = ? AND user_id = ? AND balance >= ?')
              .run(amount, now.toISOString(), guildId, target.id, amount);
          }
          if (!changed.changes) {
            return interaction.reply({ content: 'Das Mitglied hat nicht genügend Coins für diesen Abzug.', ephemeral: true });
          }
          db.prepare('INSERT INTO economy_transactions (guild_id, user_id, action, amount, actor_id, created_at) VALUES (?, ?, ?, ?, ?, ?)')
            .run(guildId, target.id, action === 'add' ? 'admin_add' : 'admin_remove', action === 'add' ? amount : -amount, interaction.user.id, now.toISOString());
          const account = ensureAccount(guildId, target.id);
          return interaction.reply({
            content: `${target.tag} hat jetzt ${account.balance.toLocaleString('de-DE')} Coins.`,
            ephemeral: true
          });
        }

        if (interaction.commandName === 'shop') {
          const subcommand = interaction.options.getSubcommand();

          if (subcommand === 'add') {
            if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
              return interaction.reply({ content: 'Du benötigst „Server verwalten“, um Artikel anzulegen.', ephemeral: true });
            }
            const itemId = interaction.options.getString('id', true).toLowerCase();
            if (!/^[a-z0-9_-]{1,32}$/.test(itemId)) {
              return interaction.reply({ content: 'Die Artikel-ID darf nur Kleinbuchstaben, Zahlen, Bindestriche und Unterstriche enthalten.', ephemeral: true });
            }

            const role = interaction.options.getRole('rolle');
            if (role) {
              const botMember = await interaction.guild.members.fetchMe();
              if (!safeShopRole(role, botMember)) {
                return interaction.reply({ content: 'Diese Rolle kann nicht im Shop verkauft werden: geschützte Berechtigungen, verwaltete Rollen oder falsche Rollen-Hierarchie.', ephemeral: true });
              }
            }

            const name = interaction.options.getString('name', true).trim();
            const description = interaction.options.getString('beschreibung', true).trim();
            const cost = interaction.options.getInteger('preis', true);
            db.prepare(`
              INSERT INTO economy_shop_items (guild_id, item_id, name, description, cost, role_id, created_at)
              VALUES (?, ?, ?, ?, ?, ?, ?)
              ON CONFLICT(guild_id, item_id) DO UPDATE SET
                name = excluded.name,
                description = excluded.description,
                cost = excluded.cost,
                role_id = excluded.role_id
            `).run(guildId, itemId, name, description, cost, role?.id || null, now.toISOString());
            return interaction.reply({ content: `Shop-Artikel **${name}** (${itemId}) wurde gespeichert.`, ephemeral: true });
          }

          if (subcommand === 'remove') {
            if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
              return interaction.reply({ content: 'Du benötigst „Server verwalten“, um Artikel zu entfernen.', ephemeral: true });
            }
            const itemId = interaction.options.getString('id', true).toLowerCase();
            const result = db.prepare('DELETE FROM economy_shop_items WHERE guild_id = ? AND item_id = ?')
              .run(guildId, itemId);
            return interaction.reply({
              content: result.changes ? `Shop-Artikel ${itemId} wurde entfernt. Bereits gekaufte Inventareinträge bleiben als Historie erhalten.` : 'Dieser Artikel wurde nicht gefunden.',
              ephemeral: true
            });
          }

          if (subcommand === 'list') {
            const items = db.prepare('SELECT item_id, name, description, cost, role_id FROM economy_shop_items WHERE guild_id = ? ORDER BY cost ASC LIMIT 25')
              .all(guildId);
            const fields = items.map((item) => ({
              name: `${item.name} · ${item.cost.toLocaleString('de-DE')} Coins`,
              value: `ID: ${item.item_id}\n${item.description}${item.role_id ? `\nRolle: <@&${item.role_id}>` : ''}`.slice(0, 1024),
              inline: false
            }));
            return interaction.reply({
              embeds: [coinsEmbed(guildId, 'Server-Shop', items.length ? 'Kaufe Artikel mit /shop buy id:<artikel-id>.' : 'Der Shop ist noch leer.', fields)],
              ephemeral: true
            });
          }

          if (subcommand === 'buy') {
            const itemId = interaction.options.getString('id', true).toLowerCase();
            const item = db.prepare('SELECT * FROM economy_shop_items WHERE guild_id = ? AND item_id = ?')
              .get(guildId, itemId);
            if (!item) return interaction.reply({ content: 'Dieser Shop-Artikel existiert nicht.', ephemeral: true });

            const purchaseKey = `${guildId}:${interaction.user.id}:${item.item_id}`;
            if (purchaseLocks.has(purchaseKey)) {
              return interaction.reply({ content: 'Dieser Kauf wird bereits verarbeitet. Bitte warte einen Moment.', ephemeral: true });
            }
            purchaseLocks.add(purchaseKey);

            try {
              const account = ensureAccount(guildId, interaction.user.id);
              if (account.balance < item.cost) {
                return interaction.reply({ content: `Du benötigst ${(item.cost - account.balance).toLocaleString('de-DE')} weitere Coins.`, ephemeral: true });
              }

              let role = null;
              if (item.role_id) {
                role = await interaction.guild.roles.fetch(item.role_id).catch(() => null);
                const botMember = await interaction.guild.members.fetchMe();
                if (!role || !safeShopRole(role, botMember)) {
                  return interaction.reply({ content: 'Die mit diesem Artikel verbundene Rolle ist nicht mehr verfügbar oder darf nicht vergeben werden. Informiere das Serverteam.', ephemeral: true });
                }
                const member = await interaction.guild.members.fetch(interaction.user.id);
                if (member.roles.cache.has(role.id)) {
                  return interaction.reply({ content: 'Du besitzt die Rolle aus diesem Artikel bereits.', ephemeral: true });
                }
                await member.roles.add(role, `NAVARO Shop-Kauf: ${item.item_id}`);
              }

              try {
                const purchase = db.transaction(() => {
                  const debit = db.prepare('UPDATE economy_accounts SET balance = balance - ?, updated_at = ? WHERE guild_id = ? AND user_id = ? AND balance >= ?')
                    .run(item.cost, now.toISOString(), guildId, interaction.user.id, item.cost);
                  if (!debit.changes) throw new Error('INSUFFICIENT_FUNDS');

                  db.prepare(`
                    INSERT INTO economy_inventory (guild_id, user_id, item_id, quantity, updated_at)
                    VALUES (?, ?, ?, 1, ?)
                    ON CONFLICT(guild_id, user_id, item_id) DO UPDATE SET
                      quantity = economy_inventory.quantity + 1,
                      updated_at = excluded.updated_at
                  `).run(guildId, interaction.user.id, item.item_id, now.toISOString());

                  db.prepare('INSERT INTO economy_transactions (guild_id, user_id, action, amount, item_id, created_at) VALUES (?, ?, ?, ?, ?, ?)')
                    .run(guildId, interaction.user.id, 'purchase', -item.cost, item.item_id, now.toISOString());
                });
                purchase.immediate();
              } catch (error) {
                if (role) {
                  const member = await interaction.guild.members.fetch(interaction.user.id).catch(() => null);
                  if (member) await member.roles.remove(role, 'NAVARO Shop-Kauf wurde zurückgerollt').catch(() => {});
                }
                if (error.message === 'INSUFFICIENT_FUNDS') {
                  return interaction.reply({ content: 'Dein Kontostand hat sich geändert. Du hast nicht mehr genügend Coins.', ephemeral: true });
                }
                throw error;
              }

              const updated = ensureAccount(guildId, interaction.user.id);
              return interaction.reply({
                content: `Du hast **${item.name}** für ${item.cost.toLocaleString('de-DE')} Coins gekauft. Neuer Kontostand: ${updated.balance.toLocaleString('de-DE')} Coins.`,
                ephemeral: true
              });
            } finally {
              purchaseLocks.delete(purchaseKey);
            }
          }
        }
      } catch (error) {
        console.error('[NAVARO] Economy module error:', error);
        const message = 'Die Wirtschaftsfunktion ist fehlgeschlagen. Prüfe Datenbank, Shop-Konfiguration und Rollenrechte.';
        if (interaction.isRepliable()) {
          if (interaction.deferred) await interaction.editReply({ content: message }).catch(() => {});
          else if (!interaction.replied) await interaction.reply({ content: message, ephemeral: true }).catch(() => {});
        }
      }
    });
  }
};
