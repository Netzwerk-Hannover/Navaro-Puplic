import { Events, SlashCommandBuilder, PermissionFlagsBits, ChannelType } from 'discord.js';
import { isModuleEnabled } from '../core/ModuleManager.js';
import { db, getGuild, upsertGuild } from '../core/Database.js';

const command=new SlashCommandBuilder().setName('stats-config').setDescription('Konfiguriert einen automatischen Mitgliederzähler')
  .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
  .addChannelOption(o=>o.setName('kanal').setDescription('Voice-Kanal, dessen Name aktualisiert wird').addChannelTypes(ChannelType.GuildVoice).setRequired(true))
  .addStringOption(o=>o.setName('vorlage').setDescription('Platzhalter: {members}, {bots}, {humans}, {boosts}').setMaxLength(90).setRequired(true));

function settingsFor(id){try{return JSON.parse(getGuild(id)?.settings||'{}');}catch{return {};}}
const pending=new Map();
const memberCachesPrimed=new Set();
async function updateStats(guild){
  if(!isModuleEnabled(guild.id,'statistics')) return;
  const settings=settingsFor(guild.id);
  if(!settings.statsChannelId||!settings.statsTemplate) return;
  const channel=await guild.channels.fetch(settings.statsChannelId).catch(()=>null);
  if(!channel?.isVoiceBased()||typeof channel.setName!=='function') return;
  if(!memberCachesPrimed.has(guild.id)){
    try{await guild.members.fetch();memberCachesPrimed.add(guild.id);}
    catch(error){console.error('[NAVARO] Could not prime member cache for statistics:',error);}
  }
  const members=guild.memberCount;
  const bots=guild.members.cache.filter(member=>member.user.bot).size;
  const humans=Math.max(0,members-bots);
  const name=settings.statsTemplate
    .replaceAll('{members}',String(members))
    .replaceAll('{bots}',String(bots))
    .replaceAll('{humans}',String(humans))
    .replaceAll('{boosts}',String(guild.premiumSubscriptionCount||0))
    .slice(0,100);
  if(channel.name!==name) await channel.setName(name,'NAVARO automatische Serverstatistik').catch(error=>console.error('[NAVARO] Stats channel update failed:',error));
}
function schedule(guild){
  if(pending.has(guild.id)) return;
  const timer=setTimeout(()=>{pending.delete(guild.id);void updateStats(guild);},15000);
  timer.unref();
  pending.set(guild.id,timer);
}
export default {
  id:'statistics',
  name:'Serverstatistik',
  description:'Aktualisiert einen Voice-Kanal mit Mitglieder-, Bot-, Menschen- und Boost-Zahlen',
  commands:[command.toJSON()],
  async setup(client){
    client.on(Events.InteractionCreate,async interaction=>{
      if(!interaction.isChatInputCommand()||interaction.commandName!=='stats-config') return;
      if(!interaction.inGuild()) return interaction.reply({content:'Nur auf einem Server verfügbar.',ephemeral:true});
      if(!isModuleEnabled(interaction.guildId,'statistics')) return interaction.reply({content:'Aktiviere zuerst das Statistik-Modul über /setup.',ephemeral:true});
      if(!interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) return interaction.reply({content:'Du benötigst „Server verwalten“.',ephemeral:true});
      const channel=interaction.options.getChannel('kanal',true);
      const template=interaction.options.getString('vorlage',true).trim();
      if(!/\{(?:members|bots|humans|boosts)\}/.test(template)) return interaction.reply({content:'Die Vorlage braucht mindestens einen Platzhalter: {members}, {bots}, {humans} oder {boosts}.',ephemeral:true});
      upsertGuild(interaction.guildId,interaction.guild.name);
      const settings=settingsFor(interaction.guildId);
      settings.statsChannelId=channel.id;
      settings.statsTemplate=template;
      db.prepare('UPDATE guilds SET settings=? WHERE guild_id=?').run(JSON.stringify(settings),interaction.guildId);
      await updateStats(interaction.guild).catch(error=>console.error('[NAVARO] Initial stats update failed:',error));
      return interaction.reply({content:`Serverstatistik eingerichtet: ${channel}.`,ephemeral:true});
    });
    client.on(Events.GuildMemberAdd,member=>schedule(member.guild));
    client.on(Events.GuildMemberRemove,member=>schedule(member.guild));
    client.on(Events.GuildMemberUpdate,(before,after)=>{
      if(before.user.bot!==after.user.bot) schedule(after.guild);
    });
    for(const guild of client.guilds.cache.values()) void updateStats(guild);
  }
};
