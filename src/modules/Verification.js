import {
  Events,
  SlashCommandBuilder,
  PermissionFlagsBits,
  ChannelType,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  EmbedBuilder
} from 'discord.js';
import { isModuleEnabled } from '../core/ModuleManager.js';
import { db, getGuild, upsertGuild } from '../core/Database.js';

const config=new SlashCommandBuilder().setName('verify-config').setDescription('Verifizierungsrolle einrichten')
  .setDefaultMemberPermissions(PermissionFlagsBits.ManageRoles)
  .addRoleOption(o=>o.setName('rolle').setDescription('Rolle nach Bestätigung').setRequired(true))
  .addRoleOption(o=>o.setName('vorrolle').setDescription('Optionale Rolle vor der Verifizierung').setRequired(false))
  .addChannelOption(o=>o.setName('logkanal').setDescription('Optionaler Logkanal').addChannelTypes(ChannelType.GuildText).setRequired(false));

const panel=new SlashCommandBuilder().setName('verify-panel').setDescription('Verifizierungsnachricht erstellen')
  .setDefaultMemberPermissions(PermissionFlagsBits.ManageChannels);

function readSettings(id){try{return JSON.parse(getGuild(id)?.settings||'{}');}catch{return {};}}
function validRole(role,bot){
  return Boolean(role && role.id!==role.guild.id && !role.managed
    && role.position<bot.roles.highest.position
    && !role.permissions.has(PermissionFlagsBits.Administrator));
}
export default {
  id:'verification',
  name:'Verifizierung',
  description:'Bestätigungs-Panel mit sicherer Rollenvergabe und optionalem Protokoll',
  commands:[config.toJSON(),panel.toJSON()],
  async setup(client){
    client.on(Events.InteractionCreate,async interaction=>{
      if(!interaction.inGuild()) return;
      try{
        if(interaction.isChatInputCommand() && interaction.commandName==='verify-config'){
          if(!isModuleEnabled(interaction.guildId,'verification')) return interaction.reply({content:'Aktiviere zuerst das Verifizierungsmodul über /setup.',ephemeral:true});
          if(!interaction.memberPermissions?.has(PermissionFlagsBits.ManageRoles)) return interaction.reply({content:'Du benötigst „Rollen verwalten“.',ephemeral:true});
          const role=interaction.options.getRole('rolle',true);
          const preRole=interaction.options.getRole('vorrolle');
          const log=interaction.options.getChannel('logkanal');
          const bot=await interaction.guild.members.fetchMe();
          if(!validRole(role,bot)) return interaction.reply({content:'Die Verifizierungsrolle muss unter der Bot-Rolle liegen und darf keine Administratorrechte besitzen.',ephemeral:true});
          if(preRole && (!validRole(preRole,bot)||preRole.id===role.id)) return interaction.reply({content:'Die Vorrolle muss gültig sein und sich von der Verifizierungsrolle unterscheiden.',ephemeral:true});
          upsertGuild(interaction.guildId,interaction.guild.name);
          const settings=readSettings(interaction.guildId);
          settings.verifyRoleId=role.id;
          settings.verifyPreRoleId=preRole?.id||null;
          settings.verifyLogChannelId=log?.id||null;
          db.prepare('UPDATE guilds SET settings=? WHERE guild_id=?').run(JSON.stringify(settings),interaction.guildId);
          return interaction.reply({content:`Verifizierung gespeichert. Zielrolle: ${role.name}.`,ephemeral:true});
        }
        if(interaction.isChatInputCommand() && interaction.commandName==='verify-panel'){
          if(!isModuleEnabled(interaction.guildId,'verification')) return interaction.reply({content:'Das Verifizierungsmodul ist nicht aktiviert.',ephemeral:true});
          if(!interaction.memberPermissions?.has(PermissionFlagsBits.ManageChannels)) return interaction.reply({content:'Du benötigst „Kanäle verwalten“.',ephemeral:true});
          if(!readSettings(interaction.guildId).verifyRoleId) return interaction.reply({content:'Konfiguriere zuerst /setup unter Verifizierung.',ephemeral:true});
          const embed=new EmbedBuilder().setTitle('Server-Verifizierung').setDescription('Bestätige, dass du die Serverregeln gelesen hast. Danach erhältst du Zugriff auf den Server.');
          const row=new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId('navaro:verify:confirm').setLabel('Jetzt verifizieren').setStyle(ButtonStyle.Success));
          await interaction.channel.send({embeds:[embed],components:[row]});
          return interaction.reply({content:'Verifizierungs-Panel wurde erstellt.',ephemeral:true});
        }
        if(interaction.isButton() && interaction.customId==='navaro:verify:confirm'){
          if(!isModuleEnabled(interaction.guildId,'verification')) return interaction.reply({content:'Das Verifizierungsmodul ist nicht aktiviert.',ephemeral:true});
          const settings=readSettings(interaction.guildId);
          if(!settings.verifyRoleId) return interaction.reply({content:'Die Verifizierung ist nicht konfiguriert.',ephemeral:true});
          const member=await interaction.guild.members.fetch(interaction.user.id);
          const role=await interaction.guild.roles.fetch(settings.verifyRoleId).catch(()=>null);
          const bot=await interaction.guild.members.fetchMe();
          if(!validRole(role,bot)) return interaction.reply({content:'Verifizierungsrolle fehlt oder liegt über der Bot-Rolle. Informiere das Team.',ephemeral:true});
          if(member.roles.cache.has(role.id)) return interaction.reply({content:'Du bist bereits verifiziert.',ephemeral:true});
          await member.roles.add(role,'NAVARO: Verifizierung bestätigt');
          if(settings.verifyPreRoleId && member.roles.cache.has(settings.verifyPreRoleId)){
            const preRole=await interaction.guild.roles.fetch(settings.verifyPreRoleId).catch(()=>null);
            if(preRole && validRole(preRole,bot)) await member.roles.remove(preRole,'NAVARO: Verifizierung abgeschlossen').catch(error=>console.error('[NAVARO] Pre-role removal failed:',error));
          }
          if(settings.verifyLogChannelId){
            const log=await interaction.guild.channels.fetch(settings.verifyLogChannelId).catch(()=>null);
            if(log?.isTextBased() && typeof log.send==='function'){
              await log.send({embeds:[new EmbedBuilder().setTitle('Mitglied verifiziert').setDescription(`Nutzer: <@${member.id}>\nID: ${member.id}`).setTimestamp()]})
                .catch(error=>console.error('[NAVARO] Verification log failed:',error));
            }
          }
          return interaction.reply({content:'Du wurdest erfolgreich verifiziert. Willkommen!',ephemeral:true});
        }
      }catch(error){
        console.error('[NAVARO] Verification module error:',error);
        if(interaction.isRepliable()){
          if(interaction.deferred) await interaction.editReply({content:'Verifizierung fehlgeschlagen. Prüfe Rollen-Hierarchie und Bot-Rechte.'}).catch(()=>{});
          else if(!interaction.replied) await interaction.reply({content:'Verifizierung fehlgeschlagen. Prüfe Rollen-Hierarchie und Bot-Rechte.',ephemeral:true}).catch(()=>{});
        }
      }
    });
  }
};
