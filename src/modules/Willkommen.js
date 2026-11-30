import { Events } from 'discord.js';
export default { id:'welcome', name:'Willkommen', description:'Begrüßung neuer Mitglieder', async setup(client) { client.on(Events.GuildMemberAdd, async member => { /* Configure welcome channel per guild via /setup settings. */ }); } };
