import 'dotenv/config';
import { Client, GatewayIntentBits, Partials, ActivityType } from 'discord.js';
import { loadModules } from './src/core/ModuleManager.js';
import { registerCommands, handleCommand } from './src/core/CommandManager.js';
import { applyStartupAvatar } from './src/core/Branding.js';
import { initializeDatabase } from './src/core/Database.js';
import { logGuildJoin, logGuildLeave } from './src/core/GuildRegistry.js';
import { ensureSetupGuide } from './src/core/SetupGuide.js';

const required = ['BOT_TOKEN', 'BOT_CLIENT_ID', 'BOT_OWNER_ID'];
const missing = required.filter(key => !process.env[key]);
if (missing.length) throw new Error('Missing required environment variables: ' + missing.join(', '));

initializeDatabase();

let modulesReady = false;

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMembers,
    GatewayIntentBits.GuildVoiceStates,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent
  ],
  partials: [Partials.GuildMember, Partials.Message, Partials.Channel]
});

client.once('ready', async () => {
  console.log('[NAVARO] Logged in as ' + client.user.tag);
  await applyStartupAvatar(client);

  const types = {
    Playing: ActivityType.Playing,
    Watching: ActivityType.Watching,
    Listening: ActivityType.Listening,
    Competing: ActivityType.Competing
  };
  client.user.setPresence({
    activities: [{
      name: process.env.BOT_STATUS || 'NAVARO Studios | /help',
      type: types[process.env.BOT_STATUS_TYPE] ?? ActivityType.Watching
    }],
    status: 'online'
  });

  await loadModules(client);
  modulesReady = true;
  for (const guild of client.guilds.cache.values()) {
    await ensureSetupGuide(client, guild);
  }
  await registerCommands(client);
});

client.on('guildCreate', async guild => {
  await logGuildJoin(client, guild);
  if (modulesReady) await ensureSetupGuide(client, guild);
});

client.on('guildDelete', async guild => {
  await logGuildLeave(client, guild);
});

client.on('interactionCreate', async interaction => {
  const supported = interaction.isChatInputCommand()
    || interaction.isStringSelectMenu()
    || interaction.isRoleSelectMenu()
    || interaction.isChannelSelectMenu()
    || interaction.isButton()
    || interaction.isModalSubmit();
  if (!supported) return;
  await handleCommand(client, interaction);
});

client.on('error', error => console.error('[NAVARO] Discord client error:', error));
process.on('unhandledRejection', error => console.error('[NAVARO] Unhandled rejection:', error));

await client.login(process.env.BOT_TOKEN);
