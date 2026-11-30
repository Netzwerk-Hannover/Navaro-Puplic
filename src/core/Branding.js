import { readFile } from 'node:fs/promises';
export async function applyStartupAvatar(client) {
 if(process.env.BOT_AVATAR_ON_START!=='true'||!process.env.BOT_AVATAR_PATH) return;
 try { const image=await readFile(process.env.BOT_AVATAR_PATH); await client.user.setAvatar(image); console.log('[NAVARO] Startup avatar updated.'); }
 catch(error) { console.error('[NAVARO] Avatar update failed:',error.message); }
}
export function embedColor() { const value=process.env.EMBED_COLOR||'none'; return value.toLowerCase()==='none'?undefined:Number.parseInt(value.replace('#',''),16); }
