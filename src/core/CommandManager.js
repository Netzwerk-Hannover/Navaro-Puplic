import { REST, Routes, SlashCommandBuilder, PermissionFlagsBits } from 'discord.js';
import { getModules } from './ModuleManager.js';
import { upsertGuild, db } from './Database.js';
const setup = new SlashCommandBuilder().setName('setup').setDescription('NAVARO: Servermodule einrichten').setDefaultMemberPermissions(PermissionFlagsBits.Administrator);
const help = new SlashCommandBuilder().setName('help').setDescription('Zeigt NAVARO-Informationen');
const owner = new SlashCommandBuilder().setName('owner').setDescription('NAVARO Owner-Verwaltung').addSubcommand(s=>s.setName('lock').setDescription('Server sperren').addStringOption(o=>o.setName('server_id').setDescription('Discord Server-ID').setRequired(true))).addSubcommand(s=>s.setName('unlock').setDescription('Server entsperren').addStringOption(o=>o.setName('server_id').setDescription('Discord Server-ID').setRequired(true))).addSubcommand(s=>s.setName('disablemodules').setDescription('Alle Module deaktivieren').addStringOption(o=>o.setName('server_id').setDescription('Discord Server-ID').setRequired(true))).addSubcommand(s=>s.setName('leave').setDescription('Bot aus Server entfernen').addStringOption(o=>o.setName('server_id').setDescription('Discord Server-ID').setRequired(true)));
export async function registerCommands(client) {
 const rest=new REST({version:'10'}).setToken(process.env.BOT_TOKEN);
 await rest.put(Routes.applicationCommands(process.env.BOT_CLIENT_ID),{body:[setup.toJSON(),help.toJSON(),owner.toJSON(),...getModules().flatMap(m=>m.commands||[])]});
}
export async function handleCommand(client, i) {
 try {
  if(i.isStringSelectMenu() && i.customId==='navaro:setup:modules') {
   const guild = db.prepare('SELECT locked,modules FROM guilds WHERE guild_id=?').get(i.guildId);
   if(guild?.locked) return i.reply({content:'Dieser Server ist für NAVARO gesperrt.',ephemeral:true});
   const valid = new Set(getModules().map(m=>m.id));
   const selected = i.values.filter(id=>valid.has(id));
   db.prepare('UPDATE guilds SET modules=? WHERE guild_id=?').run(JSON.stringify(selected),i.guildId);
   return i.update({content:`Module gespeichert: ${selected.length ? selected.join(', ') : 'Keine'}\nWeitere Moduleinstellungen folgen über die jeweiligen Setup-Menüs.`,components:[]});
  }
  if(i.commandName==='help') return i.reply({content:'NAVARO Studios · Nutze /setup, um Servermodule einzurichten.',ephemeral:true});
  if(i.commandName==='setup') {
   if(!i.memberPermissions?.has(PermissionFlagsBits.Administrator)) return i.reply({content:'Du benötigst Administratorrechte.',ephemeral:true});
   upsertGuild(i.guildId,i.guild.name);
   const choices=getModules().slice(0,25).map(m=>({label:m.name, value:m.id, description:m.description?.slice(0,100)||m.name}));
   const { ActionRowBuilder, StringSelectMenuBuilder }=await import('discord.js');
   const row=new ActionRowBuilder().addComponents(new StringSelectMenuBuilder().setCustomId('navaro:setup:modules').setPlaceholder('Module auswählen').setMinValues(0).setMaxValues(Math.min(choices.length,25)).addOptions(choices));
   return i.reply({content:'Wähle die Module für diesen Server. Du kannst das Setup später erneut öffnen.',components:[row],ephemeral:true});
  }
  if(i.commandName==='owner') {
   if(i.user.id!==process.env.BOT_OWNER_ID) return i.reply({content:'Nur der Bot-Owner darf diesen Command verwenden.',ephemeral:true});
   const id=i.options.getString('server_id'); const sub=i.options.getSubcommand();
   if(!client.guilds.cache.has(id)) return i.reply({content:'Der Bot ist nicht in diesem Server.',ephemeral:true});\n   if(sub==='lock') db.prepare('UPDATE guilds SET locked=1 WHERE guild_id=?').run(id);
   if(sub==='unlock') db.prepare('UPDATE guilds SET locked=0 WHERE guild_id=?').run(id);
   if(sub==='disablemodules') db.prepare("UPDATE guilds SET modules='[]' WHERE guild_id=?").run(id);
   if(sub==='leave') { const g=client.guilds.cache.get(id); if(!g) return i.reply({content:'Server nicht gefunden.',ephemeral:true}); await g.leave(); }
   return i.reply({content:'Owner-Aktion ausgeführt.',ephemeral:true});
  }
 } catch(error) { console.error('[NAVARO] Command error:',error); if(!i.replied&&!i.deferred) await i.reply({content:'Ein Fehler ist aufgetreten. Das Ereignis wurde protokolliert.',ephemeral:true}).catch(()=>{}); }
}
