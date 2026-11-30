import { Events } from 'discord.js';
import { isModuleEnabled } from '../core/ModuleManager.js';
import { getGuild } from '../core/Database.js';

export default {
 id:'leave', name:'Verlassen', description:'Nachricht beim Verlassen',
 async setup(client) {
  client.on(Events.GuildMemberRemove, async member => {
   try {
    if (!isModuleEnabled(member.guild.id,'leave')) return;
    const record=getGuild(member.guild.id);
    const settings=JSON.parse(record?.settings || '{}');
    const channelId=settings.leaveChannelId;
    if (!channelId) return;
    const channel=member.guild.channels.cache.get(channelId);
    if (!channel?.isTextBased()) return;
    await channel.send({content:`**${member.user.tag}** hat den Server verlassen.`});
   } catch(error) { console.error('[NAVARO] Verlassen-Modul:',error); }
  });
 }
};