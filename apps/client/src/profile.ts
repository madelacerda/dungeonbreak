import { isProfileId, type ProfileDTO } from '@dungeonbreak/shared';

const ID_KEY = 'dungeonbreak.profileId';
const NAME_KEY = 'dungeonbreak.name';

/** The profile's secret id: 128 random bits. crypto.getRandomValues also works over plain http on the LAN,
 * where crypto.randomUUID does not exist (it needs https or localhost). */
export function profileId(): string {
  let id = localStorage.getItem(ID_KEY);
  if (!isProfileId(id)) {
    const bytes = crypto.getRandomValues(new Uint8Array(16));
    id = btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    localStorage.setItem(ID_KEY, id);
  }
  return id;
}

export const savedName = () => localStorage.getItem(NAME_KEY) ?? '';
export const saveName = (n: string) => localStorage.setItem(NAME_KEY, n);

async function api<T>(path: string, body?: unknown): Promise<T> {
  const r = await fetch(path, body ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : undefined);
  if (!r.ok && r.status !== 400) throw new Error(`${r.status}`);
  return r.json() as Promise<T>;
}

export const fetchProfile = (name: string) => api<ProfileDTO>(`/api/profile/${profileId()}`, { name });
export const equipItem = (itemId: string) => api<ProfileDTO>(`/api/profile/${profileId()}/equip`, { itemId });
export const salvageItem = (itemId: string) => api<ProfileDTO>(`/api/profile/${profileId()}/salvage`, { itemId });
export const fetchInfo = () => api<{ lan: string[]; tickRate: number }>('/api/info');
