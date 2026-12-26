import { refreshTokenIfNeeded } from './connectors.js';

async function googleFetch<T>(app: 'google-drive' | 'gmail' | 'google-calendar', url: string): Promise<T> {
  const token = await refreshTokenIfNeeded(app);
  if (!token) throw new Error('Google account is not connected');
  const res = await fetch(url, { headers: { Authorization: `Bearer ${token.accessToken}` } });
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw new Error(`Google API error (HTTP ${res.status}): ${body.slice(0, 200)}`);
  }
  return (await res.json()) as T;
}

export async function googleAccount(): Promise<{ email: string; name?: string }> {
  const info = await googleFetch<{ email: string; name?: string }>('gmail', 'https://www.googleapis.com/oauth2/v2/userinfo');
  return info;
}

export async function driveFiles(q?: string) {
  const params = new URLSearchParams({
    pageSize: '40',
    orderBy: 'modifiedTime desc',
    fields: 'files(id,name,mimeType,modifiedTime,size,webViewLink,owners(displayName))',
    q: q ? `name contains '${q.replace(/'/g, "\\'")}' and trashed = false` : 'trashed = false',
  });
  const res = await googleFetch<any>('google-drive', `https://www.googleapis.com/drive/v3/files?${params}`);
  return (res.files ?? []).map((f: any) => ({
    id: f.id,
    name: f.name,
    mimeType: f.mimeType,
    modifiedTime: f.modifiedTime,
    size: f.size ? Number(f.size) : null,
    webViewLink: f.webViewLink,
    owner: f.owners?.[0]?.displayName ?? null,
  }));
}

export async function gmailMessages(q?: string, max = 20) {
  const params = new URLSearchParams({ maxResults: String(max) });
  if (q) params.set('q', q);
  const list = await googleFetch<any>('gmail', `https://gmail.googleapis.com/gmail/v1/users/me/messages?${params}`);
  const ids: string[] = (list.messages ?? []).map((m: any) => m.id);
  const out: { id: string; subject: string; from: string; date: string; snippet: string }[] = [];
  for (const id of ids.slice(0, max)) {
    const msg = await googleFetch<any>(
      'gmail',
      `https://gmail.googleapis.com/gmail/v1/users/me/messages/${id}?format=metadata&metadataHeaders=Subject&metadataHeaders=From&metadataHeaders=Date`,
    );
    const headers: { name: string; value: string }[] = msg.payload?.headers ?? [];
    const get = (n: string) => headers.find((h) => h.name.toLowerCase() === n.toLowerCase())?.value ?? '';
    out.push({ id, subject: get('Subject'), from: get('From'), date: get('Date'), snippet: msg.snippet ?? '' });
  }
  return out;
}

export async function calendarUpcoming(max = 20) {
  const timeMin = new Date().toISOString();
  const params = new URLSearchParams({
    maxResults: String(max),
    singleEvents: 'true',
    orderBy: 'startTime',
    timeMin,
  });
  const res = await googleFetch<any>(
    'google-calendar',
    `https://www.googleapis.com/calendar/v3/calendars/primary/events?${params}`,
  );
  return (res.items ?? []).map((e: any) => ({
    id: e.id,
    title: e.summary ?? '(no title)',
    start: e.start?.dateTime ?? e.start?.date ?? null,
    end: e.end?.dateTime ?? e.end?.date ?? null,
    location: e.location ?? null,
    htmlLink: e.htmlLink ?? null,
    status: e.status,
  }));
}
