import {
  Events,
  SlashCommandBuilder,
  PermissionFlagsBits,
  ChannelType,
  EmbedBuilder
} from 'discord.js';
import { isModuleEnabled } from '../core/ModuleManager.js';
import { db, getGuild, upsertGuild } from '../core/Database.js';

const bug=new SlashCommandBuilder().setName('bug').setDescription('Meldet einen Fehler im Server oder Bot')
  .addStringOption(o=>o.setName('beschreibung').setDescription('Was ist passiert?').setMinLength(10).setMaxLength(1500).setRequired(true));
const report=new SlashCommandBuilder().setName('report').setDescription('Meldet ein Problem mit einem Mitglied oder Inhalt')
  .addStringOption(o=>o.setName('beschreibung').setDescription('Beschreibe den Vorfall möglichst sachlich').setMinLength(10).setMaxLength(1500).setRequired(true))
  .addUserOption(o=>o.setName('nutzer').setDescription('Optional betroffenes Mitglied').setRequired(false));
const config=new SlashCommandBuilder().setName('report-config').setDescription('Konfiguriert den Meldekanal')
  .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
  .addChannelOption(o=>o.setName('kanal').setDescription('Meldekanal').addChannelTypes(ChannelType.GuildText).setRequired(true))
  .addRoleOption(o=>o.setName('teamrolle').setDescription('Rolle zur Benachrichtigung').setRequired(false));
const status=new SlashCommandBuilder().setName('report-status').setDescription('Ändert den Bearbeitungsstatus einer Meldung')
  .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
  .addIntegerOption(o=>o.setName('id').setDescription('Meldungs-ID').setMinValue(1).setRequired(true))
  .addStringOption(o=>o.setName('status').setDescription('Neuer Status').setRequired(true).addChoices(
    {name:'Offen',value:'open'},{name:'In Bearbeitung',value:'working'},{name:'Erledigt',value:'done'},{name:'Abgelehnt',value:'rejected'}
  ));
const labels={open:'Offen',working:'In Bearbeitung',done:'Erledigt',rejected:'Abgelehnt'};
function settingsFor(id){try{return JSON.parse(getGuild(id)?.settings||'{}');}catch{return {};}}
function reportEmbed(row){
  return new EmbedBuilder().setTitle(`${row.report_type==='bug'?'Fehlermeldung':'Mitgliedermeldung'} #${row.id}`)
    .setDescription(row.content)
    .addFields({name:'Gemeldet von',value:`<@${row.author_id}>`,inline:true},{name:'Status',value:labels[row.status]||row.status,inline:true})
    .setTimestamp();
}
export default {
  id:'reports',
  name:'Meldungen & Fehlerberichte',
  description:'Private Fehler- und Mitgliedermeldungen mit Team-Ping, Threads und Bearbeitungsstatus',
  commands:[bug.toJSON(),report.toJSON(),config.toJSON(),status.toJSON()],
  async setup(client){
    client.on(Events.InteractionCreate,async interaction=>{
      if(!interaction.isChatInputCommand()||!['bug','report','report-config','report-status'].includes(interaction.commandName)) return;
      if(!interaction.inGuild()) return interaction.reply({content:'Nur auf einem Server verfügbar.',ephemeral:true});
      if(!isModuleEnabled(interaction.guildId,'reports')) return interaction.reply({content:'Aktiviere zuerst das Melde-Modul über /setup.',ephemeral:true});
      try{
        if(interaction.commandName==='report-config'){
          const channel=interaction.options.getChannel('kanal',true);
          const role=interaction.options.getRole('teamrolle');
          upsertGuild(interaction.guildId,interaction.guild.name);
          const settings=settingsFor(interaction.guildId);
          settings.reportChannelId=channel.id;
          settings.reportTeamRoleId=role?.id||null;
          db.prepare('UPDATE guilds SET settings=? WHERE guild_id=?').run(JSON.stringify(settings),interaction.guildId);
          return interaction.reply({content:`Meldekanal gespeichert: ${channel}.`,ephemeral:true});
        }
        if(interaction.commandName==='report-status'){
          const id=interaction.options.getInteger('id',true);
          const next=interaction.options.getString('status',true);
          const row=db.prepare('SELECT * FROM reports WHERE guild_id=? AND id=?').get(interaction.guildId,id);
          if(!row) return interaction.reply({content:'Meldung nicht gefunden.',ephemeral:true});
          db.prepare('UPDATE reports SET status=?,updated_at=? WHERE guild_id=? AND id=?').run(next,new Date().toISOString(),interaction.guildId,id);
          const channel=await interaction.guild.channels.fetch(row.channel_id).catch(()=>null);
          const message=channel?.messages?await channel.messages.fetch(row.message_id).catch(()=>null):null;
          if(message) await message.edit({embeds:[reportEmbed({...row,status:next})]}).catch(console.error);
          return interaction.reply({content:`Meldung #${id}: ${labels[next]}.`,ephemeral:true});
        }

        const settings=settingsFor(interaction.guildId);
        if(!settings.reportChannelId) return interaction.reply({content:'Das Team muss zuerst /setup unter Meldungen einrichten.',ephemeral:true});
        const target=await interaction.guild.channels.fetch(settings.reportChannelId).catch(()=>null);
        if(!target?.isTextBased()||typeof target.send!=='function') return interaction.reply({content:'Der Meldekanal ist nicht verfügbar.',ephemeral:true});
        await interaction.deferReply({ephemeral:true});
        const type=interaction.commandName==='bug'?'bug':'member';
        const description=interaction.options.getString(type==='bug'?'beschreibung':'beschreibung',true).trim();
        const reportedUser=type==='member'?interaction.options.getUser('nutzer'):null;
        const content=reportedUser?`Betroffenes Mitglied: <@${reportedUser.id}>\n\n${description}`:description;
        const now=new Date().toISOString();
        const result=db.prepare(`INSERT INTO reports(guild_id,author_id,channel_id,report_type,content,status,created_at,updated_at) VALUES(?,?,?,?,?,'open',?,?)`)
          .run(interaction.guildId,interaction.user.id,target.id,type,content,now,now);
        const id=Number(result.lastInsertRowid);
        try{
          const role=settings.reportTeamRoleId;
          const message=await target.send({
            content:role?`<@&${role}> Neue ${type==='bug'?'Fehlermeldung':'Mitgliedermeldung'} #${id}`:undefined,
            embeds:[reportEmbed({id,report_type:type,content,author_id:interaction.user.id,status:'open'})],
            allowedMentions:{roles:role?[role]:[]}
          });
          let threadId=null;
          try{const thread=await message.startThread({name:`${type==='bug'?'Fehler':'Meldung'} · #${id}`,autoArchiveDuration:1440});threadId=thread.id;}
          catch(error){console.error('[NAVARO] Report thread failed:',error);}
          db.prepare('UPDATE reports SET message_id=?,thread_id=? WHERE id=?').run(message.id,threadId,id);
          return interaction.editReply({content:`Deine Meldung wurde sicher an das Team weitergeleitet. Referenz: #${id}`});
        }catch(error){db.prepare('DELETE FROM reports WHERE id=?').run(id);throw error;}
      }catch(error){
        console.error('[NAVARO] Reports module error:',error);
        if(interaction.deferred) await interaction.editReply({content:'Die Meldung konnte nicht gesendet werden. Prüfe Kanalrechte.'}).catch(()=>{});
        else if(!interaction.replied) await interaction.reply({content:'Die Meldung konnte nicht gesendet werden.',ephemeral:true}).catch(()=>{});
      }
    });
  }
};
