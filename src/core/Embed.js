import { EmbedBuilder } from 'discord.js';
import { getGuild } from './Database.js';

const HEX_COLOR = /^#[0-9a-f]{6}$/i;

function readSettings(guildId) {
  if (!guildId) return {};
  const guild = getGuild(guildId);
  try {
    return JSON.parse(guild?.settings || '{}');
  } catch {
    return {};
  }
}

function configuredColor() {
  const value = process.env.DEFAULT_EMBED_COLOR
    || (process.env.EMBED_COLOR && process.env.EMBED_COLOR.toLowerCase() !== 'none' ? process.env.EMBED_COLOR : '#005aff');
  return HEX_COLOR.test(value) ? value : '#005aff';
}

function configuredBoolean(name, fallback) {
  const value = process.env[name];
  if (value == null || value === '') return fallback;
  return value.toLowerCase() === 'true';
}

export function getGuildDesign(guildId) {
  const design = readSettings(guildId).design || {};
  return {
    colorEnabled: typeof design.colorEnabled === 'boolean'
      ? design.colorEnabled
      : configuredBoolean('DEFAULT_EMBED_COLOR_ENABLED', true),
    color: HEX_COLOR.test(design.color || '') ? design.color : configuredColor(),
    footer: typeof design.footer === 'string'
      ? design.footer
      : (process.env.DEFAULT_EMBED_FOOTER || 'NAVARO Studios'),
    timestamp: typeof design.timestamp === 'boolean'
      ? design.timestamp
      : configuredBoolean('DEFAULT_EMBED_TIMESTAMP', true),
    thumbnail: design.thumbnail || null,
    image: design.image || null
  };
}

export function createGuildEmbed(guildId, options = {}) {
  const design = getGuildDesign(guildId);
  const embed = new EmbedBuilder();

  if (options.title) embed.setTitle(String(options.title).slice(0, 256));
  if (options.description) embed.setDescription(String(options.description).slice(0, 4096));
  if (options.url) embed.setURL(options.url);
  if (Array.isArray(options.fields) && options.fields.length) {
    embed.addFields(options.fields.slice(0, 25).map((field) => ({
      name: String(field.name || '\u200b').slice(0, 256),
      value: String(field.value || '\u200b').slice(0, 1024),
      inline: Boolean(field.inline)
    })));
  }

  const requestedColor = options.color;
  if (requestedColor === null) {
    // Explicit null means no color, even when the server has a default color.
  } else if (typeof requestedColor === 'string' && HEX_COLOR.test(requestedColor)) {
    embed.setColor(Number.parseInt(requestedColor.slice(1), 16));
  } else if (design.colorEnabled) {
    embed.setColor(Number.parseInt(design.color.slice(1), 16));
  }

  const footer = options.footer === undefined ? design.footer : options.footer;
  if (footer) embed.setFooter({ text: String(footer).slice(0, 2048) });

  if ((options.timestamp ?? design.timestamp) === true) embed.setTimestamp();
  const thumbnail = options.thumbnail === undefined ? design.thumbnail : options.thumbnail;
  const image = options.image === undefined ? design.image : options.image;
  if (thumbnail) embed.setThumbnail(thumbnail);
  if (image) embed.setImage(image);

  return embed;
}
