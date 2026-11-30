import { animeSupabase } from '../db/anime.supabase';
import { animeEnv } from '../config/anime.env';
import { getByodEmbedding, getEmbedding } from '../../../core/ai-brain/modelRouter';

function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (match) => `\\${match}`);
}

function toVectorLiteral(embedding: number[]): string {
  return `[${embedding.join(',')}]`;
}

export function estimateMemoryTokens(text: string): number {
  return Math.ceil(String(text || '').length / 4);
}

/**
 * Trims retrieved memory rows to a hard token budget. The budget is approximate
 * (4 chars per token) and preserves row order; rows that do not fit are dropped.
 */
export function applyMemoryBudget(rows: any[], budgetTokens: number): any[] {
  const budget = Number.isFinite(budgetTokens) && budgetTokens > 0 ? Math.floor(budgetTokens) : 0;
  if (!Array.isArray(rows) || rows.length === 0 || budget <= 0) return [];
  const out: any[] = [];
  let used = 0;
  for (const row of rows) {
    if (used >= budget) break;
    if (!row || typeof row !== 'object') continue;
    const content = typeof row.content === 'string' ? row.content : '';
    const maxChars = Math.max(0, (budget - used) * 4);
    const sliced = content.length > maxChars ? content.slice(0, maxChars) : content;
    if (!sliced) continue;
    out.push(sliced.length < content.length ? { ...row, content: sliced, memory_budget_truncated: true } : row);
    used += estimateMemoryTokens(sliced);
  }
  return out;
}

export async function writeMemory(projectId: string, type: string, content: string, metadata: any = {}): Promise<any> {
  const embedding = await getEmbedding(content);
  const { data, error } = await animeSupabase
    .from('memory_knowledge')
    .insert({
      project_id: projectId,
      memory_type: type,
      content,
      embedding: embedding ? toVectorLiteral(embedding) : null,
      metadata,
    })
    .select()
    .single();
  if (error) throw error;
  return data;
}

export async function retrieveContext(projectId: string, queryString: string, userId?: string): Promise<any[]> {
  const budget = animeEnv.NARRATIVE_MEMORY_TOKEN_BUDGET;
  const embedding = userId
    ? await getByodEmbedding(userId, queryString)
    : await getEmbedding(queryString);
  if (embedding) {
    const { data: rpc } = await animeSupabase.rpc('match_memory_knowledge', {
      p_project_id: projectId,
      p_query_embedding: toVectorLiteral(embedding),
      p_match_count: 3,
    });
    if (Array.isArray(rpc) && rpc.length > 0) return applyMemoryBudget(rpc, budget);
  }

  const term = escapeLike((queryString || '').trim());
  if (term.length > 0) {
    const { data: lexical } = await animeSupabase
      .from('memory_knowledge')
      .select('*')
      .eq('project_id', projectId)
      .ilike('content', `%${term}%`)
      .order('created_at', { ascending: false })
      .limit(3);
    if (Array.isArray(lexical) && lexical.length > 0) return applyMemoryBudget(lexical, budget);
  }

  const { data: fallback } = await animeSupabase
    .from('memory_knowledge')
    .select('*')
    .eq('project_id', projectId)
    .order('created_at', { ascending: false })
    .limit(3);
  return applyMemoryBudget(fallback ?? [], budget);
}
