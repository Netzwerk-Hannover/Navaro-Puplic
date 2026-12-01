import {
  Events,
  SlashCommandBuilder,
  PermissionFlagsBits,
  ActionRowBuilder,
  StringSelectMenuBuilder,
  EmbedBuilder
} from 'discord.js';
import { isModuleEnabled } from '../core/ModuleManager.js';
import { db, getGuild, upsertGuild } from '../core/Database.js';

const command=new SlashCommandBuilder().setName('selfrole').setDescription('Verwaltet die Selfrole-Auswahl')
  .addSubcommand(s=>s.setName('add').setDescription('Rolle für Selfroles freigeben').addRoleOption(o=>o.setName('rolle').setDescription('Rolle').setRequired(true)))
  .addSubcommand(s=>s.setName('remove').setDescription('Rolle aus Selfroles entfernen').addRoleOption(o=>o.setName('rolle').setDescription('Rolle').setRequired(true)))
  .addSubcommand(s=>s.setName('panel').setDescription('Selfrole-Auswahl posten').addIntegerOption(o=>o.setName('seite').setDescription('Seite').setMinValue(1).setRequired(false)));

const restricted=[
  PermissionFlagsBits.Administrator,PermissionFlagsBits.ManageGuild,PermissionFlagsBits.ManageRoles,
  PermissionFlagsBits.ManageChannels,PermissionFlagsBits.ManageMessages,PermissionFlagsBits.KickMembers,
  PermissionFlagsBits.BanMembers,PermissionFlagsBits.ModerateMembers,PermissionFlagsBits.ManageWebhooks
];
function readSettings(id){try{return JSON.parse(getGuild(id)?.settings||'{}');}catch{return {};}}
function safeRole(role,bot){
  return Boolean(role && role.id!==role.guild.id && !role.managed
    && role.position<bot.roles.highest.position && !role.permissions.any(restricted));
}
function menuFor(page,roles){
  const subset=roles.slice((page-1)*25,page*25);
  if(!subset.length) return null;
  const menu=new StringSelectMenuBuilder().setCustomId(`navaro:selfrole:select:${page}`)
    .setPlaceholder(`Wähle eine Rolle · Seite ${page}`).setMinValues(1).setMaxValues(1)
    .addOptions(subset.map(role=>({label:role.name.slice(0,100),value:role.id,description:'Rolle hinzufügen oder entfernen'})));
  return new ActionRowBuilder().addComponents(menu);
}
export default {
  id:'selfroles',
  name:'Selfroles',
  description:'Sichere servereigene Rollen-Auswahl mit Allowlist',
  commands:[command.toJSON()],
  async setup(client){
    client.on(Events.InteractionCreate,async interaction=>{
      if(!interaction.inGuild()) return;
      try{
        if(interaction.isChatInputCommand() && interaction.commandName==='selfrole'){
          if(!isModuleEnabled(interaction.guildId,'selfroles')) return interaction.reply({content:'Aktiviere zuerst das Selfrole-Modul über /setup.',ephemeral:true});
          const action=interaction.options.getSubcommand();
          if(!interaction.memberPermissions?.has(PermissionFlagsBits.ManageRoles)) return interaction.reply({content:'Du benötigst „Rollen verwalten“.',ephemeral:true});
          const settings=readSettings(interaction.guildId);
          const allowed=Array.isArray(settings.selfRoles)?settings.selfRoles:[];
          if(action==='add'||action==='remove'){
            const role=interaction.options.getRole('rolle',true);
            if(action==='add'){
              const bot=await interaction.guild.members.fetchMe();
              if(!safeRole(role,bot)) return interaction.reply({content:'Diese Rolle ist zu mächtig, verwaltet oder liegt über der Bot-Rolle. Sie kann nicht freigegeben werden.',ephemeral:true});
            }
            const next=new Set(allowed);
            if(action==='add') next.add(role.id); else next.delete(role.id);
            settings.selfRoles=[...next];
            upsertGuild(interaction.guildId,interaction.guild.name);
            db.prepare('UPDATE guilds SET settings=? WHERE guild_id=?').run(JSON.stringify(settings),interaction.guildId);
            return interaction.reply({content:action==='add'?`${role.name} wurde freigegeben.`:`${role.name} wurde aus der Auswahl entfernt.`,ephemeral:true});
          }
          const page=interaction.options.getInteger('seite')||1;
          const bot=await interaction.guild.members.fetchMe();
          const roles=[];
          for(const id of allowed){
            const role=await interaction.guild.roles.fetch(id).catch(()=>null);
            if(role && safeRole(role,bot)) roles.push(role);
          }
          roles.sort((a,b)=>b.position-a.position);
          const pages=Math.max(1,Math.ceil(roles.length/25));
          if(!roles.length) return interaction.reply({content:'Noch keine Rollen freigegeben. Nutze /selfrole add.',ephemeral:true});
          if(page>pages) return interaction.reply({content:`Diese Seite existiert nicht. Verfügbar: 1 bis ${pages}.`,ephemeral:true});
          await interaction.channel.send({
            embeds:[new EmbedBuilder().setTitle('Selfroles').setDescription('Wähle eine Rolle aus. Eine vorhandene Rolle wird entfernt, eine fehlende Rolle wird hinzugefügt.').setFooter({text:`Seite ${page}/${pages}`})],
            components:[menuFor(page,roles)]
          });
          return interaction.reply({content:'Selfrole-Panel wurde erstellt.',ephemeral:true});
        }
        if(interaction.isStringSelectMenu() && interaction.customId.startsWith('navaro:selfrole:select:')){
          if(!isModuleEnabled(interaction.guildId,'selfroles')) return interaction.reply({content:'Das Selfrole-Modul ist nicht aktiviert.',ephemeral:true});
          const roleId=interaction.values[0];
          const settings=readSettings(interaction.guildId);
          if(!Array.isArray(settings.selfRoles)||!settings.selfRoles.includes(roleId)) return interaction.reply({content:'Diese Rolle ist nicht mehr freigegeben.',ephemeral:true});
          const role=await interaction.guild.roles.fetch(roleId).catch(()=>null);
          const bot=await interaction.guild.members.fetchMe();
          if(!safeRole(role,bot)) return interaction.reply({content:'Diese Rolle kann aktuell nicht vergeben werden. Informiere das Team.',ephemeral:true});
          const member=await interaction.guild.members.fetch(interaction.user.id);
          if(member.roles.cache.has(role.id)){
            await member.roles.remove(role,'NAVARO Selfrole abgewählt');
            return interaction.reply({content:`Rolle **${role.name}** entfernt.`,ephemeral:true});
          }
          await member.roles.add(role,'NAVARO Selfrole ausgewählt');
          return interaction.reply({content:`Rolle **${role.name}** hinzugefügt.`,ephemeral:true});
        }
      }catch(error){
        console.error('[NAVARO] Selfrole module error:',error);
        if(interaction.isRepliable()&&!interaction.replied&&!interaction.deferred) await interaction.reply({content:'Selfrole-Aktion fehlgeschlagen. Prüfe Rollen-Hierarchie und Bot-Rechte.',ephemeral:true}).catch(()=>{});
      }
    });
  }
};
