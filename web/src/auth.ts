export type Auth = { token: string; user: { id: string; name: string } };
export const loadAuth = (): Auth | null => { try { return JSON.parse(localStorage.getItem('kb-auth') ?? 'null'); } catch { return null; } };
export const saveAuth = (a: Auth | null) => (a ? localStorage.setItem('kb-auth', JSON.stringify(a)) : localStorage.removeItem('kb-auth'));
