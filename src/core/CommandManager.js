import { REST, Routes, SlashCommandBuilder, PermissionFlagsBits, ActionRowBuilder, StringSelectMenuBuilder } from 'discord.js';
import { getModules } from './ModuleManager.js';
import { upsertGuild, db } from './Database.js';

const setup = new SlashCommandBuilder().setName('setup').setDescription('NAVARO: Servermodule einrichten').setDefaultMemberPermissions(PermissionFlagsBits.Administrator);
const help = new SlashCommandBuilder().setName('help').setDescription('Zeigt NAVARO-Informationen');
const owner = new SlashCommandBuilder().setName('owner').setDescription('NAVARO Owner-Verwaltung')
 .addSubcommand(s=>s.setName('lock').setDescription('Server sperren').addStringOption(o=>o.setName('server_id').setDescription('Discord Server-ID').setRequired(true)))
 .addSubcommand(s=>s.setName('unlock').setDescription('Server entsperren').addStringOption(o=>o.setName('server_id').setDescription('Discord Server-ID').setRequired(true)))
 .addSubcommand(s=>s.setName('disablemodules').setDescription('Alle Module deaktivieren').addStringOption(o=>o.setName('server_id').setDescription('Discord Server-ID').setRequired(true)))
 .addSubcommand(s=>s.setName('leave').setDescription('Bot aus Server entfernen').addStringOption(o=>o.setName('server_id').setDescription('Discord Server-ID').setRequired(true)));

export async function registerCommands(client) {
 const rest = new REST({version:'10'}).setToken(process.env.BOT_TOKEN);
 const commands = [setup.toJSON(), help.toJSON(), owner.toJSON(), ...getModules().flatMap(m=>m.commands||[])];
 await rest.put(Routes.applicationCommands(process.env.BOT_CLIENT_ID), {body:commands});
 console.log(`[NAVARO] ${commands.length} globale Commands registriert.`);
}
export async function handleCommand(client, i) {
 try {
  if(i.isStringSelectMenu() && i.customId==='navaro:setup:modules') {
   if(!i.guildId) return i.reply({content:'Nur auf einem Server nutzbar.',ephemeral:true});
   const guild = db.prepare('SELECT locked FROM guilds WHERE guild_id=?').get(i.guildId);
   if(guild?.locked) return i.reply({content:'Dieser Server ist für NAVARO gesperrt.',ephemeral:true});
   if(!i.memberPermissions?.has(PermissionFlagsBits.Administrator)) return i.reply({content:'Du benötigst Administratorrechte.',ephemeral:true});
   const valid = new Set(getModules().map(m=>m.id));
   const selected = [...new Set(i.values.filter(id=>valid.has(id)))];
   upsertGuild(i.guildId,i.guild?.name || 'Unbekannter Server');
   db.prepare('UPDATE guilds SET modules=? WHERE guild_id=?').run(JSON.stringify(selected),i.guildId);
   return i.update({content:`Module gespeichert: ${selected.length ? selected.join(', ') : 'Keine'}`,components:[]});
  }
  if(!i.isChatInputCommand()) return;
  if(i.commandName==='help') return i.reply({content:'**NAVARO Studios**\nNutze /setup, um verfügbare Servermodule auszuwählen. Die Einrichtung ist serverbezogen.',ephemeral:true});
  if(i.commandName==='setup') {
   if(!i.inGuild()) return i.reply({content:'Nur auf einem Server nutzbar.',ephemeral:true});
   if(!i.memberPermissions?.has(PermissionFlagsBits.Administrator)) return i.reply({content:'Du benötigst Administratorrechte.',ephemeral:true});
   const currentGuild=db.prepare('SELECT locked FROM guilds WHERE guild_id=?').get(i.guildId);
   if(currentGuild?.locked) return i.reply({content:'Dieser Server ist für NAVARO gesperrt.',ephemeral:true});
   upsertGuild(i.guildId,i.guild.name);
   const choices=getModules().slice(0,25).map(m=>({label:m.name.slice(0,100),value:m.id,description:(m.description||m.name).slice(0,100)}));
   if(!choices.length) return i.reply({content:'Aktuell sind keine Module verfügbar.',ephemeral:true});
   const row=new ActionRowBuilder().addComponents(new StringSelectMenuBuilder().setCustomId('navaro:setup:modules').setPlaceholder('Module auswählen').setMinValues(0).setMaxValues(choices.length).addOptions(choices));
   return i.reply({content:'Wähle die Module für diesen Server. Eine erneute Auswahl ersetzt die bisherige Auswahl.',components:[row],ephemeral:true});
  }
  if(i.commandName==='owner') {
   if(i.user.id!==process.env.BOT_OWNER_ID) return i.reply({content:'Nur der Bot-Owner darf diesen Command verwenden.',ephemeral:true});
   const id=i.options.getString('server_id'); const sub=i.options.getSubcommand();
   const target=client.guilds.cache.get(id);
   if(!target) return i.reply({content:'Der Bot ist nicht in diesem Server.',ephemeral:true});
   upsertGuild(id,target.name);
   if(sub==='lock') db.prepare('UPDATE guilds SET locked=1 WHERE guild_id=?').run(id);
   else if(sub==='unlock') db.prepare('UPDATE guilds SET locked=0 WHERE guild_id=?').run(id);
   else if(sub==='disablemodules') db.prepare("UPDATE guilds SET modules='[]' WHERE guild_id=?").run(id);
   else if(sub==='leave') { await target.leave(); return i.reply({content:'Bot hat den Server verlassen.',ephemeral:true}); }
   return i.reply({content:'Owner-Aktion ausgeführt.',ephemeral:true});
  }
 } catch(error) {
  console.error('[NAVARO] Command error:',error);
  if(!i.replied&&!i.deferred) await i.reply({content:'Ein Fehler ist aufgetreten. Das Ereignis wurde protokolliert.',ephemeral:true}).catch(()=>{});
 }
}
