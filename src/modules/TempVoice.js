import { Events, SlashCommandBuilder, PermissionFlagsBits, ChannelType } from 'discord.js';
import { isModuleEnabled } from '../core/ModuleManager.js';
import { db, getGuild, upsertGuild } from '../core/Database.js';

const config=new SlashCommandBuilder().setName('tempvoice-config').setDescription('Legt den Kanal zum Erstellen temporärer Sprachkanäle fest')
  .setDefaultMemberPermissions(PermissionFlagsBits.ManageChannels)
  .addChannelOption(o=>o.setName('kanal').setDescription('Beitrittskanal für neue temporäre Räume').addChannelTypes(ChannelType.GuildVoice).setRequired(true));
const disable=new SlashCommandBuilder().setName('tempvoice-disable').setDescription('Deaktiviert temporäre Sprachkanäle')
  .setDefaultMemberPermissions(PermissionFlagsBits.ManageChannels);

function settingsFor(id){try{return JSON.parse(getGuild(id)?.settings||'{}');}catch{return {};}}
function isManaged(channel){return Boolean(channel?.topic?.startsWith('NAVARO_TEMPVOICE:'));}

export default {
  id:'tempvoice',
  name:'Temporäre Voice-Kanäle',
  description:'Erstellt beim Beitritt automatisch private verwaltbare Sprachräume und löscht leere Räume',
  commands:[config.toJSON(),disable.toJSON()],
  async setup(client){
    client.on(Events.InteractionCreate,async interaction=>{
      if(!interaction.isChatInputCommand()||!['tempvoice-config','tempvoice-disable'].includes(interaction.commandName)) return;
      if(!interaction.inGuild()) return interaction.reply({content:'Nur auf einem Server verfügbar.',ephemeral:true});
      if(!isModuleEnabled(interaction.guildId,'tempvoice')) return interaction.reply({content:'Aktiviere zuerst das TempVoice-Modul über /setup.',ephemeral:true});
      if(!interaction.memberPermissions?.has(PermissionFlagsBits.ManageChannels)) return interaction.reply({content:'Du benötigst „Kanäle verwalten“.',ephemeral:true});
      upsertGuild(interaction.guildId,interaction.guild.name);
      const settings=settingsFor(interaction.guildId);
      if(interaction.commandName==='tempvoice-disable'){
        delete settings.tempVoiceTriggerId;
        db.prepare('UPDATE guilds SET settings=? WHERE guild_id=?').run(JSON.stringify(settings),interaction.guildId);
        return interaction.reply({content:'Temporäre Sprachkanäle wurden deaktiviert. Bestehende Räume bleiben bis zum Leeren bestehen.',ephemeral:true});
      }
      const channel=interaction.options.getChannel('kanal',true);
      settings.tempVoiceTriggerId=channel.id;
      db.prepare('UPDATE guilds SET settings=? WHERE guild_id=?').run(JSON.stringify(settings),interaction.guildId);
      return interaction.reply({content:`TempVoice aktiviert. Beim Beitritt zu ${channel} wird ein eigener Sprachraum erstellt.`,ephemeral:true});
    });

    client.on(Events.VoiceStateUpdate,async(oldState,newState)=>{
      const guild=newState.guild||oldState.guild;
      if(!guild || !isModuleEnabled(guild.id,'tempvoice')) return;
      const member=newState.member||oldState.member;
      if(!member || member.user.bot) return;

      if(newState.channelId){
        const settings=settingsFor(guild.id);
        if(newState.channelId===settings.tempVoiceTriggerId){
          let created;
          try{
            const trigger=newState.channel;
            const bot=await guild.members.fetchMe();
            if(!bot.permissions.has(PermissionFlagsBits.ManageChannels)||!bot.permissions.has(PermissionFlagsBits.MoveMembers)){
              console.error('[NAVARO] TempVoice requires ManageChannels and MoveMembers.');
              return;
            }
            const baseName=(member.displayName||member.user.username).replace(/[\r\n]/g,' ').slice(0,70);
            created=await guild.channels.create({
              name:`🔊 ${baseName}`,
              type:ChannelType.GuildVoice,
              parent:trigger?.parentId||undefined,
              topic:`NAVARO_TEMPVOICE:${member.id}`,
              permissionOverwrites:[
                {id:guild.roles.everyone.id,allow:[PermissionFlagsBits.ViewChannel,PermissionFlagsBits.Connect]},
                {id:member.id,allow:[PermissionFlagsBits.ViewChannel,PermissionFlagsBits.Connect,PermissionFlagsBits.ManageChannels,PermissionFlagsBits.MoveMembers,PermissionFlagsBits.MuteMembers,PermissionFlagsBits.DeafenMembers]}
              ]
            });
            await member.voice.setChannel(created,'NAVARO TempVoice: eigener Sprachraum');
          }catch(error){
            console.error('[NAVARO] TempVoice creation failed:',error);
            if(created) await created.delete('TempVoice konnte Nutzer nicht verschieben').catch(()=>{});
          }
        }
      }

      const previous=oldState.channel;
      if(previous && isManaged(previous) && previous.members.size===0){
        await previous.delete('NAVARO TempVoice: leerer Raum').catch(error=>console.error('[NAVARO] Empty TempVoice delete failed:',error));
      }
    });
  }
};
