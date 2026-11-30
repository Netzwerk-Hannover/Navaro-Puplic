import { upsertGuild } from './Database.js';
export async function logGuildJoin(client,guild) {
 upsertGuild(guild.id,guild.name);
 const channel=client.channels.cache.get(process.env.MAIN_LOG_CHANNEL_ID);
 if(channel?.isTextBased()) await channel.send({content:`NAVARO Studios: Neuer Server hinzugefügt\nServer: ${guild.name}\nID: ${guild.id}\nMitglieder: ${guild.memberCount}`}).catch(console.error);
}
export async function logGuildLeave(client,guild) {
 const channel=client.channels.cache.get(process.env.MAIN_LOG_CHANNEL_ID);
 if(channel?.isTextBased()) await channel.send({content:`NAVARO Studios: Bot entfernt\nServer-ID: ${guild.id}`}).catch(console.error);
}
