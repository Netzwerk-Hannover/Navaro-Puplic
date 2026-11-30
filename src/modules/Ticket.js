import { SlashCommandBuilder, ActionRowBuilder, StringSelectMenuBuilder, ButtonBuilder, ButtonStyle, ChannelType, PermissionFlagsBits, Events } from 'discord.js';
import { isModuleEnabled } from '../core/ModuleManager.js';
import { db, upsertGuild, getGuild } from '../core/Database.js';

const configCommand = new SlashCommandBuilder().setName('ticket-config').setDescription('Ticket-Kategorie konfigurieren').setDefaultMemberPermissions(PermissionFlagsBits.ManageChannels).addChannelOption(o=>o.setName('kategorie').setDescription('Kategorie für Ticketkanäle').addChannelTypes(ChannelType.GuildCategory).setRequired(false));
const panelCommand = new SlashCommandBuilder().setName('ticket-panel').setDescription('Erstellt ein Ticket-Auswahlmenü').setDefaultMemberPermissions(PermissionFlagsBits.ManageChannels);
const openTickets = new Set();

function ticketCategory(guildId) {
  const row=db.prepare('SELECT settings FROM guilds WHERE guild_id=?').get(guildId);
  try { return JSON.parse(row?.settings || '{}').ticketCategoryId || null; } catch { return null; }
}
export default {
 id:'ticket', name:'Tickets', description:'Private Support-Tickets mit Auswahlmenü und Schließen-Funktion',
 commands:[panelCommand.toJSON(),configCommand.toJSON()],
 async setup(client) {
  client.on(Events.InteractionCreate, async interaction => {
   try {
    if (!interaction.inGuild()) return;
    if (interaction.isChatInputCommand() && interaction.commandName==='ticket-config') {\n      if (!isModuleEnabled(interaction.guildId,'ticket')) return interaction.reply({content:'Aktiviere zuerst das Ticket-Modul über /setup.',ephemeral:true});\n      if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageChannels)) return interaction.reply({content:'Du benötigst „Kanäle verwalten“.',ephemeral:true});\n      upsertGuild(interaction.guildId,interaction.guild.name); const current=getGuild(interaction.guildId); const settings=JSON.parse(current.settings||'{}'); settings.ticketCategoryId=interaction.options.getChannel('kategorie')?.id||null; db.prepare('UPDATE guilds SET settings=? WHERE guild_id=?').run(JSON.stringify(settings),interaction.guildId);\n      return interaction.reply({content:settings.ticketCategoryId?'Ticket-Kategorie gespeichert.':'Ticket-Kategorie entfernt; neue Tickets werden ohne Kategorie erstellt.',ephemeral:true});\n    }\n    if (interaction.isChatInputCommand() && interaction.commandName==='ticket-panel') {
      if (!isModuleEnabled(interaction.guildId,'ticket')) return interaction.reply({content:'Das Ticket-Modul ist auf diesem Server nicht aktiviert. Nutze zuerst /setup.',ephemeral:true});
      if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageChannels)) return interaction.reply({content:'Du benötigst „Kanäle verwalten“.',ephemeral:true});
      const row=new ActionRowBuilder().addComponents(new StringSelectMenuBuilder().setCustomId('navaro:ticket:open').setPlaceholder('Ticket-Grund auswählen').addOptions(
       {label:'Support',value:'support',description:'Allgemeine Hilfe und Fragen'},
       {label:'Technisches Problem',value:'technical',description:'Fehler oder technische Schwierigkeiten'},
       {label:'Sonstiges',value:'other',description:'Andere Anliegen'}
      ));
      return interaction.reply({content:'Wähle einen Grund, um ein privates Ticket zu eröffnen.',components:[row]});
    }
    if (interaction.isStringSelectMenu() && interaction.customId==='navaro:ticket:open') {
      if (!isModuleEnabled(interaction.guildId,'ticket')) return interaction.reply({content:'Das Ticket-Modul ist nicht aktiviert.',ephemeral:true});
      const key=`${interaction.guildId}:${interaction.user.id}`;
      if(openTickets.has(key)) return interaction.reply({content:'Du hast bereits ein Ticket geöffnet.',ephemeral:true});
      const existing=db.prepare('SELECT channel_id FROM tickets WHERE guild_id=? AND user_id=? AND status=\'open\'').get(interaction.guildId,interaction.user.id);
      if(existing && interaction.guild.channels.cache.has(existing.channel_id)) return interaction.reply({content:`Du hast bereits ein Ticket: <#${existing.channel_id}>`,ephemeral:true});
      await interaction.deferReply({ephemeral:true});
      const safeName=interaction.user.username.toLowerCase().replace(/[^a-z0-9-]/g,'').slice(0,18)||'user';
      const channel=await interaction.guild.channels.create({
       name:`ticket-${safeName}`,type:ChannelType.GuildText,
       parent:ticketCategory(interaction.guildId)||undefined,
       topic:`NAVARO ticket | owner=${interaction.user.id} | reason=${interaction.values[0]}`,
       permissionOverwrites:[
        {id:interaction.guild.roles.everyone.id,deny:[PermissionFlagsBits.ViewChannel]},
        {id:interaction.user.id,allow:[PermissionFlagsBits.ViewChannel,PermissionFlagsBits.SendMessages,PermissionFlagsBits.ReadMessageHistory,PermissionFlagsBits.AttachFiles]},
        {id:client.user.id,allow:[PermissionFlagsBits.ViewChannel,PermissionFlagsBits.SendMessages,PermissionFlagsBits.ManageChannels,PermissionFlagsBits.ReadMessageHistory]}
       ]
      });
      db.prepare('INSERT INTO tickets(guild_id,user_id,channel_id,reason,status,created_at) VALUES(?,?,?,?,\'open\',?)').run(interaction.guildId,interaction.user.id,channel.id,interaction.values[0],new Date().toISOString());
      openTickets.add(key);
      const closeRow=new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId('navaro:ticket:close').setLabel('Ticket schließen').setStyle(ButtonStyle.Danger));
      await channel.send({content:`<@${interaction.user.id}> Ticket erstellt. Beschreibe dein Anliegen bitte hier.\nGrund: **${interaction.values[0]}**`,components:[closeRow]});
      return interaction.editReply({content:`Dein Ticket wurde erstellt: ${channel}`});
    }
    if (interaction.isButton() && interaction.customId==='navaro:ticket:close') {
      if (!isModuleEnabled(interaction.guildId,'ticket')) return interaction.reply({content:'Das Ticket-Modul ist nicht aktiviert.',ephemeral:true});
      const row=db.prepare('SELECT user_id FROM tickets WHERE guild_id=? AND channel_id=? AND status=\'open\'').get(interaction.guildId,interaction.channelId);
      if(!row) return interaction.reply({content:'Dieses Ticket ist nicht in der Datenbank als offen registriert.',ephemeral:true});
      if(interaction.user.id!==row.user_id && !interaction.memberPermissions?.has(PermissionFlagsBits.ManageChannels)) return interaction.reply({content:'Nur der Ticket-Ersteller oder ein Moderator mit „Kanäle verwalten“ kann schließen.',ephemeral:true});
      await interaction.reply({content:'Ticket wird geschlossen…'});
      db.prepare('UPDATE tickets SET status=\'closed\',closed_at=? WHERE guild_id=? AND channel_id=?').run(new Date().toISOString(),interaction.guildId,interaction.channelId);
      openTickets.delete(`${interaction.guildId}:${row.user_id}`);
      await interaction.channel.delete('NAVARO ticket closed').catch(error=>console.error('[NAVARO] Ticket channel delete failed:',error));
    }
   } catch(error) {
    console.error('[NAVARO] Ticket module error:',error);
    if(interaction.isRepliable()&&!interaction.replied&&!interaction.deferred) await interaction.reply({content:'Ticket-Aktion fehlgeschlagen. Prüfe die Bot-Berechtigungen.',ephemeral:true}).catch(()=>{});
   }
  });
 }
};