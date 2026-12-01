import { Events, SlashCommandBuilder, PermissionFlagsBits, ChannelType, EmbedBuilder } from 'discord.js';
import { isModuleEnabled } from '../core/ModuleManager.js';

const command=new SlashCommandBuilder().setName('announce').setDescription('Veröffentlicht eine Serverankündigung')
  .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
  .addChannelOption(o=>o.setName('kanal').setDescription('Zielkanal').addChannelTypes(ChannelType.GuildText).setRequired(true))
  .addStringOption(o=>o.setName('titel').setDescription('Überschrift').setMaxLength(256).setRequired(true))
  .addStringOption(o=>o.setName('text').setDescription('Ankündigungstext').setMaxLength(4000).setRequired(true))
  .addRoleOption(o=>o.setName('erwaehnung').setDescription('Optionale Rolle erwähnen').setRequired(false))
  .addStringOption(o=>o.setName('bild').setDescription('Optionale HTTPS-Bildadresse').setMaxLength(500).setRequired(false));
export default {
  id:'announcements',
  name:'Ankündigungen',
  description:'Professionelle Ankündigungen mit Kanalwahl, Rolle und optionalem Bild',
  commands:[command.toJSON()],
  async setup(client){
    client.on(Events.InteractionCreate,async interaction=>{
      if(!interaction.isChatInputCommand()||interaction.commandName!=='announce') return;
      if(!interaction.inGuild()) return interaction.reply({content:'Nur auf einem Server verfügbar.',ephemeral:true});
      if(!isModuleEnabled(interaction.guildId,'announcements')) return interaction.reply({content:'Aktiviere zuerst das Ankündigungsmodul über /setup.',ephemeral:true});
      if(!interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) return interaction.reply({content:'Du benötigst „Server verwalten“.',ephemeral:true});
      try{
        const channel=interaction.options.getChannel('kanal',true);
        if(!channel?.isTextBased()||typeof channel.send!=='function') return interaction.reply({content:'Der Kanal kann keine Nachrichten empfangen.',ephemeral:true});
        const title=interaction.options.getString('titel',true).trim();
        const text=interaction.options.getString('text',true).trim();
        const role=interaction.options.getRole('erwaehnung');
        const image=interaction.options.getString('bild');
        if(image){
          let url;
          try{url=new URL(image);}catch{return interaction.reply({content:'Ungültige Bildadresse.',ephemeral:true});}
          if(url.protocol!=='https:') return interaction.reply({content:'Nur HTTPS-Bildadressen sind erlaubt.',ephemeral:true});
        }
        const embed=new EmbedBuilder().setTitle(title).setDescription(text).setTimestamp();
        if(image) embed.setImage(image);
        const sent=await channel.send({
          content:role?`<@&${role.id}>`:undefined,
          embeds:[embed],
          allowedMentions:{roles:role?[role.id]:[]}
        });
        return interaction.reply({content:`Ankündigung veröffentlicht: ${sent.url}`,ephemeral:true});
      }catch(error){
        console.error('[NAVARO] Announcement module error:',error);
        if(!interaction.replied) await interaction.reply({content:'Ankündigung konnte nicht veröffentlicht werden. Prüfe Kanalrechte.',ephemeral:true}).catch(()=>{});
      }
    });
  }
};
