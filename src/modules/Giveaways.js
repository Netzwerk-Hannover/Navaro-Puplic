import { Events, SlashCommandBuilder, PermissionFlagsBits, EmbedBuilder } from 'discord.js';
import { randomInt } from 'node:crypto';
import { db } from '../core/Database.js';
import { isModuleEnabled } from '../core/ModuleManager.js';

const command=new SlashCommandBuilder().setName('giveaway').setDescription('Verwaltet Server-Gewinnspiele')
  .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
  .addSubcommand(s=>s.setName('start').setDescription('Startet ein Gewinnspiel')
    .addStringOption(o=>o.setName('preis').setDescription('Zu gewinnender Preis').setMaxLength(200).setRequired(true))
    .addIntegerOption(o=>o.setName('minuten').setDescription('Laufzeit in Minuten').setMinValue(1).setMaxValue(10080).setRequired(true))
    .addIntegerOption(o=>o.setName('gewinner').setDescription('Anzahl der Gewinner').setMinValue(1).setMaxValue(20).setRequired(false)))
  .addSubcommand(s=>s.setName('end').setDescription('Beendet ein Gewinnspiel vorzeitig')
    .addIntegerOption(o=>o.setName('id').setDescription('Gewinnspiel-ID').setMinValue(1).setRequired(true)));

const reaction='🎉';
const ending=new Set();
function embed(row,ended=false,winners=[]){
  const description=ended
    ?(winners.length?`Gewinner: ${winners.map(id=>`<@${id}>`).join(', ')}`:'Es gab keine gültigen Teilnehmer.')
    :`Reagiere mit ${reaction}, um teilzunehmen.\nEndet <t:${Math.floor(new Date(row.ends_at).getTime()/1000)}:R>.`;
  return new EmbedBuilder().setTitle(ended?'Gewinnspiel beendet':'🎉 Gewinnspiel')
    .setDescription(`**Preis:** ${row.prize}\n\n${description}`)
    .addFields({name:'Gewinnerplätze',value:String(row.winners_count),inline:true},{name:'Gewinnspiel-ID',value:`#${row.id}`,inline:true})
    .setTimestamp();
}
async function finish(client,row){
  if(row.status!=='open'||ending.has(row.id)) return false;
  ending.add(row.id);
  try{
    const guild=await client.guilds.fetch(row.guild_id).catch(()=>null);
    const channel=guild?await guild.channels.fetch(row.channel_id).catch(()=>null):null;
    const message=channel?.messages?await channel.messages.fetch(row.message_id).catch(()=>null):null;
    let winners=[];
    if(message){
      const reactionObject=message.reactions.cache.get(reaction);
      if(reactionObject){
        const users=await reactionObject.users.fetch().catch(()=>null);
        const participants=users?[...users.values()].filter(user=>!user.bot):[];
        const pool=[...participants];
        const count=Math.min(row.winners_count,pool.length);
        for(let i=0;i<count;i++){
          const index=randomInt(pool.length);
          winners.push(pool.splice(index,1)[0].id);
        }
      }
      await message.edit({embeds:[embed(row,true,winners)]}).catch(error=>console.error('[NAVARO] Giveaway edit failed:',error));
      if(winners.length){
        await channel.send({content:`🎉 Glückwunsch ${winners.map(id=>`<@${id}>`).join(', ')}! Ihr habt **${row.prize}** gewonnen.`,allowedMentions:{users:winners}})
          .catch(error=>console.error('[NAVARO] Giveaway winner message failed:',error));
      }else{
        await channel.send({content:`Das Gewinnspiel **${row.prize}** ist beendet. Es gab keine Teilnehmer.`}).catch(()=>{});
      }
    }
    db.prepare("UPDATE giveaways SET status='ended',ended_at=? WHERE id=? AND status='open'").run(new Date().toISOString(),row.id);
    return true;
  }finally{ending.delete(row.id);}
}
export default {
  id:'giveaways',
  name:'Gewinnspiele',
  description:'Gewinnspiele mit Reaktion, mehreren Gewinnern und automatischer Auslosung',
  commands:[command.toJSON()],
  async setup(client){
    client.on(Events.InteractionCreate,async interaction=>{
      if(!interaction.isChatInputCommand()||interaction.commandName!=='giveaway') return;
      if(!interaction.inGuild()) return interaction.reply({content:'Nur auf einem Server verfügbar.',ephemeral:true});
      if(!isModuleEnabled(interaction.guildId,'giveaways')) return interaction.reply({content:'Aktiviere zuerst das Gewinnspiel-Modul über /setup.',ephemeral:true});
      if(!interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) return interaction.reply({content:'Du benötigst „Server verwalten“.',ephemeral:true});
      try{
        const action=interaction.options.getSubcommand();
        if(action==='end'){
          const id=interaction.options.getInteger('id',true);
          const row=db.prepare("SELECT * FROM giveaways WHERE guild_id=? AND id=? AND status='open'").get(interaction.guildId,id);
          if(!row) return interaction.reply({content:'Offenes Gewinnspiel nicht gefunden.',ephemeral:true});
          await interaction.deferReply({ephemeral:true});
          await finish(client,row);
          return interaction.editReply({content:`Gewinnspiel #${id} beendet.`});
        }
        const prize=interaction.options.getString('preis',true).trim();
        const minutes=interaction.options.getInteger('minuten',true);
        const winners=interaction.options.getInteger('gewinner')||1;
        const endsAt=new Date(Date.now()+minutes*60000).toISOString();
        await interaction.deferReply({ephemeral:true});
        const draft={id:0,prize,winners_count:winners,ends_at:endsAt};
        const message=await interaction.channel.send({embeds:[embed(draft)],allowedMentions:{parse:[]}});
        try{
          await message.react(reaction);
          const result=db.prepare(`INSERT INTO giveaways(guild_id,channel_id,message_id,created_by,prize,winners_count,ends_at,status,created_at)
            VALUES(?,?,?,?,?,?,?,'open',?)`).run(interaction.guildId,interaction.channelId,message.id,interaction.user.id,prize,winners,endsAt,new Date().toISOString());
          const id=Number(result.lastInsertRowid);
          await message.edit({embeds:[embed({...draft,id})]});
          return interaction.editReply({content:`Gewinnspiel #${id} gestartet: ${message.url}`});
        }catch(error){await message.delete().catch(()=>{});throw error;}
      }catch(error){
        console.error('[NAVARO] Giveaway module error:',error);
        if(interaction.deferred) await interaction.editReply({content:'Gewinnspiel fehlgeschlagen. Prüfe Nachrichten- und Reaktionsrechte.'}).catch(()=>{});
        else if(!interaction.replied) await interaction.reply({content:'Gewinnspiel fehlgeschlagen.',ephemeral:true}).catch(()=>{});
      }
    });
    const sweep=async()=>{
      const rows=db.prepare("SELECT * FROM giveaways WHERE status='open' AND ends_at<=?").all(new Date().toISOString());
      for(const row of rows){try{await finish(client,row);}catch(error){console.error('[NAVARO] Giveaway auto-end failed:',error);}}
    };
    void sweep();
    const timer=setInterval(()=>{void sweep();},30000);
    timer.unref();
  }
};
