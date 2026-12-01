import 'dotenv/config';
import { Client, GatewayIntentBits, Partials, ActivityType } from 'discord.js';
import { loadModules } from './src/core/ModuleManager.js';
import { registerCommands } from './src/core/CommandManager.js';
import { applyStartupAvatar } from './src/core/Branding.js';
import { initializeDatabase, upsertGuild } from './src/core/Database.js';

const required = ['BOT_TOKEN', 'BOT_CLIENT_ID', 'BOT_OWNER_ID'];
const missing = required.filter((key) => !process.env[key]);
if (missing.length) {
  throw new Error(`Missing required environment variables: ${missing.join(', ')}`);
}

initializeDatabase();

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMembers,
    GatewayIntentBits.GuildVoiceStates,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.DirectMessages,
    GatewayIntentBits.MessageContent
  ],
  partials: [
    Partials.GuildMember,
    Partials.Message,
    Partials.Channel
  ]
});

client.once('ready', async () => {
  try {
    console.log(`[NAVARO] Logged in as ${client.user.tag}`);

    // Re-register every currently joined server after restarts without resetting saved settings.
    for (const guild of client.guilds.cache.values()) {
      upsertGuild(guild.id, guild.name);
    }

    await applyStartupAvatar(client);

    const activityTypes = {
      Playing: ActivityType.Playing,
      Watching: ActivityType.Watching,
      Listening: ActivityType.Listening,
      Competing: ActivityType.Competing
    };
    client.user.setPresence({
      activities: [{
        name: process.env.BOT_STATUS || 'NAVARO Studios | /help',
        type: activityTypes[process.env.BOT_STATUS_TYPE] ?? ActivityType.Watching
      }],
      status: 'online'
    });

    await loadModules(client);
    await registerCommands(client);
    console.log('[NAVARO] Startup completed.');
  } catch (error) {
    console.error('[NAVARO] Startup failed:', error);
    process.exitCode = 1;
  }
});

client.on('guildCreate', async (guild) => {
  const { logGuildJoin } = await import('./src/core/GuildRegistry.js');
  await logGuildJoin(client, guild);
});

client.on('guildDelete', async (guild) => {
  const { logGuildLeave } = await import('./src/core/GuildRegistry.js');
  await logGuildLeave(client, guild);
});

client.on('interactionCreate', async (interaction) => {
  if (!interaction.isChatInputCommand() && !interaction.isStringSelectMenu()) return;
  const { handleCommand } = await import('./src/core/CommandManager.js');
  await handleCommand(client, interaction);
});

client.on('error', (error) => console.error('[NAVARO] Discord client error:', error));
process.on('unhandledRejection', (error) => console.error('[NAVARO] Unhandled rejection:', error));

await client.login(process.env.BOT_TOKEN);
