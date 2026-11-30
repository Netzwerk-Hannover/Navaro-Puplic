import { Events, SlashCommandBuilder, PermissionFlagsBits, ChannelType } from 'discord.js';
import { isModuleEnabled } from '../core/ModuleManager.js';
import { getGuild, upsertGuild, db } from '../core/Database.js';

const command=new SlashCommandBuilder().setName('leave-config').setDescription('Verlassen-Nachricht konfigurieren').setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
 .addChannelOption(o=>o.setName('kanal').setDescription('Zielkanal').addChannelTypes(ChannelType.GuildText).setRequired(true))
 .addStringOption(o=>o.setName('nachricht').setDescription('Platzhalter: {user}, {server}').setMaxLength(1800).setRequired(true));
export default {
 id:'leave', name:'Verlassen', description:'Konfigurierbare Nachricht beim Verlassen',
 commands:[command.toJSON()],
 async setup(client) {
  client.on(Events.InteractionCreate, async interaction=>{
   if(!interaction.isChatInputCommand()||interaction.commandName!=='leave-config') return;
   if(!interaction.inGuild()) return interaction.reply({content:'Nur auf einem Server nutzbar.',ephemeral:true});
   if(!interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) return interaction.reply({content:'Du benötigst „Server verwalten“.',ephemeral:true});
   if(!isModuleEnabled(interaction.guildId,'leave')) return interaction.reply({content:'Aktiviere zuerst das Verlassen-Modul über /setup.',ephemeral:true});
   const channel=interaction.options.getChannel('kanal',true); const message=interaction.options.getString('nachricht',true);
   upsertGuild(interaction.guildId,interaction.guild.name);
   const current=getGuild(interaction.guildId); const settings=JSON.parse(current.settings||'{}');
   settings.leaveChannelId=channel.id; settings.leaveMessage=message;
   db.prepare('UPDATE guilds SET settings=? WHERE guild_id=?').run(JSON.stringify(settings),interaction.guildId);
   return interaction.reply({content:`Verlassen-Nachricht gespeichert in ${channel}.`,ephemeral:true});
  });
  client.on(Events.GuildMemberRemove, async member=>{
   try {
    if(!isModuleEnabled(member.guild.id,'leave')) return;
    const record=getGuild(member.guild.id); const settings=JSON.parse(record?.settings||'{}');
    if(!settings.leaveChannelId||!settings.leaveMessage) return;
    const channel=member.guild.channels.cache.get(settings.leaveChannelId);
    if(!channel?.isTextBased()) return;
    const message=settings.leaveMessage.replaceAll('{user}',member.user.tag).replaceAll('{server}',member.guild.name);
    await channel.send({content:message});
   } catch(error){console.error('[NAVARO] Verlassen-Modul:',error);}
  });
 }
};