import {
  Events,
  SlashCommandBuilder,
  PermissionFlagsBits,
  ChannelType,
  EmbedBuilder
} from 'discord.js';
import { isModuleEnabled } from '../core/ModuleManager.js';
import { db, getGuild, upsertGuild } from '../core/Database.js';

const suggest=new SlashCommandBuilder().setName('suggest').setDescription('Reicht einen Vorschlag ein')
  .addStringOption(o=>o.setName('text').setDescription('Dein Vorschlag').setMinLength(10).setMaxLength(1500).setRequired(true));
const config=new SlashCommandBuilder().setName('suggestion-config').setDescription('Konfiguriert Vorschlagskanal und Teamrolle')
  .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
  .addChannelOption(o=>o.setName('kanal').setDescription('Vorschlagskanal').addChannelTypes(ChannelType.GuildText).setRequired(true))
  .addRoleOption(o=>o.setName('teamrolle').setDescription('Optionale Teamrolle').setRequired(false));
const status=new SlashCommandBuilder().setName('suggestion-status').setDescription('Ändert den Status eines Vorschlags')
  .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
  .addIntegerOption(o=>o.setName('id').setDescription('Vorschlags-ID').setMinValue(1).setRequired(true))
  .addStringOption(o=>o.setName('status').setDescription('Neuer Status').setRequired(true).addChoices(
    {name:'Offen',value:'open'},{name:'In Prüfung',value:'review'},{name:'Angenommen',value:'accepted'},{name:'Abgelehnt',value:'rejected'},{name:'Umgesetzt',value:'done'}
  ));
const labels={open:'Offen',review:'In Prüfung',accepted:'Angenommen',rejected:'Abgelehnt',done:'Umgesetzt'};
function settingsFor(id){try{return JSON.parse(getGuild(id)?.settings||'{}');}catch{return {};}}
function embed(guildId,row){return new EmbedBuilder().setTitle(`Vorschlag #${row.id}`).setDescription(row.content).addFields(
  {name:'Eingereicht von',value:`<@${row.author_id}>`,inline:true},
  {name:'Status',value:labels[row.status]||row.status,inline:true}
).setTimestamp();}
export default {
  id:'suggestions',
  name:'Vorschläge',
  description:'Vorschlagsportal mit Abstimmungen, Diskussionsthreads und Statusverwaltung',
  commands:[suggest.toJSON(),config.toJSON(),status.toJSON()],
  async setup(client){
    client.on(Events.InteractionCreate,async interaction=>{
      if(!interaction.isChatInputCommand()||!['suggest','suggestion-config','suggestion-status'].includes(interaction.commandName)) return;
      if(!interaction.inGuild()) return interaction.reply({content:'Nur auf einem Server verfügbar.',ephemeral:true});
      if(!isModuleEnabled(interaction.guildId,'suggestions')) return interaction.reply({content:'Aktiviere zuerst das Vorschlagsmodul über /setup.',ephemeral:true});
      try{
        if(interaction.commandName==='suggestion-config'){
          const channel=interaction.options.getChannel('kanal',true);
          const role=interaction.options.getRole('teamrolle');
          upsertGuild(interaction.guildId,interaction.guild.name);
          const settings=settingsFor(interaction.guildId);
          settings.suggestionChannelId=channel.id;
          settings.suggestionTeamRoleId=role?.id||null;
          db.prepare('UPDATE guilds SET settings=? WHERE guild_id=?').run(JSON.stringify(settings),interaction.guildId);
          return interaction.reply({content:`Vorschlagskanal gespeichert: ${channel}.`,ephemeral:true});
        }
        if(interaction.commandName==='suggestion-status'){
          const id=interaction.options.getInteger('id',true);
          const next=interaction.options.getString('status',true);
          const row=db.prepare('SELECT * FROM suggestions WHERE guild_id=? AND id=?').get(interaction.guildId,id);
          if(!row) return interaction.reply({content:'Vorschlag nicht gefunden.',ephemeral:true});
          db.prepare('UPDATE suggestions SET status=?,updated_at=? WHERE guild_id=? AND id=?').run(next,new Date().toISOString(),interaction.guildId,id);
          const channel=await interaction.guild.channels.fetch(row.channel_id).catch(()=>null);
          const message=channel?.messages?await channel.messages.fetch(row.message_id).catch(()=>null):null;
          if(message) await message.edit({embeds:[embed(interaction.guildId,{...row,status:next})]}).catch(console.error);
          return interaction.reply({content:`Vorschlag #${id}: ${labels[next]}.`,ephemeral:true});
        }
        const settings=settingsFor(interaction.guildId);
        if(!settings.suggestionChannelId) return interaction.reply({content:'Das Team muss zuerst /setup unter Vorschläge einrichten.',ephemeral:true});
        const channel=await interaction.guild.channels.fetch(settings.suggestionChannelId).catch(()=>null);
        if(!channel?.isTextBased()||typeof channel.send!=='function') return interaction.reply({content:'Der Vorschlagskanal ist nicht verfügbar.',ephemeral:true});
        await interaction.deferReply({ephemeral:true});
        const text=interaction.options.getString('text',true).trim();
        const now=new Date().toISOString();
        const result=db.prepare(`INSERT INTO suggestions(guild_id,author_id,channel_id,content,status,created_at,updated_at) VALUES(?,?,?,?,'open',?,?)`)
          .run(interaction.guildId,interaction.user.id,channel.id,text,now,now);
        const id=Number(result.lastInsertRowid);
        try{
          const role=settings.suggestionTeamRoleId;
          const message=await channel.send({
            content:role?`<@&${role}> Neuer Vorschlag #${id}`:undefined,
            embeds:[embed(interaction.guildId,{id,content:text,author_id:interaction.user.id,status:'open'})],
            allowedMentions:{roles:role?[role]:[]}
          });
          await message.react('👍');
          await message.react('👎');
          let threadId=null;
          try{const thread=await message.startThread({name:`Diskussion · Vorschlag #${id}`,autoArchiveDuration:1440});threadId=thread.id;}
          catch(error){console.error('[NAVARO] Suggestion thread failed:',error);}
          db.prepare('UPDATE suggestions SET message_id=?,thread_id=? WHERE id=?').run(message.id,threadId,id);
          return interaction.editReply({content:`Vorschlag eingereicht: ${message.url}`});
        }catch(error){db.prepare('DELETE FROM suggestions WHERE id=?').run(id);throw error;}
      }catch(error){
        console.error('[NAVARO] Suggestions module error:',error);
        if(interaction.deferred) await interaction.editReply({content:'Vorschlag konnte nicht gesendet werden. Prüfe Kanalrechte.'}).catch(()=>{});
        else if(!interaction.replied) await interaction.reply({content:'Vorschlag konnte nicht gesendet werden.',ephemeral:true}).catch(()=>{});
      }
    });
  }
};
