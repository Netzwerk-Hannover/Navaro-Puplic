import { Events, SlashCommandBuilder, PermissionFlagsBits, EmbedBuilder } from 'discord.js';
import { isModuleEnabled } from '../core/ModuleManager.js';
import { db } from '../core/Database.js';

const command=new SlashCommandBuilder().setName('faq').setDescription('Durchsucht und verwaltet häufige Fragen')
  .addSubcommand(s=>s.setName('add').setDescription('FAQ-Eintrag erstellen')
    .addStringOption(o=>o.setName('frage').setDescription('Frage').setMaxLength(200).setRequired(true))
    .addStringOption(o=>o.setName('antwort').setDescription('Antwort').setMaxLength(1500).setRequired(true))
    .addStringOption(o=>o.setName('kategorie').setDescription('Kategorie').setMaxLength(60).setRequired(false)))
  .addSubcommand(s=>s.setName('remove').setDescription('FAQ-Eintrag löschen')
    .addIntegerOption(o=>o.setName('id').setDescription('FAQ-ID').setMinValue(1).setRequired(true)))
  .addSubcommand(s=>s.setName('search').setDescription('FAQ durchsuchen')
    .addStringOption(o=>o.setName('text').setDescription('Suchbegriff').setMinLength(2).setMaxLength(100).setRequired(true)))
  .addSubcommand(s=>s.setName('list').setDescription('FAQ anzeigen')
    .addStringOption(o=>o.setName('kategorie').setDescription('Optionale Kategorie').setMaxLength(60).setRequired(false)));

function makeEmbed(title,rows){
  const embed=new EmbedBuilder().setTitle(title).setDescription(rows.length?'Hier sind die passenden FAQ-Einträge:':'Keine passenden FAQ-Einträge gefunden.');
  for(const row of rows.slice(0,20)){
    embed.addFields({name:`#${row.id} · ${row.question}`.slice(0,256),value:`**${row.category}**\n${row.answer}`.slice(0,1024),inline:false});
  }
  return embed;
}
export default {
  id:'faq',
  name:'FAQ',
  description:'Servereigene Fragen und Antworten mit Kategorien, Suche und Verwaltung',
  commands:[command.toJSON()],
  async setup(client){
    client.on(Events.InteractionCreate,async interaction=>{
      if(!interaction.isChatInputCommand()||interaction.commandName!=='faq') return;
      if(!interaction.inGuild()) return interaction.reply({content:'Nur auf einem Server verfügbar.',ephemeral:true});
      if(!isModuleEnabled(interaction.guildId,'faq')) return interaction.reply({content:'Aktiviere zuerst das FAQ-Modul über /setup.',ephemeral:true});
      try{
        const action=interaction.options.getSubcommand();
        if(action==='add'){
          if(!interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) return interaction.reply({content:'Du benötigst „Server verwalten“.',ephemeral:true});
          const result=db.prepare('INSERT INTO faq_entries(guild_id,category,question,answer,created_by,created_at) VALUES(?,?,?,?,?,?)')
            .run(interaction.guildId,interaction.options.getString('kategorie')?.trim()||'Allgemein',
              interaction.options.getString('frage',true).trim(),interaction.options.getString('antwort',true).trim(),
              interaction.user.id,new Date().toISOString());
          return interaction.reply({content:`FAQ-Eintrag #${result.lastInsertRowid} gespeichert.`,ephemeral:true});
        }
        if(action==='remove'){
          if(!interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) return interaction.reply({content:'Du benötigst „Server verwalten“.',ephemeral:true});
          const result=db.prepare('DELETE FROM faq_entries WHERE guild_id=? AND id=?')
            .run(interaction.guildId,interaction.options.getInteger('id',true));
          return interaction.reply({content:result.changes?'FAQ-Eintrag gelöscht.':'FAQ-Eintrag nicht gefunden.',ephemeral:true});
        }
        if(action==='search'){
          const term=interaction.options.getString('text',true).trim();
          const rows=db.prepare(`SELECT id,category,question,answer FROM faq_entries
            WHERE guild_id=? AND (instr(lower(question),lower(?))>0 OR instr(lower(answer),lower(?))>0 OR instr(lower(category),lower(?))>0)
            ORDER BY id DESC LIMIT 20`).all(interaction.guildId,term,term,term);
          return interaction.reply({embeds:[makeEmbed(`FAQ-Suche: ${term}`,rows)],ephemeral:true});
        }
        const category=interaction.options.getString('kategorie');
        const rows=category
          ?db.prepare('SELECT id,category,question,answer FROM faq_entries WHERE guild_id=? AND category=? ORDER BY id DESC LIMIT 20').all(interaction.guildId,category)
          :db.prepare('SELECT id,category,question,answer FROM faq_entries WHERE guild_id=? ORDER BY id DESC LIMIT 20').all(interaction.guildId);
        return interaction.reply({embeds:[makeEmbed(category?`FAQ · ${category}`:'FAQ-Übersicht',rows)],ephemeral:true});
      }catch(error){
        console.error('[NAVARO] FAQ module error:',error);
        if(!interaction.replied) await interaction.reply({content:'FAQ-Aktion fehlgeschlagen.',ephemeral:true}).catch(()=>{});
      }
    });
  }
};
