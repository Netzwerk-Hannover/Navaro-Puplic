import { Events, SlashCommandBuilder, PermissionFlagsBits } from 'discord.js';
import { isModuleEnabled } from '../core/ModuleManager.js';
import { db, getGuild, upsertGuild } from '../core/Database.js';

const command=new SlashCommandBuilder().setName('automod-config').setDescription('Konfiguriert automatische Nachrichtenfilter')
  .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
  .addBooleanOption(o=>o.setName('links').setDescription('Normale externe Links blockieren').setRequired(false))
  .addBooleanOption(o=>o.setName('einladungen').setDescription('Discord-Einladungslinks blockieren').setRequired(false))
  .addIntegerOption(o=>o.setName('max_erwaehnungen').setDescription('Maximale Erwähnungen pro Nachricht (1–20)').setMinValue(1).setMaxValue(20).setRequired(false))
  .addIntegerOption(o=>o.setName('spam_limit').setDescription('Nachrichten in 5 Sekunden bis zur Spam-Erkennung (3–10)').setMinValue(3).setMaxValue(10).setRequired(false))
  .addStringOption(o=>o.setName('blockwoerter').setDescription('Kommagetrennte Wörter; leerer Wert zum Löschen').setMaxLength(500).setRequired(false))
  .addIntegerOption(o=>o.setName('timeout_minuten').setDescription('Optionaler Timeout bei Spam (0 = deaktiviert)').setMinValue(0).setMaxValue(1440).setRequired(false));

function readSettings(id){try{return JSON.parse(getGuild(id)?.settings||'{}');}catch{return {};}}
const messageBuckets=new Map();
const invitePattern=/\b(?:discord\.gg|discord(?:app)?\.com\/invite)\/[a-z0-9-]+/i;
const linkPattern=/https?:\/\/\S+/i;

async function deleteAndWarn(message,reason){
  await message.delete().catch(()=>{});
  await message.channel.send({content:`<@${message.author.id}> Deine Nachricht wurde durch den AutoMod-Filter entfernt. Grund: **${reason}**.`,allowedMentions:{users:[message.author.id]}})
    .then(sent=>setTimeout(()=>sent.delete().catch(()=>{}),8000)).catch(()=>{});
  const settings=readSettings(message.guild.id);
  if(settings.modLogChannelId){
    const channel=await message.guild.channels.fetch(settings.modLogChannelId).catch(()=>null);
    if(channel?.isTextBased() && typeof channel.send==='function'){
      await channel.send({content:`AutoMod: ${reason}\nNutzer: <@${message.author.id}>\nKanal: <#${message.channelId}>`,allowedMentions:{parse:[]}}).catch(()=>{});
    }
  }
}

export default {
  id:'automod',
  name:'AutoMod',
  description:'Filtert Einladungen, Links, Erwähnungsspam, Spam und konfigurierbare Blockwörter',
  commands:[command.toJSON()],
  async setup(client){
    client.on(Events.InteractionCreate,async interaction=>{
      if(!interaction.isChatInputCommand()||interaction.commandName!=='automod-config') return;
      if(!interaction.inGuild()) return interaction.reply({content:'Nur auf einem Server verfügbar.',ephemeral:true});
      if(!isModuleEnabled(interaction.guildId,'automod')) return interaction.reply({content:'Aktiviere zuerst das AutoMod-Modul über /setup.',ephemeral:true});
      if(!interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) return interaction.reply({content:'Du benötigst „Server verwalten“.',ephemeral:true});
      const values={
        links:interaction.options.getBoolean('links'),
        invites:interaction.options.getBoolean('einladungen'),
        maxMentions:interaction.options.getInteger('max_erwaehnungen'),
        spamLimit:interaction.options.getInteger('spam_limit'),
        blockedWords:interaction.options.getString('blockwoerter'),
        spamTimeoutMinutes:interaction.options.getInteger('timeout_minuten')
      };
      if(Object.values(values).every(value=>value===null)){
        return interaction.reply({content:'Gib mindestens eine Einstellung an. Bestehende Werte bleiben erhalten.',ephemeral:true});
      }
      upsertGuild(interaction.guildId,interaction.guild.name);
      const settings=readSettings(interaction.guildId);
      settings.autoMod ||= {};
      if(values.links!==null) settings.autoMod.blockLinks=values.links;
      if(values.invites!==null) settings.autoMod.blockInvites=values.invites;
      if(values.maxMentions!==null) settings.autoMod.maxMentions=values.maxMentions;
      if(values.spamLimit!==null) settings.autoMod.spamLimit=values.spamLimit;
      if(values.blockedWords!==null) settings.autoMod.blockedWords=values.blockedWords.split(',').map(word=>word.trim().toLocaleLowerCase('de-DE')).filter(Boolean);
      if(values.spamTimeoutMinutes!==null) settings.autoMod.spamTimeoutMinutes=values.spamTimeoutMinutes;
      db.prepare('UPDATE guilds SET settings=? WHERE guild_id=?').run(JSON.stringify(settings),interaction.guildId);
      return interaction.reply({content:'AutoMod-Einstellungen gespeichert. Neue Nachrichten werden entsprechend geprüft.',ephemeral:true});
    });

    client.on(Events.MessageCreate,async message=>{
      if(!message.guild||message.author.bot||message.system||!isModuleEnabled(message.guild.id,'automod')) return;
      const member=message.member;
      if(!member || member.permissions.has(PermissionFlagsBits.Administrator) || member.permissions.has(PermissionFlagsBits.ManageMessages)) return;
      const config=readSettings(message.guild.id).autoMod||{};
      const text=message.content||'';
      const reasonList=[];

      if(config.blockInvites && invitePattern.test(text)) reasonList.push('Discord-Einladungslink');
      if(config.blockLinks && linkPattern.test(text) && !invitePattern.test(text)) reasonList.push('Externer Link');
      if(Number.isInteger(config.maxMentions) && message.mentions.users.size+message.mentions.roles.size>config.maxMentions) reasonList.push('Zu viele Erwähnungen');
      if(Array.isArray(config.blockedWords) && config.blockedWords.some(word=>word && text.toLocaleLowerCase('de-DE').includes(word))) reasonList.push('Blockiertes Wort');

      const now=Date.now();
      const key=`${message.guild.id}:${message.author.id}`;
      const bucket=(messageBuckets.get(key)||[]).filter(timestamp=>now-timestamp<5000);
      bucket.push(now);
      messageBuckets.set(key,bucket);
      const limit=config.spamLimit||6;
      if(bucket.length>=limit) reasonList.push('Nachrichtenspam');

      if(!reasonList.length) return;
      const reason=reasonList[0];
      await deleteAndWarn(message,reason);
      if(reason==='Nachrichtenspam' && config.spamTimeoutMinutes>0 && member.moderatable){
        await member.timeout(config.spamTimeoutMinutes*60000,'NAVARO AutoMod: Nachrichtenspam')
          .catch(error=>console.error('[NAVARO] AutoMod timeout failed:',error));
        messageBuckets.delete(key);
      }
    });
    const cleanup=setInterval(()=>{
      const now=Date.now();
      for(const [key,bucket] of messageBuckets){
        const recent=bucket.filter(timestamp=>now-timestamp<5000);
        if(recent.length) messageBuckets.set(key,recent); else messageBuckets.delete(key);
      }
    },60000);
    cleanup.unref();
  }
};
