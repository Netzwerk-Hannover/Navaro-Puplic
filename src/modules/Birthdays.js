import { Events, SlashCommandBuilder, PermissionFlagsBits, ChannelType, EmbedBuilder } from 'discord.js';
import { db, getGuild, upsertGuild } from '../core/Database.js';
import { isModuleEnabled } from '../core/ModuleManager.js';

const userCommand=new SlashCommandBuilder().setName('birthday').setDescription('Verwaltet deinen Geburtstag auf diesem Server')
  .addSubcommand(s=>s.setName('set').setDescription('Geburtstag speichern')
    .addStringOption(o=>o.setName('datum').setDescription('Format TT.MM., zum Beispiel 24.12.').setMinLength(5).setMaxLength(5).setRequired(true)))
  .addSubcommand(s=>s.setName('remove').setDescription('Gespeicherten Geburtstag löschen'))
  .addSubcommand(s=>s.setName('list').setDescription('Nächste Geburtstage anzeigen'));
const configCommand=new SlashCommandBuilder().setName('birthday-config').setDescription('Konfiguriert Geburtstagsnachrichten')
  .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
  .addChannelOption(o=>o.setName('kanal').setDescription('Kanal für Geburtstagsnachrichten').addChannelTypes(ChannelType.GuildText).setRequired(true))
  .addStringOption(o=>o.setName('zeitzone').setDescription('IANA-Zeitzone, Standard Europe/Berlin').setMaxLength(80).setRequired(false));

function settingsFor(id){try{return JSON.parse(getGuild(id)?.settings||'{}');}catch{return {};}}
function parseDate(value){
  const match=/^(0[1-9]|[12][0-9]|3[01])\.(0[1-9]|1[0-2])\.$/.exec(value);
  if(!match) return null;
  const day=Number(match[1]),month=Number(match[2]);
  const check=new Date(Date.UTC(2024,month-1,day));
  if(check.getUTCMonth()!==month-1||check.getUTCDate()!==day) return null;
  return {day,month};
}
function dateParts(timeZone){
  const parts=new Intl.DateTimeFormat('en-GB',{timeZone,year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date());
  const get=type=>Number(parts.find(part=>part.type===type)?.value);
  return {year:get('year'),month:get('month'),day:get('day')};
}
function leap(year){return year%4===0&&(year%100!==0||year%400===0);}
function birthdayInYear(row,year){return row.month===2&&row.day===29&&!leap(year)?{month:2,day:28}:{month:row.month,day:row.day};}
function daysUntil(row,today){
  const current=birthdayInYear(row,today.year);
  let target=Date.UTC(today.year,current.month-1,current.day);
  const base=Date.UTC(today.year,today.month-1,today.day);
  if(target<base){
    const next=birthdayInYear(row,today.year+1);
    target=Date.UTC(today.year+1,next.month-1,next.day);
  }
  return Math.round((target-base)/86400000);
}
let running=false;
async function sweep(client){
  if(running) return;
  running=true;
  try{
    const guildRows=db.prepare('SELECT guild_id,settings FROM guilds').all();
    for(const row of guildRows){
      if(!isModuleEnabled(row.guild_id,'birthdays')) continue;
      let settings;
      try{settings=JSON.parse(row.settings||'{}');}catch{continue;}
      if(!settings.birthdayChannelId) continue;
      const timezone=settings.birthdayTimezone||'Europe/Berlin';
      let today;
      try{today=dateParts(timezone);}catch(error){console.error('[NAVARO] Invalid birthday timezone:',row.guild_id,error);continue;}
      const birthdays=db.prepare('SELECT * FROM birthdays WHERE guild_id=? AND last_year<?').all(row.guild_id,today.year);
      if(!birthdays.length) continue;
      const guild=await client.guilds.fetch(row.guild_id).catch(()=>null);
      if(!guild) continue;
      const channel=await guild.channels.fetch(settings.birthdayChannelId).catch(()=>null);
      if(!channel?.isTextBased()||typeof channel.send!=='function') continue;
      for(const birthday of birthdays){
        const date=birthdayInYear(birthday,today.year);
        if(date.month!==today.month||date.day!==today.day) continue;
        const member=await guild.members.fetch(birthday.user_id).catch(()=>null);
        if(!member){
          db.prepare('UPDATE birthdays SET last_year=? WHERE guild_id=? AND user_id=?').run(today.year,guild.id,birthday.user_id);
          continue;
        }
        try{
          const embed=new EmbedBuilder().setTitle('Alles Gute zum Geburtstag! 🎂')
            .setDescription('Wir wünschen <@'+member.id+'> einen wunderschönen Geburtstag und ein tolles neues Lebensjahr!')
            .setThumbnail(member.user.displayAvatarURL({extension:'png',size:256}));
          await channel.send({embeds:[embed],allowedMentions:{users:[member.id]}});
          db.prepare('UPDATE birthdays SET last_year=? WHERE guild_id=? AND user_id=?').run(today.year,guild.id,birthday.user_id);
        }catch(error){console.error('[NAVARO] Birthday announcement failed:',error);}
      }
    }
  }finally{running=false;}
}
export default {
  id:'birthdays',
  name:'Geburtstage',
  description:'Geburtstage ohne Geburtsjahr speichern und zum lokalen Datum automatisch gratulieren',
  commands:[userCommand.toJSON(),configCommand.toJSON()],
  async setup(client){
    client.on(Events.InteractionCreate,async interaction=>{
      if(!interaction.isChatInputCommand()||!['birthday','birthday-config'].includes(interaction.commandName)) return;
      if(!interaction.inGuild()) return interaction.reply({content:'Nur auf einem Server verfügbar.',ephemeral:true});
      if(!isModuleEnabled(interaction.guildId,'birthdays')) return interaction.reply({content:'Aktiviere zuerst das Geburtstagsmodul über /setup.',ephemeral:true});
      try{
        if(interaction.commandName==='birthday-config'){
          if(!interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) return interaction.reply({content:'Du benötigst „Server verwalten“.',ephemeral:true});
          const channel=interaction.options.getChannel('kanal',true);
          const timezone=interaction.options.getString('zeitzone')||'Europe/Berlin';
          try{new Intl.DateTimeFormat('en-GB',{timeZone:timezone});}catch{return interaction.reply({content:'Ungültige Zeitzone. Nutze eine IANA-Zeitzone wie Europe/Berlin.',ephemeral:true});}
          upsertGuild(interaction.guildId,interaction.guild.name);
          const settings=settingsFor(interaction.guildId);
          settings.birthdayChannelId=channel.id;
          settings.birthdayTimezone=timezone;
          db.prepare('UPDATE guilds SET settings=? WHERE guild_id=?').run(JSON.stringify(settings),interaction.guildId);
          return interaction.reply({content:`Geburtstagsnachrichten werden in ${channel} gesendet. Zeitzone: ${timezone}.`,ephemeral:true});
        }
        const action=interaction.options.getSubcommand();
        if(action==='set'){
          const date=parseDate(interaction.options.getString('datum',true));
          if(!date) return interaction.reply({content:'Ungültiges Datum. Nutze TT.MM., zum Beispiel 24.12.',ephemeral:true});
          db.prepare(`INSERT INTO birthdays(guild_id,user_id,month,day,last_year,created_at)
            VALUES(?,?,?,?,0,?) ON CONFLICT(guild_id,user_id) DO UPDATE SET month=excluded.month,day=excluded.day,last_year=0`)
            .run(interaction.guildId,interaction.user.id,date.month,date.day,new Date().toISOString());
          return interaction.reply({content:'Dein Geburtstag am '+String(date.day).padStart(2,'0')+'.'+String(date.month).padStart(2,'0')+'. wurde gespeichert. Das Geburtsjahr wird nicht gespeichert.',ephemeral:true});
        }
        if(action==='remove'){
          const result=db.prepare('DELETE FROM birthdays WHERE guild_id=? AND user_id=?').run(interaction.guildId,interaction.user.id);
          return interaction.reply({content:result.changes?'Dein Geburtstag wurde gelöscht.':'Du hast keinen Geburtstag gespeichert.',ephemeral:true});
        }
        const timezone=settingsFor(interaction.guildId).birthdayTimezone||'Europe/Berlin';
        const today=dateParts(timezone);
        const rows=db.prepare('SELECT user_id,month,day FROM birthdays WHERE guild_id=?').all(interaction.guildId)
          .map(row=>({...row,days:daysUntil(row,today)}))
          .sort((a,b)=>a.days-b.days).slice(0,15);
        const description=rows.length?rows.map(row=>'<@'+row.user_id+'> · '+String(row.day).padStart(2,'0')+'.'+String(row.month).padStart(2,'0')+'. · in '+row.days+' Tag(en)').join('\n'):'Es wurden noch keine Geburtstage gespeichert.';
        return interaction.reply({embeds:[new EmbedBuilder().setTitle('Gespeicherte Geburtstage').setDescription(description)],ephemeral:true});
      }catch(error){
        console.error('[NAVARO] Birthday module error:',error);
        if(!interaction.replied) await interaction.reply({content:'Geburtstagsaktion fehlgeschlagen.',ephemeral:true}).catch(()=>{});
      }
    });
    void sweep(client);
    const timer=setInterval(()=>{void sweep(client);},60000);
    timer.unref();
  }
};
