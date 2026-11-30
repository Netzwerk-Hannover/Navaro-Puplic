import { Events, SlashCommandBuilder, PermissionFlagsBits, ChannelType } from 'discord.js';
import { isModuleEnabled } from '../core/ModuleManager.js';
import { getGuild, upsertGuild, db } from '../core/Database.js';

const command=new SlashCommandBuilder().setName('welcome-config').setDescription('Willkommensnachricht konfigurieren').setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
 .addChannelOption(o=>o.setName('kanal').setDescription('Zielkanal').addChannelTypes(ChannelType.GuildText).setRequired(true))
 .addStringOption(o=>o.setName('nachricht').setDescription('Platzhalter: {user}, {server}').setMaxLength(1800).setRequired(true));
export default {
 id:'welcome', name:'Willkommen', description:'Konfigurierbare Begrüßung neuer Mitglieder',
 commands:[command.toJSON()],
 async setup(client) {
  client.on(Events.InteractionCreate, async interaction=>{
   if(!interaction.isChatInputCommand()||interaction.commandName!=='welcome-config') return;
   if(!interaction.inGuild()) return interaction.reply({content:'Nur auf einem Server nutzbar.',ephemeral:true});
   if(!interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) return interaction.reply({content:'Du benötigst „Server verwalten“.',ephemeral:true});
   if(!isModuleEnabled(interaction.guildId,'welcome')) return interaction.reply({content:'Aktiviere zuerst das Willkommen-Modul über /setup.',ephemeral:true});
   const channel=interaction.options.getChannel('kanal',true); const message=interaction.options.getString('nachricht',true);
   upsertGuild(interaction.guildId,interaction.guild.name);
   const current=getGuild(interaction.guildId); const settings=JSON.parse(current.settings||'{}');
   settings.welcomeChannelId=channel.id; settings.welcomeMessage=message;
   db.prepare('UPDATE guilds SET settings=? WHERE guild_id=?').run(JSON.stringify(settings),interaction.guildId);
   return interaction.reply({content:`Willkommensnachricht gespeichert in ${channel}.`,ephemeral:true});
  });
  client.on(Events.GuildMemberAdd, async member=>{
   try {
    if(!isModuleEnabled(member.guild.id,'welcome')) return;
    const record=getGuild(member.guild.id); const settings=JSON.parse(record?.settings||'{}');
    if(!settings.welcomeChannelId||!settings.welcomeMessage) return;
    const channel=member.guild.channels.cache.get(settings.welcomeChannelId);
    if(!channel?.isTextBased()) return;
    const message=settings.welcomeMessage.replaceAll('{user}',`<@${member.id}>`).replaceAll('{server}',member.guild.name);
    await channel.send({content:message,allowedMentions:{users:[member.id]}});
   } catch(error){console.error('[NAVARO] Willkommen-Modul:',error);}
  });
 }
};