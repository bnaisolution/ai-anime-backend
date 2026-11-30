import { AnimeError, AnimeErrorCode } from '../errors/anime.errors';

export const PROJECT_TABLES = new Set([
  'projects', 'episodes', 'episode_states', 'scenes', 'clips', 'characters',
  'character_status', 'character_status_history', 'character_arcs',
  'character_reference_history', 'character_knowledge', 'character_relationships',
  'power_system', 'locations', 'artifacts', 'story_rules', 'story_timeline',
  'story_state_snapshots', 'canon_facts', 'bible_versions', 'mystery_tracker',
  'scene_library', 'motion_library', 'quota_usage', 'pending_actions',
  'episode_analytics', 'project_analytics_insights', 'audio_usage_log', 'voice_continuity_log',
  'published_content', 'audit_log',
]);

export const GLOBAL_READ_TABLES = new Set(['voice_catalog', 'bgm_library', 'sfx_library', 'kaggle_sessions']);
export const USER_SCOPED_TABLES = new Set(['audio_library_items']);
export const SYSTEM_TABLES = new Set(['pending_actions', 'episode_states', 'audit_log']);
const PREFER_ALLOWLIST = new Set(['return=minimal', 'return=representation', 'resolution=merge-duplicates', 'resolution=ignore-duplicates']);
const ALLOWED_METHODS = new Set(['GET', 'POST', 'PATCH']);
const RECORD_AUDIO_USAGE_RPC_PATH = '/rest/v1/rpc/record_audio_usage';

function badRequest(message: string): never {
  throw new AnimeError({ code: AnimeErrorCode.AUTH_INVALID, message });
}

function extractTable(path: string): string {
  if (!path.startsWith('/rest/v1/')) badRequest('Only /rest/v1/ paths are allowed.');
  if (path.includes('..') || path.includes('//')) badRequest('Invalid database path.');
  const table = path.slice('/rest/v1/'.length).split('?')[0].split('/')[0];
  if (!table || table === 'rpc') badRequest('Invalid database table.');
  return table;
}

function parseQuery(path: string): { base: string; params: URLSearchParams } {
  const question = path.indexOf('?');
  const base = question === -1 ? path : path.slice(0, question);
  const params = new URLSearchParams(question === -1 ? '' : path.slice(question + 1));
  return { base, params };
}

function scopeColumn(table: string): string {
  return table === 'projects' ? 'id' : 'project_id';
}

function enforceProjectFilter(params: URLSearchParams, projectId: string, table: string): void {
  if (table === 'projects' && params.has('project_id')) {
    badRequest('Projects must be scoped by id.');
  }
  const column = scopeColumn(table);
  const values = params.getAll(column);
  if (values.length > 1) badRequest(`Multiple ${column} filters are not allowed.`);
  if (values.length === 1) {
    const expected = `eq.${projectId}`;
    if (values[0] !== expected) badRequest(`Request ${column} does not match the authenticated project.`);
  } else {
    params.append(column, `eq.${projectId}`);
  }
  for (const compound of ['or', 'and', 'not']) {
    if (params.has(compound) && String(params.get(compound)).includes(column)) {
      badRequest('Compound filters may not override project scope.');
    }
  }
}

function enforceUserFilter(params: URLSearchParams, userId: string): void {
  const values = params.getAll('user_id');
  if (values.length > 1) badRequest('Multiple user_id filters are not allowed.');
  if (values.length === 1 && values[0] !== `eq.${userId}`) {
    badRequest('Request user_id does not match the authenticated user.');
  }
  if (values.length === 0) params.append('user_id', `eq.${userId}`);
  for (const compound of ['or', 'and', 'not']) {
    if (params.has(compound) && String(params.get(compound)).includes('user_id')) {
      badRequest('Compound filters may not override user scope.');
    }
  }
}

function injectProjectIntoBody(body: any, projectId: string, userId: string, table: string): any {
  if (body === undefined || body === null) return body;
  const inject = (row: any): any => {
    if (!row || typeof row !== 'object' || Array.isArray(row)) badRequest('Database write body must be an object or array of objects.');
    if (table === 'projects') {
      if (row.id !== undefined && String(row.id) !== projectId) {
        badRequest('Write body id does not match the authenticated project.');
      }
      return { ...row, id: projectId };
    }
    if (row.project_id !== undefined && String(row.project_id) !== projectId) {
      badRequest('Write body project_id does not match the authenticated project.');
    }
    const next = { ...row, project_id: projectId };
    if (table === 'audit_log') {
      if (next.user_id !== undefined && String(next.user_id) !== userId) badRequest('Audit user_id does not match the authenticated user.');
      next.user_id = userId;
    }
    return next;
  };
  return Array.isArray(body) ? body.map(inject) : inject(body);
}

function injectUserIntoBody(body: any, userId: string): any {
  if (body === undefined || body === null) return body;
  const inject = (row: any): any => {
    if (!row || typeof row !== 'object' || Array.isArray(row)) badRequest('Database write body must be an object or array of objects.');
    if (row.user_id !== undefined && String(row.user_id) !== userId) {
      badRequest('Write body user_id does not match the authenticated user.');
    }
    return { ...row, user_id: userId };
  };
  return Array.isArray(body) ? body.map(inject) : inject(body);
}

function validateWriteBody(body: any): any {
  const validate = (row: any): any => {
    if (!row || typeof row !== 'object' || Array.isArray(row)) badRequest('Database write body must be an object or array of objects.');
    return row;
  };
  return Array.isArray(body) ? body.map(validate) : validate(body);
}

function sanitizePrefer(prefer: unknown): string | undefined {
  if (typeof prefer !== 'string' || !prefer.trim()) return undefined;
  const parts = prefer.split(',').map((part) => part.trim()).filter(Boolean);
  if (parts.length === 0 || parts.some((part) => !PREFER_ALLOWLIST.has(part))) {
    badRequest('Unsupported Prefer header.');
  }
  return parts.join(', ');
}

export interface ScopedDbRequest {
  path: string;
  method: 'GET' | 'POST' | 'PATCH';
  body?: unknown;
  prefer?: string;
  table: string;
  centralOnly?: boolean;
}

export function buildScopedDbRequest(input: {
  path: string;
  method: string;
  body?: unknown;
  prefer?: unknown;
  project_id: string;
  user_id: string;
  system?: boolean;
}): ScopedDbRequest {
  const method = String(input.method || 'GET').toUpperCase();
  if (!ALLOWED_METHODS.has(method)) badRequest('Unsupported database method.');

  if (input.path === RECORD_AUDIO_USAGE_RPC_PATH) {
    if (method !== 'POST') badRequest('Unsupported database method.');
    if (input.system) badRequest('System workflows may not call record_audio_usage.');
    const prefer = sanitizePrefer(input.prefer);
    const body = input.body as any;
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      badRequest('record_audio_usage body must be an object.');
    }
    if (!Array.isArray(body.p_rows)) {
      badRequest('record_audio_usage requires a p_rows array.');
    }
    const rows = body.p_rows.map((row: any) => {
      if (!row || typeof row !== 'object' || Array.isArray(row)) {
        badRequest('record_audio_usage rows must be objects.');
      }
      if (row.project_id !== undefined && String(row.project_id) !== input.project_id) {
        badRequest('Request project_id does not match the authenticated project.');
      }
      return { ...row, project_id: input.project_id };
    });
    return {
      path: RECORD_AUDIO_USAGE_RPC_PATH,
      method: 'POST',
      body: { ...body, p_rows: rows },
      prefer,
      table: 'audio_usage_log',
      centralOnly: true,
    };
  }

  const table = extractTable(input.path);
  const isProject = PROJECT_TABLES.has(table);
  const isGlobal = GLOBAL_READ_TABLES.has(table);
  const isUser = USER_SCOPED_TABLES.has(table);
  const isSystem = SYSTEM_TABLES.has(table);
  if (!isProject && !isGlobal && !isUser && !isSystem) badRequest(`Database table ${table} is not allowed.`);
  if (input.system) {
    if (!isSystem && !isUser) badRequest(`System workflows may not access ${table}.`);
  } else {
    if (isGlobal && method !== 'GET') badRequest('Global catalog tables are read-only.');
    if (!isProject && !isGlobal && !isUser) badRequest(`Project workflows may not access ${table}.`);
  }

  const { base, params } = parseQuery(input.path);
  if (!input.system && isProject) enforceProjectFilter(params, input.project_id, table);
  if (!input.system && (isUser || table === 'kaggle_sessions')) enforceUserFilter(params, input.user_id);
  const prefer = sanitizePrefer(input.prefer);
  let body = input.body;
  if (method !== 'GET') {
    if (body === undefined || body === null) badRequest('Database write body is required.');
    if (!input.system && isUser) body = injectUserIntoBody(body, input.user_id);
    else body = !input.system && isProject ? injectProjectIntoBody(body, input.project_id, input.user_id, table) : validateWriteBody(body);
  } else {
    body = undefined;
  }
  const query = params.toString();
  return { path: query ? `${base}?${query}` : base, method: method as 'GET' | 'POST' | 'PATCH', body, prefer, table };
}
