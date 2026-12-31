export const STANDALONE_UPLOAD_PATH = '/forms/printable-package';
export const STANDALONE_UPLOAD_HREF = `${STANDALONE_UPLOAD_PATH}?upload=1`;
export const STANDALONE_UPLOAD_LOGIN_HREF = `/login?redirect=${encodeURIComponent(STANDALONE_UPLOAD_HREF)}&forceLogin=1`;

export type StandaloneMatchedApplication = {
  applicationId: string;
  path: string;
  userId: string | null;
  memberName: string;
  memberMrn: string;
  healthPlan: string;
  status: string;
  source: 'admin' | 'user';
  nameMismatch: boolean;
  lastUpdatedMs: number;
};

const clean = (value: unknown) => String(value ?? '').trim();

export function splitStandaloneMemberName(fullName: string): { firstName: string; lastName: string } {
  const parts = clean(fullName).split(/\s+/).filter(Boolean);
  if (parts.length === 0) return { firstName: '', lastName: '' };
  if (parts.length === 1) return { firstName: parts[0], lastName: '' };
  return { firstName: parts.slice(0, -1).join(' '), lastName: parts[parts.length - 1] };
}

export function userIdFromApplicationPath(path: string): string | null {
  const match = clean(path).match(/^users\/([^/]+)\/applications\//);
  return match?.[1] || null;
}

export function applicationSourceFromPath(path: string): 'admin' | 'user' {
  return userIdFromApplicationPath(path) ? 'user' : 'admin';
}

export function standaloneApplicationKey(app: {
  source: 'admin' | 'user';
  userId: string | null;
  applicationId: string;
}): string {
  return `${app.source}:${app.userId || 'admin'}:${app.applicationId}`;
}
