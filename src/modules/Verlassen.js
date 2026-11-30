import { Events } from 'discord.js';
export default { id:'leave', name:'Verlassen', description:'Nachricht beim Verlassen', async setup(client) { client.on(Events.GuildMemberRemove, async member => { /* Configure leave channel per guild via /setup settings. */ }); } };
