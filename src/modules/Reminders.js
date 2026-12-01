import { Events, SlashCommandBuilder, PermissionFlagsBits } from 'discord.js';
import { db } from '../core/Database.js';
import { isModuleEnabled } from '../core/ModuleManager.js';

const create=new SlashCommandBuilder().setName('remind').setDescription('Erstellt eine private Erinnerung')
  .addIntegerOption(o=>o.setName('minuten').setDescription('In wie vielen Minuten?').setMinValue(1).setMaxValue(43200).setRequired(true))
  .addStringOption(o=>o.setName('text').setDescription('Woran soll ich dich erinnern?').setMinLength(2).setMaxLength(500).setRequired(true));
const list=new SlashCommandBuilder().setName('reminders').setDescription('Zeigt deine offenen Erinnerungen');
const cancel=new SlashCommandBuilder().setName('reminder-cancel').setDescription('Bricht eine Erinnerung ab')
  .addIntegerOption(o=>o.setName('id').setDescription('Erinnerungs-ID').setMinValue(1).setRequired(true));

let sweepActive=false;
async function sweep(client){
  if(sweepActive) return;
  sweepActive=true;
  try{
    const rows=db.prepare("SELECT * FROM reminders WHERE status='pending' AND remind_at<=? ORDER BY remind_at LIMIT 50")
      .all(new Date().toISOString());
    for(const row of rows){
      if(!isModuleEnabled(row.guild_id,'reminders')) continue;
      const user=await client.users.fetch(row.user_id).catch(()=>null);
      if(!user){
        db.prepare("UPDATE reminders SET status='failed' WHERE id=? AND status='pending'").run(row.id);
        continue;
      }
      try{
        const guild=client.guilds.cache.get(row.guild_id);
        await user.send(`⏰ **Deine NAVARO-Erinnerung**${guild?' aus '+guild.name:''}\n\n${row.message}`);
        db.prepare("UPDATE reminders SET status='sent',sent_at=? WHERE id=? AND status='pending'").run(new Date().toISOString(),row.id);
      }catch(error){
        console.error('[NAVARO] Reminder DM delivery failed:',error);
        db.prepare("UPDATE reminders SET status='failed' WHERE id=? AND status='pending'").run(row.id);
      }
    }
  }finally{sweepActive=false;}
}
export default {
  id:'reminders',
  name:'Erinnerungen',
  description:'Persönliche Erinnerungen per DM mit dauerhafter Speicherung und Abbruch',
  commands:[create.toJSON(),list.toJSON(),cancel.toJSON()],
  async setup(client){
    client.on(Events.InteractionCreate,async interaction=>{
      if(!interaction.isChatInputCommand()||!['remind','reminders','reminder-cancel'].includes(interaction.commandName)) return;
      if(!interaction.inGuild()) return interaction.reply({content:'Erinnerungen müssen auf dem gewünschten Server erstellt werden.',ephemeral:true});
      if(!isModuleEnabled(interaction.guildId,'reminders')) return interaction.reply({content:'Aktiviere zuerst das Erinnerungsmodul über /setup.',ephemeral:true});
      try{
        if(interaction.commandName==='remind'){
          const minutes=interaction.options.getInteger('minuten',true);
          const text=interaction.options.getString('text',true).trim();
          const pending=db.prepare("SELECT COUNT(*) AS count FROM reminders WHERE guild_id=? AND user_id=? AND status='pending'")
            .get(interaction.guildId,interaction.user.id).count;
          if(pending>=10) return interaction.reply({content:'Du hast bereits zehn offene Erinnerungen auf diesem Server. Lösche zuerst eine davon.',ephemeral:true});
          const when=new Date(Date.now()+minutes*60000);
          const result=db.prepare(`INSERT INTO reminders(guild_id,user_id,channel_id,message,remind_at,status,created_at)
            VALUES(?,?,?,?,?,'pending',?)`).run(interaction.guildId,interaction.user.id,interaction.channelId,text,when.toISOString(),new Date().toISOString());
          return interaction.reply({content:`Erinnerung #${result.lastInsertRowid} gespeichert. Ich schreibe dir <t:${Math.floor(when.getTime()/1000)}:R> per DM.`,ephemeral:true});
        }
        if(interaction.commandName==='reminders'){
          const rows=db.prepare("SELECT id,message,remind_at FROM reminders WHERE guild_id=? AND user_id=? AND status='pending' ORDER BY remind_at LIMIT 10")
            .all(interaction.guildId,interaction.user.id);
          const description=rows.length?rows.map(row=>`**#${row.id}** · <t:${Math.floor(new Date(row.remind_at).getTime()/1000)}:R>\n${row.message}`).join('\n\n'):'Du hast keine offenen Erinnerungen.';
          return interaction.reply({content:description.slice(0,1900),ephemeral:true});
        }
        const id=interaction.options.getInteger('id',true);
        const result=db.prepare("UPDATE reminders SET status='cancelled' WHERE guild_id=? AND user_id=? AND id=? AND status='pending'")
          .run(interaction.guildId,interaction.user.id,id);
        return interaction.reply({content:result.changes?`Erinnerung #${id} abgebrochen.`:'Offene Erinnerung nicht gefunden.',ephemeral:true});
      }catch(error){
        console.error('[NAVARO] Reminder module error:',error);
        if(!interaction.replied) await interaction.reply({content:'Erinnerung konnte nicht verarbeitet werden.',ephemeral:true}).catch(()=>{});
      }
    });
    void sweep(client);
    const timer=setInterval(()=>{void sweep(client);},15000);
    timer.unref();
  }
};
