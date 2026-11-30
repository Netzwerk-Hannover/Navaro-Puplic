import { Events } from 'discord.js';
import { isModuleEnabled } from '../core/ModuleManager.js';
import { getGuild } from '../core/Database.js';

export default {
 id:'welcome', name:'Willkommen', description:'Begrüßung neuer Mitglieder',
 async setup(client) {
  client.on(Events.GuildMemberAdd, async member => {
   try {
    if (!isModuleEnabled(member.guild.id,'welcome')) return;
    const record=getGuild(member.guild.id);
    const settings=JSON.parse(record?.settings || '{}');
    const channelId=settings.welcomeChannelId;
    if (!channelId) return;
    const channel=member.guild.channels.cache.get(channelId);
    if (!channel?.isTextBased()) return;
    await channel.send({content:`Willkommen ${member} auf **${member.guild.name}**! Schön, dass du dabei bist.`});
   } catch(error) { console.error('[NAVARO] Willkommen-Modul:',error); }
  });
 }
};