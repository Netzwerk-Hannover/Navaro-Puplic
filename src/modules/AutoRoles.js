import { Events, SlashCommandBuilder, PermissionFlagsBits } from 'discord.js';
import { isModuleEnabled } from '../core/ModuleManager.js';
import { db, getGuild, upsertGuild } from '../core/Database.js';

const command=new SlashCommandBuilder().setName('autorole').setDescription('Konfiguriert die automatische Mitgliedsrolle')
  .addSubcommand(s=>s.setName('set').setDescription('Setzt die Autorolle')
    .addRoleOption(o=>o.setName('rolle').setDescription('Rolle für neue Mitglieder').setRequired(true)))
  .addSubcommand(s=>s.setName('remove').setDescription('Entfernt die automatische Rolle'))
  .setDefaultMemberPermissions(PermissionFlagsBits.ManageRoles);

function readSettings(id){try{return JSON.parse(getGuild(id)?.settings||'{}');}catch{return {};}}
function valid(role,bot){return Boolean(role&&role.id!==role.guild.id&&!role.managed&&!role.permissions.has(PermissionFlagsBits.Administrator)&&role.position<bot.roles.highest.position);}
export default {
  id:'autoroles',
  name:'Auto-Rollen',
  description:'Vergibt neuen Mitgliedern eine sicher konfigurierte Rolle',
  commands:[command.toJSON()],
  async setup(client){
    client.on(Events.InteractionCreate,async interaction=>{
      if(!interaction.isChatInputCommand()||interaction.commandName!=='autorole') return;
      if(!interaction.inGuild()) return interaction.reply({content:'Nur auf einem Server nutzbar.',ephemeral:true});
      if(!isModuleEnabled(interaction.guildId,'autoroles')) return interaction.reply({content:'Aktiviere zuerst das Auto-Rollen-Modul über /setup.',ephemeral:true});
      if(!interaction.memberPermissions?.has(PermissionFlagsBits.ManageRoles)) return interaction.reply({content:'Du benötigst „Rollen verwalten“.',ephemeral:true});
      const action=interaction.options.getSubcommand();
      upsertGuild(interaction.guildId,interaction.guild.name);
      const settings=readSettings(interaction.guildId);
      if(action==='remove'){
        delete settings.autoRoleId;
        db.prepare('UPDATE guilds SET settings=? WHERE guild_id=?').run(JSON.stringify(settings),interaction.guildId);
        return interaction.reply({content:'Automatische Rolle entfernt.',ephemeral:true});
      }
      const role=interaction.options.getRole('rolle',true);
      const bot=await interaction.guild.members.fetchMe();
      if(!valid(role,bot)) return interaction.reply({content:'Diese Rolle kann nicht automatisch vergeben werden. Sie muss unter der Bot-Rolle liegen und darf keine Administratorrechte besitzen.',ephemeral:true});
      settings.autoRoleId=role.id;
      db.prepare('UPDATE guilds SET settings=? WHERE guild_id=?').run(JSON.stringify(settings),interaction.guildId);
      return interaction.reply({content:`Neue Mitglieder erhalten automatisch **${role.name}**.`,ephemeral:true});
    });
    client.on(Events.GuildMemberAdd,async member=>{
      try{
        if(!isModuleEnabled(member.guild.id,'autoroles')) return;
        const id=readSettings(member.guild.id).autoRoleId;
        if(!id) return;
        const role=await member.guild.roles.fetch(id).catch(()=>null);
        const bot=await member.guild.members.fetchMe();
        if(!valid(role,bot)) return;
        await member.roles.add(role,'NAVARO automatische Mitgliedsrolle');
      }catch(error){console.error('[NAVARO] Auto-role assignment failed:',error);}
    });
  }
};
