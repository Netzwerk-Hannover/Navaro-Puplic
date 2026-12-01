import { Events, SlashCommandBuilder, EmbedBuilder } from 'discord.js';
import { isModuleEnabled } from '../core/ModuleManager.js';

const ping=new SlashCommandBuilder().setName('ping').setDescription('Zeigt die aktuelle Bot-Latenz');
const serverinfo=new SlashCommandBuilder().setName('serverinfo').setDescription('Zeigt Informationen über diesen Server');
const userinfo=new SlashCommandBuilder().setName('userinfo').setDescription('Zeigt Informationen über ein Mitglied')
  .addUserOption(o=>o.setName('nutzer').setDescription('Mitglied').setRequired(false));
const avatar=new SlashCommandBuilder().setName('avatar').setDescription('Zeigt den Avatar eines Nutzers')
  .addUserOption(o=>o.setName('nutzer').setDescription('Mitglied').setRequired(false));
const roleinfo=new SlashCommandBuilder().setName('roleinfo').setDescription('Zeigt Informationen über eine Rolle')
  .addRoleOption(o=>o.setName('rolle').setDescription('Rolle').setRequired(true));
const botinfo=new SlashCommandBuilder().setName('botinfo').setDescription('Zeigt Informationen über NAVARO');
const invite=new SlashCommandBuilder().setName('invite').setDescription('Zeigt den Einladungslink des Bots');

function duration(ms){
  const total=Math.floor(Math.max(0,ms||0)/1000);
  const days=Math.floor(total/86400),hours=Math.floor((total%86400)/3600),minutes=Math.floor((total%3600)/60);
  return [days?`${days} Tage`:null,hours?`${hours} Std.`:null,`${minutes} Min.`].filter(Boolean).join(' ');
}
export default {
  id:'utility',
  name:'Info & Utility',
  description:'Ping, Bot-Info, Server-Info, Nutzer-Info, Avatar, Rollen-Info und Einladungslink',
  commands:[ping.toJSON(),serverinfo.toJSON(),userinfo.toJSON(),avatar.toJSON(),roleinfo.toJSON(),botinfo.toJSON(),invite.toJSON()],
  async setup(client){
    client.on(Events.InteractionCreate,async interaction=>{
      if(!interaction.isChatInputCommand()||!['ping','serverinfo','userinfo','avatar','roleinfo','botinfo','invite'].includes(interaction.commandName)) return;
      if(interaction.inGuild() && !isModuleEnabled(interaction.guildId,'utility')) return interaction.reply({content:'Aktiviere zuerst das Info- & Utility-Modul über /setup.',ephemeral:true});
      try{
        const action=interaction.commandName;
        if(action==='ping'){
          const embed=new EmbedBuilder().setTitle('NAVARO · Verbindung').setDescription(`WebSocket: **${Math.round(client.ws.ping)} ms**`).setTimestamp();
          return interaction.reply({embeds:[embed],ephemeral:true});
        }
        if(action==='invite'){
          const url=client.generateInvite({scopes:['bot','applications.commands']});
          return interaction.reply({content:`NAVARO zu deinem Server hinzufügen:\n${url}`,ephemeral:true});
        }
        if(action==='botinfo'){
          const embed=new EmbedBuilder().setTitle('NAVARO Studios').setDescription('Modularer Discord-Bot für Community-, Support- und Gaming-Server.')
            .setThumbnail(client.user.displayAvatarURL({size:256}))
            .addFields(
              {name:'Server',value:String(client.guilds.cache.size),inline:true},
              {name:'Latenz',value:`${Math.round(client.ws.ping)} ms`,inline:true},
              {name:'Laufzeit',value:duration(client.uptime),inline:true},
              {name:'Node.js',value:process.version,inline:true}
            );
          return interaction.reply({embeds:[embed],ephemeral:true});
        }
        if(!interaction.inGuild()) return interaction.reply({content:'Dieser Befehl muss auf einem Server genutzt werden.',ephemeral:true});
        if(action==='serverinfo'){
          const guild=interaction.guild;
          const owner=await guild.fetchOwner().catch(()=>null);
          const embed=new EmbedBuilder().setTitle(guild.name).setDescription(`ID: ${guild.id}\nInhaber: ${owner?.user.tag||'Unbekannt'}`);
          const icon=guild.iconURL({size:256});
          if(icon) embed.setThumbnail(icon);
          embed.addFields(
            {name:'Mitglieder',value:String(guild.memberCount),inline:true},
            {name:'Kanäle',value:String(guild.channels.cache.size),inline:true},
            {name:'Rollen',value:String(guild.roles.cache.size),inline:true},
            {name:'Boost-Level',value:String(guild.premiumTier),inline:true},
            {name:'Erstellt',value:`<t:${Math.floor(guild.createdTimestamp/1000)}:D>`,inline:true}
          );
          return interaction.reply({embeds:[embed],ephemeral:true});
        }
        if(action==='userinfo'||action==='avatar'){
          const user=interaction.options.getUser('nutzer')||interaction.user;
          if(action==='avatar'){
            const url=user.displayAvatarURL({size:1024,extension:'png'});
            return interaction.reply({content:url,ephemeral:true});
          }
          const member=await interaction.guild.members.fetch(user.id).catch(()=>null);
          const embed=new EmbedBuilder().setTitle('Nutzerinformationen').setDescription(`Nutzer: <@${user.id}>\nID: ${user.id}`)
            .setThumbnail(user.displayAvatarURL({size:256}))
            .addFields(
              {name:'Konto erstellt',value:`<t:${Math.floor(user.createdTimestamp/1000)}:D>`,inline:true},
              {name:'Serverbeitritt',value:member?.joinedTimestamp?`<t:${Math.floor(member.joinedTimestamp/1000)}:D>`:'Kein Mitglied',inline:true},
              {name:'Rollen',value:member?String(Math.max(0,member.roles.cache.size-1)):'—',inline:true}
            );
          return interaction.reply({embeds:[embed],ephemeral:true});
        }
        if(action==='roleinfo'){
          const role=interaction.options.getRole('rolle',true);
          const embed=new EmbedBuilder().setTitle(`Rolle · ${role.name}`).setDescription(`ID: ${role.id}`)
            .addFields(
              {name:'Farbe',value:role.hexColor,inline:true},
              {name:'Position',value:String(role.position),inline:true},
              {name:'Mitglieder',value:String(role.members.size),inline:true},
              {name:'Erwähnbar',value:role.mentionable?'Ja':'Nein',inline:true},
              {name:'Verwaltet',value:role.managed?'Ja':'Nein',inline:true}
            );
          return interaction.reply({embeds:[embed],ephemeral:true});
        }
      }catch(error){
        console.error('[NAVARO] Utility module error:',error);
        if(!interaction.replied) await interaction.reply({content:'Informationen konnten nicht geladen werden.',ephemeral:true}).catch(()=>{});
      }
    });
  }
};
