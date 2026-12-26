import { refreshTokenIfNeeded } from './connectors.js';

async function discordFetch<T>(path: string): Promise<T> {
  const token = await refreshTokenIfNeeded('discord');
  if (!token) throw new Error('Discord is not connected');
  const res = await fetch(`https://discord.com/api/v10${path}`, {
    headers: { Authorization: `Bearer ${token.accessToken}` },
  });
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw new Error(`Discord API error (HTTP ${res.status}): ${body.slice(0, 200)}`);
  }
  return (await res.json()) as T;
}

export async function discordMe(): Promise<{ id: string; username: string; globalName: string | null; avatar: string | null }> {
  const u = await discordFetch<any>('/users/@me');
  return {
    id: u.id,
    username: u.username,
    globalName: u.global_name ?? null,
    avatar: u.avatar ? `https://cdn.discordapp.com/avatars/${u.id}/${u.avatar}.png` : null,
  };
}

export async function discordGuilds() {
  const guilds = await discordFetch<any[]>('/users/@me/guilds');
  return guilds.map((g) => ({ id: g.id, name: g.name, owner: g.owner, icon: g.icon ? `https://cdn.discordapp.com/icons/${g.id}/${g.icon}.png` : null }));
}
