import type { ProfileDTO } from '@dungeonbreak/shared';

const ID_KEY = 'dungeonbreak.profileId';
const NAME_KEY = 'dungeonbreak.name';

export function profileId(): string {
  let id = localStorage.getItem(ID_KEY);
  if (!id) {
    id = crypto.randomUUID ? crypto.randomUUID() : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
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
