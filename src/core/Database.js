import Database from 'better-sqlite3';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

const path = process.env.DATABASE_PATH || './data/navaro.sqlite';
mkdirSync(dirname(path), { recursive: true });

export const db = new Database(path);

export function initializeDatabase() {
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  db.exec(`
    CREATE TABLE IF NOT EXISTS guilds (
      guild_id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      joined_at TEXT NOT NULL,
      locked INTEGER NOT NULL DEFAULT 0,
      modules TEXT NOT NULL DEFAULT '[]',
      settings TEXT NOT NULL DEFAULT '{}'
    );

    CREATE TABLE IF NOT EXISTS module_settings (
      guild_id TEXT NOT NULL,
      module_id TEXT NOT NULL,
      enabled INTEGER NOT NULL DEFAULT 0,
      settings TEXT NOT NULL DEFAULT '{}',
      PRIMARY KEY (guild_id, module_id)
    );

    CREATE TABLE IF NOT EXISTS tickets (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      guild_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      channel_id TEXT NOT NULL UNIQUE,
      reason TEXT NOT NULL,
      status TEXT NOT NULL CHECK(status IN ('open', 'closed')),
      created_at TEXT NOT NULL,
      closed_at TEXT
    );

    CREATE INDEX IF NOT EXISTS idx_tickets_guild_user_status
      ON tickets(guild_id, user_id, status);

    CREATE TABLE IF NOT EXISTS ticket_feedback (
      guild_id TEXT NOT NULL,
      channel_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      rating INTEGER NOT NULL CHECK(rating BETWEEN 1 AND 5),
      created_at TEXT NOT NULL,
      PRIMARY KEY (guild_id, channel_id)
    );

    CREATE TABLE IF NOT EXISTS moderation_cases (
      case_id INTEGER PRIMARY KEY AUTOINCREMENT,
      guild_id TEXT NOT NULL,
      target_id TEXT NOT NULL,
      moderator_id TEXT NOT NULL,
      action TEXT NOT NULL,
      reason TEXT NOT NULL,
      duration_ms INTEGER,
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_moderation_guild_target
      ON moderation_cases(guild_id, target_id, case_id DESC);

    CREATE INDEX IF NOT EXISTS idx_moderation_guild_created
      ON moderation_cases(guild_id, created_at DESC);

    CREATE TABLE IF NOT EXISTS suggestions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      guild_id TEXT NOT NULL,
      author_id TEXT NOT NULL,
      channel_id TEXT NOT NULL,
      message_id TEXT,
      thread_id TEXT,
      content TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_suggestions_guild_status
      ON suggestions(guild_id, status, id DESC);

    CREATE TABLE IF NOT EXISTS bug_reports (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      guild_id TEXT NOT NULL,
      author_id TEXT NOT NULL,
      channel_id TEXT NOT NULL,
      message_id TEXT,
      thread_id TEXT,
      content TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'new',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_bug_reports_guild_status
      ON bug_reports(guild_id, status, id DESC);

    CREATE TABLE IF NOT EXISTS faq_entries (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      guild_id TEXT NOT NULL,
      category TEXT NOT NULL DEFAULT 'Allgemein',
      question TEXT NOT NULL,
      answer TEXT NOT NULL,
      created_by TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_faq_guild_category
      ON faq_entries(guild_id, category, id DESC);

    CREATE TABLE IF NOT EXISTS applications (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      guild_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      application_type TEXT NOT NULL,
      answers TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending',
      decided_by TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_applications_guild_status
      ON applications(guild_id, status, id DESC);

    CREATE TABLE IF NOT EXISTS support_requests (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      guild_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      request_type TEXT NOT NULL CHECK(request_type IN ('text', 'voice')),
      channel_id TEXT,
      status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open', 'closed')),
      claimed_by TEXT,
      created_at TEXT NOT NULL,
      closed_at TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_support_requests_guild_user_status
      ON support_requests(guild_id, user_id, status);

    CREATE TABLE IF NOT EXISTS polls (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      guild_id TEXT NOT NULL,
      channel_id TEXT NOT NULL,
      message_id TEXT NOT NULL UNIQUE,
      created_by TEXT NOT NULL,
      question TEXT NOT NULL,
      options TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open', 'closed')),
      ends_at TEXT,
      created_at TEXT NOT NULL,
      closed_at TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_polls_guild_status_ends
      ON polls(guild_id, status, ends_at);

    CREATE TABLE IF NOT EXISTS birthdays (
      guild_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      month INTEGER NOT NULL CHECK(month BETWEEN 1 AND 12),
      day INTEGER NOT NULL CHECK(day BETWEEN 1 AND 31),
      last_year INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      PRIMARY KEY (guild_id, user_id)
    );

    CREATE TABLE IF NOT EXISTS application_sessions (
      user_id TEXT PRIMARY KEY,
      guild_id TEXT NOT NULL,
      application_type TEXT NOT NULL,
      answers TEXT NOT NULL DEFAULT '[]',
      current_question INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS economy_accounts (
      guild_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      balance INTEGER NOT NULL DEFAULT 0 CHECK(balance >= 0),
      last_daily TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      PRIMARY KEY (guild_id, user_id)
    );

    CREATE TABLE IF NOT EXISTS economy_shop_items (
      guild_id TEXT NOT NULL,
      item_id TEXT NOT NULL,
      name TEXT NOT NULL,
      description TEXT NOT NULL,
      cost INTEGER NOT NULL CHECK(cost > 0),
      role_id TEXT,
      created_at TEXT NOT NULL,
      PRIMARY KEY (guild_id, item_id)
    );

    CREATE TABLE IF NOT EXISTS economy_inventory (
      guild_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      item_id TEXT NOT NULL,
      quantity INTEGER NOT NULL DEFAULT 0 CHECK(quantity >= 0),
      updated_at TEXT NOT NULL,
      PRIMARY KEY (guild_id, user_id, item_id)
    );

    CREATE TABLE IF NOT EXISTS economy_transactions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      guild_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      action TEXT NOT NULL,
      amount INTEGER NOT NULL,
      item_id TEXT,
      actor_id TEXT,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_economy_transactions_guild_user
      ON economy_transactions(guild_id, user_id, id DESC);

    CREATE TABLE IF NOT EXISTS member_stats (
      guild_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      total_xp INTEGER NOT NULL DEFAULT 0 CHECK(total_xp >= 0),
      level INTEGER NOT NULL DEFAULT 0 CHECK(level >= 0),
      messages INTEGER NOT NULL DEFAULT 0 CHECK(messages >= 0),
      last_xp_at TEXT,
      updated_at TEXT NOT NULL,
      PRIMARY KEY (guild_id, user_id)
    );
    CREATE INDEX IF NOT EXISTS idx_member_stats_leaderboard
      ON member_stats(guild_id, total_xp DESC);

    CREATE TABLE IF NOT EXISTS rp_factions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      guild_id TEXT NOT NULL,
      name TEXT NOT NULL,
      role_id TEXT,
      leader_id TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      UNIQUE (guild_id, name)
    );
    CREATE INDEX IF NOT EXISTS idx_rp_factions_guild
      ON rp_factions(guild_id, name);

    CREATE TABLE IF NOT EXISTS rp_faction_members (
      guild_id TEXT NOT NULL,
      faction_id INTEGER NOT NULL,
      user_id TEXT NOT NULL,
      rank_name TEXT NOT NULL DEFAULT 'Mitglied',
      joined_at TEXT NOT NULL,
      PRIMARY KEY (guild_id, faction_id, user_id)
    );
    CREATE INDEX IF NOT EXISTS idx_rp_faction_members_user
      ON rp_faction_members(guild_id, user_id);

    CREATE TABLE IF NOT EXISTS rp_duty_sessions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      guild_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      faction_id INTEGER NOT NULL,
      started_at TEXT NOT NULL,
      ended_at TEXT,
      duration_seconds INTEGER NOT NULL DEFAULT 0
    );
    CREATE INDEX IF NOT EXISTS idx_rp_duty_sessions_open
      ON rp_duty_sessions(guild_id, user_id, ended_at);
    CREATE INDEX IF NOT EXISTS idx_rp_duty_sessions_leaderboard
      ON rp_duty_sessions(guild_id, duration_seconds DESC);

  `);

  // Additive migration: preserve existing ticket records while enabling claims.
  const ticketColumns = db.prepare('PRAGMA table_info(tickets)').all().map((column) => column.name);
  if (!ticketColumns.includes('claimed_by')) {
    db.exec('ALTER TABLE tickets ADD COLUMN claimed_by TEXT');
  }
}

export function getGuild(guildId) {
  return db.prepare('SELECT * FROM guilds WHERE guild_id = ?').get(guildId);
}

export function upsertGuild(guildId, name) {
  db.prepare(`
    INSERT INTO guilds (guild_id, name, joined_at)
    VALUES (?, ?, ?)
    ON CONFLICT(guild_id) DO UPDATE SET name = excluded.name
  `).run(guildId, name, new Date().toISOString());
}
