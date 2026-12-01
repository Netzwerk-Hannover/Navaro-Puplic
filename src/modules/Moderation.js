import {
  Events,
  SlashCommandBuilder,
  PermissionFlagsBits,
  ChannelType
} from 'discord.js';
import { isModuleEnabled } from '../core/ModuleManager.js';
import { db, getGuild, upsertGuild } from '../core/Database.js';

const reason = (option) => option
  .setName('grund')
  .setDescription('Grund für die Moderationsaktion')
  .setMaxLength(500)
  .setRequired(true);

const warn = new SlashCommandBuilder().setName('warn').setDescription('Verwarnt ein Servermitglied')
  .setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers)
  .addUserOption(o=>o.setName('nutzer').setDescription('Betroffenes Mitglied').setRequired(true))
  .addStringOption(reason);

const warnings = new SlashCommandBuilder().setName('warnings').setDescription('Zeigt die letzten Verwarnungen eines Mitglieds')
  .setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers)
  .addUserOption(o=>o.setName('nutzer').setDescription('Mitglied').setRequired(true));

const timeout = new SlashCommandBuilder().setName('timeout').setDescription('Setzt einen Timeout')
  .setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers)
  .addUserOption(o=>o.setName('nutzer').setDescription('Mitglied').setRequired(true))
  .addIntegerOption(o=>o.setName('minuten').setDescription('Dauer in Minuten').setMinValue(1).setMaxValue(40320).setRequired(true))
  .addStringOption(reason);

const untimeout = new SlashCommandBuilder().setName('untimeout').setDescription('Entfernt einen Timeout')
  .setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers)
  .addUserOption(o=>o.setName('nutzer').setDescription('Mitglied').setRequired(true))
  .addStringOption(reason);

const kick = new SlashCommandBuilder().setName('kick').setDescription('Entfernt ein Mitglied vom Server')
  .setDefaultMemberPermissions(PermissionFlagsBits.KickMembers)
  .addUserOption(o=>o.setName('nutzer').setDescription('Mitglied').setRequired(true))
  .addStringOption(reason);

const ban = new SlashCommandBuilder().setName('ban').setDescription('Bannt ein Mitglied oder eine Nutzer-ID')
  .setDefaultMemberPermissions(PermissionFlagsBits.BanMembers)
  .addUserOption(o=>o.setName('nutzer').setDescription('Nutzer').setRequired(true))
  .addStringOption(reason);

const unban = new SlashCommandBuilder().setName('unban').setDescription('Hebt einen Bann auf')
  .setDefaultMemberPermissions(PermissionFlagsBits.BanMembers)
  .addStringOption(o=>o.setName('nutzer_id').setDescription('Discord-ID des Nutzers').setMinLength(17).setMaxLength(20).setRequired(true))
  .addStringOption(reason);

const purge = new SlashCommandBuilder().setName('purge').setDescription('Löscht mehrere Nachrichten')
  .setDefaultMemberPermissions(PermissionFlagsBits.ManageMessages)
  .addIntegerOption(o=>o.setName('anzahl').setDescription('Anzahl von 1 bis 100').setMinValue(1).setMaxValue(100).setRequired(true));

const modlog = new SlashCommandBuilder().setName('modlog').setDescription('Setzt den Moderations-Logkanal')
  .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
  .addChannelOption(o=>o.setName('kanal').setDescription('Textkanal für Moderationslogs').addChannelTypes(ChannelType.GuildText).setRequired(true));

const permissions = {
  warn: PermissionFlagsBits.ModerateMembers,
  warnings: PermissionFlagsBits.ModerateMembers,
  timeout: PermissionFlagsBits.ModerateMembers,
  untimeout: PermissionFlagsBits.ModerateMembers,
  kick: PermissionFlagsBits.KickMembers,
  ban: PermissionFlagsBits.BanMembers,
  unban: PermissionFlagsBits.BanMembers,
  purge: PermissionFlagsBits.ManageMessages,
  modlog: PermissionFlagsBits.ManageGuild
};

function settingsFor(guildId) {
  try { return JSON.parse(getGuild(guildId)?.settings || '{}'); } catch { return {}; }
}

function addCase(guildId, targetId, moderatorId, action, text, duration = null) {
  const result = db.prepare(`
    INSERT INTO moderation_cases (guild_id,target_id,moderator_id,action,reason,duration_ms,created_at)
    VALUES (?,?,?,?,?,?,?)
  `).run(guildId,targetId,moderatorId,action,text,duration,new Date().toISOString());
  return Number(result.lastInsertRowid);
}

function hierarchyError(actor, target, botMember) {
  if (target.id === actor.id) return 'Du kannst diese Aktion nicht gegen dich selbst ausführen.';
  if (target.id === actor.guild.ownerId) return 'Der Serverinhaber kann nicht moderiert werden.';
  if (actor.id !== actor.guild.ownerId && target.roles.highest.comparePositionTo(actor.roles.highest) >= 0) {
    return 'Die höchste Rolle des Zielnutzers ist gleich hoch oder höher als deine.';
  }
  if (botMember && target.roles.highest.comparePositionTo(botMember.roles.highest) >= 0) {
    return 'Die Bot-Rolle muss über der höchsten Rolle des Zielnutzers liegen.';
  }
  return null;
}

async function sendLog(guild, title, description) {
  const settings = settingsFor(guild.id);
  if (!settings.modLogChannelId) return;
  const channel = await guild.channels.fetch(settings.modLogChannelId).catch(() => null);
  if (!channel?.isTextBased() || typeof channel.send !== 'function') return;
  await channel.send({ embeds: [{
    title,
    description: String(description).slice(0,4000),
    timestamp: new Date().toISOString()
  }] }).catch(error=>console.error('[NAVARO] Moderation log failed:',error));
}

export default {
  id:'moderation',
  name:'Moderation',
  description:'Verwarnungen, Timeout, Kick, Ban, Unban, Nachrichtenlöschung und Moderationsprotokoll',
  commands:[warn,warnings,timeout,untimeout,kick,ban,unban,purge,modlog].map(c=>c.toJSON()),

  async setup(client) {
    client.on(Events.InteractionCreate, async interaction=>{
      if(!interaction.isChatInputCommand() || !permissions[interaction.commandName]) return;
      if(!interaction.inGuild()) return interaction.reply({content:'Nur auf einem Server verfügbar.',ephemeral:true});
      if(!isModuleEnabled(interaction.guildId,'moderation')) return interaction.reply({content:'Aktiviere zuerst das Moderationsmodul über /setup.',ephemeral:true});
      if(!interaction.memberPermissions?.has(permissions[interaction.commandName])) return interaction.reply({content:'Dir fehlt die erforderliche Discord-Berechtigung.',ephemeral:true});

      try {
        const action=interaction.commandName;
        if(action==='modlog') {
          const channel=interaction.options.getChannel('kanal',true);
          upsertGuild(interaction.guildId,interaction.guild.name);
          const settings=settingsFor(interaction.guildId);
          settings.modLogChannelId=channel.id;
          db.prepare('UPDATE guilds SET settings=? WHERE guild_id=?').run(JSON.stringify(settings),interaction.guildId);
          return interaction.reply({content:`Moderationslogs werden in ${channel} gesendet.`,ephemeral:true});
        }

        await interaction.deferReply({ephemeral:true});
        const actor=await interaction.guild.members.fetch(interaction.user.id);
        const reasonText=interaction.options.getString('grund') || 'Kein Grund angegeben';

        if(action==='purge') {
          const amount=interaction.options.getInteger('anzahl',true);
          const deleted=await interaction.channel.bulkDelete(amount,true);
          await interaction.editReply({content:`${deleted.size} Nachrichten gelöscht. Discord entfernt ältere Nachrichten über 14 Tage nicht per Bulk-Löschung.`});
          await sendLog(interaction.guild,'Nachrichten gelöscht',`${interaction.user.tag} löschte ${deleted.size} Nachrichten in <#${interaction.channelId}>.`);
          return;
        }

        if(action==='unban') {
          const targetId=interaction.options.getString('nutzer_id',true);
          const found=await interaction.guild.bans.fetch(targetId).catch(()=>null);
          if(!found) return interaction.editReply({content:'Für diese ID wurde kein aktiver Bann gefunden.'});
          await interaction.guild.bans.remove(targetId,reasonText);
          const caseId=addCase(interaction.guildId,targetId,interaction.user.id,'unban',reasonText);
          await interaction.editReply({content:`Bann aufgehoben. Fall #${caseId}.`});
          await sendLog(interaction.guild,'Bann aufgehoben',`Nutzer-ID: ${targetId}\nModerator: ${interaction.user.tag}\nGrund: ${reasonText}\nFall: #${caseId}`);
          return;
        }

        const user=interaction.options.getUser('nutzer',true);
        const target=await interaction.guild.members.fetch(user.id).catch(()=>null);
        const requiresMember=action!=='ban';
        if(requiresMember && !target) return interaction.editReply({content:'Das Zielmitglied ist nicht auf diesem Server.'});

        if(target) {
          const error=hierarchyError(actor,target,interaction.guild.members.me);
          if(error) return interaction.editReply({content:error});
        }

        if(action==='warnings') {
          const rows=db.prepare(`
            SELECT case_id,moderator_id,reason,created_at FROM moderation_cases
            WHERE guild_id=? AND target_id=? AND action='warn'
            ORDER BY case_id DESC LIMIT 10
          `).all(interaction.guildId,user.id);
          if(!rows.length) return interaction.editReply({content:`${user.tag} hat keine gespeicherten Verwarnungen.`});
          return interaction.editReply({content:rows.map(row=>`**#${row.case_id}** · ${new Date(row.created_at).toLocaleString('de-DE')}\nGrund: ${row.reason}\nModerator: <@${row.moderator_id}>`).join('\n\n').slice(0,1900)});
        }

        if(action==='warn') {
          const id=addCase(interaction.guildId,user.id,interaction.user.id,'warn',reasonText);
          await interaction.editReply({content:`${user.tag} wurde verwarnt. Fall #${id}. Grund: ${reasonText}`});
          await sendLog(interaction.guild,'Verwarnung',`Nutzer: <@${user.id}>\nModerator: ${interaction.user.tag}\nGrund: ${reasonText}\nFall: #${id}`);
          return;
        }

        if(action==='timeout' || action==='untimeout') {
          const duration=action==='timeout' ? interaction.options.getInteger('minuten',true)*60000 : null;
          await target.timeout(duration,reasonText);
          const id=addCase(interaction.guildId,user.id,interaction.user.id,action,reasonText,duration);
          await interaction.editReply({content:action==='timeout'?`${user.tag} hat ${duration/60000} Minuten Timeout erhalten. Fall #${id}.`:`Timeout von ${user.tag} entfernt. Fall #${id}.`});
          await sendLog(interaction.guild,action==='timeout'?'Timeout gesetzt':'Timeout entfernt',`Nutzer: <@${user.id}>\nModerator: ${interaction.user.tag}\nGrund: ${reasonText}\nFall: #${id}`);
          return;
        }

        if(action==='kick') {
          await target.kick(reasonText);
          const id=addCase(interaction.guildId,user.id,interaction.user.id,'kick',reasonText);
          await interaction.editReply({content:`${user.tag} wurde gekickt. Fall #${id}.`});
          await sendLog(interaction.guild,'Mitglied gekickt',`Nutzer-ID: ${user.id}\nModerator: ${interaction.user.tag}\nGrund: ${reasonText}\nFall: #${id}`);
          return;
        }

        if(action==='ban') {
          await interaction.guild.members.ban(user.id,{reason:reasonText});
          const id=addCase(interaction.guildId,user.id,interaction.user.id,'ban',reasonText);
          await interaction.editReply({content:`${user.tag} wurde gebannt. Fall #${id}.`});
          await sendLog(interaction.guild,'Mitglied gebannt',`Nutzer-ID: ${user.id}\nModerator: ${interaction.user.tag}\nGrund: ${reasonText}\nFall: #${id}`);
        }
      } catch(error) {
        console.error('[NAVARO] Moderation module error:',error);
        if(interaction.deferred) await interaction.editReply({content:'Moderationsaktion fehlgeschlagen. Prüfe Rollen-Hierarchie und Bot-Rechte.'}).catch(()=>{});
        else if(!interaction.replied) await interaction.reply({content:'Moderationsaktion fehlgeschlagen.',ephemeral:true}).catch(()=>{});
      }
    });
  }
};
