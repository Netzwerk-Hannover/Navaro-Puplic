import { Events, SlashCommandBuilder, PermissionFlagsBits, ChannelType, EmbedBuilder } from 'discord.js';
import { randomInt } from 'node:crypto';
import { db, getGuild } from '../core/Database.js';
import { isModuleEnabled } from '../core/ModuleManager.js';

const rank=new SlashCommandBuilder().setName('rank').setDescription('Zeigt XP, Level und Nachrichten eines Mitglieds')
  .addUserOption(o=>o.setName('nutzer').setDescription('Optionales Mitglied').setRequired(false));
const top=new SlashCommandBuilder().setName('level-top').setDescription('Zeigt die XP-Rangliste dieses Servers');
const config=new SlashCommandBuilder().setName('level-config').setDescription('Konfiguriert Levelaufstiegsnachrichten')
  .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
  .addChannelOption(o=>o.setName('kanal').setDescription('Kanal für Levelaufstiege').addChannelTypes(ChannelType.GuildText).setRequired(false));

function settingsFor(id){try{return JSON.parse(getGuild(id)?.settings||'{}');}catch{return {};}}
function levelForXp(xp){return Math.floor(Math.sqrt(Math.max(0,xp)/100));}
function progress(xp,level){
  const current=xp-100*level*level;
  const needed=100*((level+1)*(level+1)-level*level);
  return {current,needed,percent:Math.floor(current/needed*100)};
}
function ensureStats(guildId,userId){
  const now=new Date().toISOString();
  db.prepare(`INSERT INTO member_stats(guild_id,user_id,total_xp,level,messages,updated_at)
    VALUES(?,?,0,0,0,?) ON CONFLICT(guild_id,user_id) DO NOTHING`).run(guildId,userId,now);
  return db.prepare('SELECT * FROM member_stats WHERE guild_id=? AND user_id=?').get(guildId,userId);
}
async function announce(guild,guildId,userId,level){
  const channelId=settingsFor(guildId).levelChannelId;
  if(!channelId) return;
  const channel=await guild.channels.fetch(channelId).catch(()=>null);
  if(!channel?.isTextBased()||typeof channel.send!=='function') return;
  const embed=new EmbedBuilder().setTitle('Levelaufstieg!').setDescription('Glückwunsch <@'+userId+'>! Du hast Level **'+level+'** erreicht.');
  await channel.send({embeds:[embed],allowedMentions:{users:[userId]}}).catch(error=>console.error('[NAVARO] Level announcement failed:',error));
}
export default {
  id:'leveling',
  name:'XP & Level',
  description:'Servergetrennte XP, Nachrichten-Cooldown, Rangprofile und Rangliste',
  commands:[rank.toJSON(),top.toJSON(),config.toJSON()],
  async setup(client){
    client.on(Events.InteractionCreate,async interaction=>{
      if(!interaction.isChatInputCommand()||!['rank','level-top','level-config'].includes(interaction.commandName)) return;
      if(!interaction.inGuild()) return interaction.reply({content:'Nur auf einem Server verfügbar.',ephemeral:true});
      if(!isModuleEnabled(interaction.guildId,'leveling')) return interaction.reply({content:'Aktiviere zuerst das Levelsystem über /setup.',ephemeral:true});
      try{
        if(interaction.commandName==='level-config'){
          if(!interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) return interaction.reply({content:'Du benötigst „Server verwalten“.',ephemeral:true});
          const channel=interaction.options.getChannel('kanal');
          const settings=settingsFor(interaction.guildId);
          settings.levelChannelId=channel?.id||null;
          db.prepare('UPDATE guilds SET settings=? WHERE guild_id=?').run(JSON.stringify(settings),interaction.guildId);
          return interaction.reply({content:channel?'Levelaufstiege werden in '+channel+' gemeldet.':'Levelaufstiegsnachrichten deaktiviert.',ephemeral:true});
        }
        if(interaction.commandName==='level-top'){
          const rows=db.prepare('SELECT user_id,total_xp,level FROM member_stats WHERE guild_id=? ORDER BY total_xp DESC LIMIT 10').all(interaction.guildId);
          const description=rows.length?rows.map((row,index)=>'**'+(index+1)+'.** <@'+row.user_id+'> · Level '+row.level+' · '+row.total_xp.toLocaleString('de-DE')+' XP').join('\n'):'Noch keine XP-Daten vorhanden.';
          return interaction.reply({embeds:[new EmbedBuilder().setTitle('Level-Rangliste').setDescription(description)],ephemeral:true});
        }
        const target=interaction.options.getUser('nutzer')||interaction.user;
        const stats=ensureStats(interaction.guildId,target.id);
        const status=progress(stats.total_xp,stats.level);
        const embed=new EmbedBuilder().setTitle('Levelprofil').setDescription('Mitglied: <@'+target.id+'>')
          .setThumbnail(target.displayAvatarURL({extension:'png',size:256}))
          .addFields(
            {name:'Level',value:String(stats.level),inline:true},
            {name:'Gesamt-XP',value:stats.total_xp.toLocaleString('de-DE'),inline:true},
            {name:'Nachrichten',value:stats.messages.toLocaleString('de-DE'),inline:true},
            {name:'Fortschritt',value:status.current+'/'+status.needed+' XP · '+status.percent+'%',inline:false}
          );
        return interaction.reply({embeds:[embed],ephemeral:true});
      }catch(error){
        console.error('[NAVARO] Level command error:',error);
        if(!interaction.replied) await interaction.reply({content:'Leveldaten konnten nicht geladen werden.',ephemeral:true}).catch(()=>{});
      }
    });
    client.on(Events.MessageCreate,async message=>{
      if(!message.guild||message.author.bot||message.system||!isModuleEnabled(message.guild.id,'leveling')) return;
      try{
        const previous=ensureStats(message.guild.id,message.author.id);
        const now=Date.now();
        const last=previous.last_xp_at?new Date(previous.last_xp_at).getTime():0;
        const award=now-last>=60000?15+randomInt(11):0;
        const nextXp=previous.total_xp+award;
        const nextLevel=levelForXp(nextXp);
        const timestamp=new Date(now).toISOString();
        db.prepare(`UPDATE member_stats SET total_xp=?,level=?,messages=messages+1,
          last_xp_at=CASE WHEN ? > 0 THEN ? ELSE last_xp_at END,updated_at=?
          WHERE guild_id=? AND user_id=?`).run(nextXp,nextLevel,award,timestamp,timestamp,message.guild.id,message.author.id);
        if(award>0&&nextLevel>previous.level) await announce(message.guild,message.guild.id,message.author.id,nextLevel);
      }catch(error){console.error('[NAVARO] XP message handler failed:',error);}
    });
  }
};
