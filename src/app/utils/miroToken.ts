const key = 'speechflow-miro-token';

export function saveMiroToken(token: string) {
  if (token) localStorage.setItem(key, token);
  else localStorage.removeItem(key);
  sessionStorage.removeItem(key);
}

export function readMiroToken() {
  return localStorage.getItem(key) ?? sessionStorage.getItem(key) ?? '';
}
