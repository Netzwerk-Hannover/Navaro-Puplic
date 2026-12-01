import { Events, SlashCommandBuilder, PermissionFlagsBits, EmbedBuilder } from 'discord.js';
import { db } from '../core/Database.js';
import { isModuleEnabled } from '../core/ModuleManager.js';

const emojis=['1️⃣','2️⃣','3️⃣','4️⃣','5️⃣'];
const create=new SlashCommandBuilder().setName('poll').setDescription('Erstellt eine Abstimmung')
  .addStringOption(o=>o.setName('frage').setDescription('Abstimmungsfrage').setMaxLength(220).setRequired(true))
  .addStringOption(o=>o.setName('option1').setDescription('Antwort 1').setMaxLength(80).setRequired(true))
  .addStringOption(o=>o.setName('option2').setDescription('Antwort 2').setMaxLength(80).setRequired(true))
  .addStringOption(o=>o.setName('option3').setDescription('Antwort 3').setMaxLength(80).setRequired(false))
  .addStringOption(o=>o.setName('option4').setDescription('Antwort 4').setMaxLength(80).setRequired(false))
  .addStringOption(o=>o.setName('option5').setDescription('Antwort 5').setMaxLength(80).setRequired(false))
  .addIntegerOption(o=>o.setName('dauer').setDescription('Laufzeit in Minuten, Standard 1440').setMinValue(1).setMaxValue(10080).setRequired(false));
const close=new SlashCommandBuilder().setName('poll-close').setDescription('Beendet eine Abstimmung')
  .setDefaultMemberPermissions(PermissionFlagsBits.ManageMessages)
  .addStringOption(o=>o.setName('nachrichten_id').setDescription('ID der Abstimmungsnachricht').setMinLength(17).setMaxLength(20).setRequired(true));
const closing=new Set();
function makeEmbed(poll,counts=null){
  const options=JSON.parse(poll.options);
  const fields=options.map((option,index)=>({name:`${emojis[index]} ${option}`,value:counts?`${counts[index]||0} Stimme(n)`:'Stimme mit der Reaktion ab',inline:false}));
  return new EmbedBuilder().setTitle(poll.status==='open'?'Abstimmung':'Abstimmung beendet')
    .setDescription(poll.question).addFields(...fields,
      {name:'Status',value:poll.status==='open'?'Läuft':'Beendet',inline:true},
      {name:'Ende',value:poll.ends_at?`<t:${Math.floor(new Date(poll.ends_at).getTime()/1000)}:R>`:'Manuell',inline:true});
}
async function countsFor(message,options){
  const counts=[];
  for(let i=0;i<options.length;i++){
    const reaction=message.reactions.cache.get(emojis[i]);
    if(!reaction){counts.push(0);continue;}
    const users=await reaction.users.fetch().catch(()=>null);
    counts.push(users?users.filter(user=>!user.bot).size:Math.max(0,reaction.count-1));
  }
  return counts;
}
async function finish(client,poll){
  if(poll.status!=='open'||closing.has(poll.id)) return false;
  closing.add(poll.id);
  try{
    const guild=await client.guilds.fetch(poll.guild_id).catch(()=>null);
    const channel=guild?await guild.channels.fetch(poll.channel_id).catch(()=>null):null;
    const message=channel?.messages?await channel.messages.fetch(poll.message_id).catch(()=>null):null;
    if(message){
      const options=JSON.parse(poll.options);
      const counts=await countsFor(message,options);
      await message.edit({embeds:[makeEmbed({...poll,status:'closed'},counts)]}).catch(error=>console.error('[NAVARO] Poll update failed:',error));
    }
    db.prepare("UPDATE polls SET status='closed',closed_at=? WHERE id=? AND status='open'").run(new Date().toISOString(),poll.id);
    return true;
  }finally{closing.delete(poll.id);}
}
export default {
  id:'polls',
  name:'Umfragen',
  description:'Mehrfachoptionen-Umfragen mit Reaktionsabstimmung und automatischem Ende',
  commands:[create.toJSON(),close.toJSON()],
  async setup(client){
    client.on(Events.InteractionCreate,async interaction=>{
      if(!interaction.isChatInputCommand()||!['poll','poll-close'].includes(interaction.commandName)) return;
      if(!interaction.inGuild()) return interaction.reply({content:'Nur auf einem Server verfügbar.',ephemeral:true});
      if(!isModuleEnabled(interaction.guildId,'polls')) return interaction.reply({content:'Aktiviere zuerst das Umfragen-Modul über /setup.',ephemeral:true});
      try{
        if(interaction.commandName==='poll-close'){
          if(!interaction.memberPermissions?.has(PermissionFlagsBits.ManageMessages)) return interaction.reply({content:'Du benötigst „Nachrichten verwalten“.',ephemeral:true});
          const messageId=interaction.options.getString('nachrichten_id',true);
          const poll=db.prepare("SELECT * FROM polls WHERE guild_id=? AND message_id=? AND status='open'").get(interaction.guildId,messageId);
          if(!poll) return interaction.reply({content:'Keine offene Abstimmung mit dieser ID gefunden.',ephemeral:true});
          await interaction.deferReply({ephemeral:true});
          await finish(client,poll);
          return interaction.editReply({content:'Abstimmung beendet.'});
        }
        const question=interaction.options.getString('frage',true).trim();
        const options=['option1','option2','option3','option4','option5'].map(key=>interaction.options.getString(key)).filter(value=>value?.trim()).map(value=>value.trim());
        if(options.length<2) return interaction.reply({content:'Mindestens zwei Antwortmöglichkeiten erforderlich.',ephemeral:true});
        if(new Set(options.map(value=>value.toLocaleLowerCase('de-DE'))).size!==options.length) return interaction.reply({content:'Antwortmöglichkeiten müssen unterschiedlich sein.',ephemeral:true});
        if(!interaction.channel?.isTextBased()||typeof interaction.channel.send!=='function') return interaction.reply({content:'Erstelle die Umfrage in einem Textkanal.',ephemeral:true});
        await interaction.deferReply({ephemeral:true});
        const duration=interaction.options.getInteger('dauer')||1440;
        const endsAt=new Date(Date.now()+duration*60000).toISOString();
        const draft={question,options:JSON.stringify(options),status:'open',ends_at:endsAt};
        const message=await interaction.channel.send({embeds:[makeEmbed(draft)],allowedMentions:{parse:[]}});
        try{
          for(let index=0;index<options.length;index++) await message.react(emojis[index]);
          const result=db.prepare(`INSERT INTO polls(guild_id,channel_id,message_id,created_by,question,options,ends_at,status,created_at)
            VALUES(?,?,?,?,?,?,?,'open',?)`).run(interaction.guildId,interaction.channelId,message.id,interaction.user.id,question,JSON.stringify(options),endsAt,new Date().toISOString());
          return interaction.editReply({content:`Umfrage #${result.lastInsertRowid} erstellt: ${message.url}`});
        }catch(error){await message.delete().catch(()=>{});throw error;}
      }catch(error){
        console.error('[NAVARO] Poll module error:',error);
        if(interaction.deferred) await interaction.editReply({content:'Umfrage konnte nicht verarbeitet werden. Prüfe Nachrichten- und Reaktionsrechte.'}).catch(()=>{});
        else if(!interaction.replied) await interaction.reply({content:'Umfrage fehlgeschlagen.',ephemeral:true}).catch(()=>{});
      }
    });
    const sweep=async()=>{
      const rows=db.prepare("SELECT * FROM polls WHERE status='open' AND ends_at<=?").all(new Date().toISOString());
      for(const row of rows){try{await finish(client,row);}catch(error){console.error('[NAVARO] Poll auto-close failed:',error);}}
    };
    void sweep();
    const timer=setInterval(()=>{void sweep();},60000);
    timer.unref();
  }
};
