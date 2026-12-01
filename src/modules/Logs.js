import {
  Events,
  SlashCommandBuilder,
  PermissionFlagsBits,
  ChannelType,
  EmbedBuilder
} from 'discord.js';
import { isModuleEnabled } from '../core/ModuleManager.js';
import { db, getGuild, upsertGuild } from '../core/Database.js';

const config = new SlashCommandBuilder()
  .setName('logs-config')
  .setDescription('Konfiguriert das Ereignisprotokoll')
  .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
  .addChannelOption(o=>o.setName('kanal').setDescription('Zielkanal').addChannelTypes(ChannelType.GuildText).setRequired(true))
  .addBooleanOption(o=>o.setName('inhalte').setDescription('Nachrichteninhalte in Bearbeiten/Löschen-Logs speichern').setRequired(false));

function readSettings(guildId) {
  try { return JSON.parse(getGuild(guildId)?.settings || '{}'); } catch { return {}; }
}

async function writeLog(guild, title, description, fields = []) {
  if(!isModuleEnabled(guild.id,'logs')) return;
  const settings=readSettings(guild.id);
  if(!settings.auditLogChannelId) return;
  const channel=await guild.channels.fetch(settings.auditLogChannelId).catch(()=>null);
  if(!channel?.isTextBased() || typeof channel.send!=='function') return;
  const embed=new EmbedBuilder()
    .setTitle(String(title).slice(0,256))
    .setDescription(String(description || 'Keine weiteren Informationen.').slice(0,4000))
    .setTimestamp();
  if(fields.length) embed.addFields(fields.slice(0,10).map(f=>({
    name:String(f.name).slice(0,256),
    value:String(f.value || '—').slice(0,1024),
    inline:Boolean(f.inline)
  })));
  await channel.send({embeds:[embed],allowedMentions:{parse:[]}})
    .catch(error=>console.error('[NAVARO] Audit log send failed:',error));
}

function safeContent(message) {
  const value=String(message || '').trim();
  return value ? value.slice(0,900) : '[Kein Textinhalt]';
}

export default {
  id:'logs',
  name:'Server-Logs',
  description:'Protokolliert Mitglieder, Nachrichten, Rollen, Kanäle und Voice-Ereignisse',
  commands:[config.toJSON()],

  async setup(client) {
    client.on(Events.InteractionCreate,async interaction=>{
      if(!interaction.isChatInputCommand() || interaction.commandName!=='logs-config') return;
      if(!interaction.inGuild()) return interaction.reply({content:'Nur auf einem Server nutzbar.',ephemeral:true});
      if(!interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) return interaction.reply({content:'Du benötigst „Server verwalten“.',ephemeral:true});
      if(!isModuleEnabled(interaction.guildId,'logs')) return interaction.reply({content:'Aktiviere zuerst das Logs-Modul über /setup.',ephemeral:true});

      const channel=interaction.options.getChannel('kanal',true);
      upsertGuild(interaction.guildId,interaction.guild.name);
      const settings=readSettings(interaction.guildId);
      settings.auditLogChannelId=channel.id;
      settings.auditLogMessageContent=interaction.options.getBoolean('inhalte') ?? false;
      db.prepare('UPDATE guilds SET settings=? WHERE guild_id=?').run(JSON.stringify(settings),interaction.guildId);
      return interaction.reply({content:`Ereignisprotokoll gespeichert: ${channel}. Nachrichteninhalte: ${settings.auditLogMessageContent?'aktiviert':'deaktiviert'}.`,ephemeral:true});
    });

    client.on(Events.GuildMemberAdd,member=>{
      void writeLog(member.guild,'Mitglied beigetreten',`Mitglied: <@${member.id}>\nID: ${member.id}\nMitglieder insgesamt: ${member.guild.memberCount}`);
    });
    client.on(Events.GuildMemberRemove,member=>{
      void writeLog(member.guild,'Mitglied verlassen',`Nutzer: ${member.user?.tag || member.id}\nID: ${member.id}\nMitglieder insgesamt: ${Math.max(0,member.guild.memberCount-1)}`);
    });

    client.on(Events.MessageDelete,async message=>{
      if(!message.guild) return;
      const settings=readSettings(message.guild.id);
      const details=settings.auditLogMessageContent
        ? `Autor: ${message.author?.tag || 'Unbekannt'}\nKanal: <#${message.channelId}>\nInhalt: ${safeContent(message.content)}`
        : `Autor: ${message.author?.tag || 'Unbekannt'}\nKanal: <#${message.channelId}>\nNachrichten-ID: ${message.id}`;
      await writeLog(message.guild,'Nachricht gelöscht',details);
    });

    client.on(Events.MessageUpdate,async(before,after)=>{
      if(!after.guild || before.content===after.content) return;
      const settings=readSettings(after.guild.id);
      const details=settings.auditLogMessageContent
        ? `Autor: ${after.author?.tag || 'Unbekannt'}\nKanal: <#${after.channelId}>\nVorher: ${safeContent(before.content)}\nNachher: ${safeContent(after.content)}`
        : `Autor: ${after.author?.tag || 'Unbekannt'}\nKanal: <#${after.channelId}>\nNachrichten-ID: ${after.id}`;
      await writeLog(after.guild,'Nachricht bearbeitet',details);
    });

    client.on(Events.ChannelCreate,channel=>{
      if(channel.guild) void writeLog(channel.guild,'Kanal erstellt',`Kanal: <#${channel.id}>\nName: ${channel.name}`);
    });
    client.on(Events.ChannelDelete,channel=>{
      if(channel.guild) void writeLog(channel.guild,'Kanal gelöscht',`Name: ${channel.name}\nID: ${channel.id}`);
    });
    client.on(Events.ChannelUpdate,(before,after)=>{
      if(after.guild && before.name!==after.name) void writeLog(after.guild,'Kanal umbenannt',`ID: ${after.id}\nVorher: ${before.name}\nNachher: ${after.name}`);
    });

    client.on(Events.GuildRoleCreate,role=>{
      void writeLog(role.guild,'Rolle erstellt',`Rolle: <@&${role.id}>\nName: ${role.name}`);
    });
    client.on(Events.GuildRoleDelete,role=>{
      void writeLog(role.guild,'Rolle gelöscht',`Name: ${role.name}\nID: ${role.id}`);
    });
    client.on(Events.GuildRoleUpdate,(before,after)=>{
      if(before.name===after.name && before.color===after.color && before.permissions.bitfield===after.permissions.bitfield) return;
      void writeLog(after.guild,'Rolle geändert',`Rolle: <@&${after.id}>\nVorher: ${before.name}\nNachher: ${after.name}`);
    });

    client.on(Events.VoiceStateUpdate,(before,after)=>{
      const guild=after.guild || before.guild;
      if(before.channelId===after.channelId) return;
      if(!before.channelId && after.channelId) {
        void writeLog(guild,'Voice beigetreten',`Nutzer: <@${after.id}>\nKanal: <#${after.channelId}>`);
      } else if(before.channelId && !after.channelId) {
        void writeLog(guild,'Voice verlassen',`Nutzer: <@${before.id}>\nKanal: <#${before.channelId}>`);
      } else {
        void writeLog(guild,'Voice gewechselt',`Nutzer: <@${after.id}>\nVon: <#${before.channelId}>\nNach: <#${after.channelId}>`);
      }
    });
  }
};
