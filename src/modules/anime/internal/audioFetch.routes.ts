import type { FastifyInstance } from 'fastify';
import { getDecryptedMapForUser } from '../infrastructure/infrastructure.service';
import { AnimeError, AnimeErrorCode } from '../errors/anime.errors';
import { verifyWorkflowGatewayRequest } from './workflowGateway.auth';
import { resolveCommandBinding } from './workflowGateway.routes';
import {
  fetchCc0ForRequest,
  lookupStarterPackFromSupabase,
  lookupUserLibraryFromSupabase,
  persistFetchedAssetToStorage,
  recordAudioUsageForAsset,
} from '../audio/audio.adapters';
import { resolveAudioForScene } from '../audio/audioResolver.service';
import type { AudioResolutionRequest } from '../audio/audio.types';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function badRequest(message: string): never {
  throw new AnimeError({ code: AnimeErrorCode.OUTPUT_INVALID, message });
}

function parseRequest(body: any): AudioResolutionRequest {
  if (!body || typeof body !== 'object') badRequest('Request body is required.');
  const kind = String(body.kind || '').toUpperCase();
  if (kind !== 'BGM' && kind !== 'SFX') badRequest('kind must be BGM or SFX.');
  const projectId = String(body.project_id || '').trim();
  if (!UUID_RE.test(projectId)) badRequest('project_id must be a UUID.');
  const query = String(body.query || '').trim();
  if (!query || query.length > 120) badRequest('query must be a non-empty string of at most 120 characters.');
  return {
    project_id: projectId,
    user_id: String(body.user_id || '').trim(),
    tenant_id: body.tenant_id ? String(body.tenant_id) : null,
    episode_no: body.episode_no === undefined ? undefined : Number(body.episode_no),
    scene_order: body.scene_order === undefined ? undefined : Number(body.scene_order),
    kind,
    query,
    category: body.category ? String(body.category) : undefined,
    mood: body.mood ? String(body.mood) : undefined,
    medium_tags: Array.isArray(body.medium_tags) ? body.medium_tags.map(String) : [],
    tags: Array.isArray(body.tags) ? body.tags.map(String) : [],
  };
}

function readProviderKey(map: Record<string, any>, provider: string): string {
  const config = map[provider];
  if (!config || typeof config !== 'object') return '';
  const value = config.api_key ?? config.key ?? config.token ?? '';
  return typeof value === 'string' ? value : '';
}

export async function registerAnimeAudioFetchRoutes(app: FastifyInstance): Promise<void> {
  app.post('/v1/anime/internal/audio/fetch-on-miss', { config: { rateLimit: false } }, async (request: any, reply: any) => {
    verifyWorkflowGatewayRequest(request, false);
    const body = request.body as any;
    const input = parseRequest(body);
    const binding = await resolveCommandBinding(body);
    if (binding.project_id !== input.project_id) badRequest('project_id does not match the authenticated command.');
    input.user_id = binding.user_id;

    const infrastructure = await getDecryptedMapForUser(binding.user_id);
    const apiKeys = {
      pixabay: readProviderKey(infrastructure, 'pixabay'),
      freesound: readProviderKey(infrastructure, 'freesound'),
    };

    const resolution = await resolveAudioForScene(input, {
      lookupUserLibrary: lookupUserLibraryFromSupabase,
      lookupStarterPack: lookupStarterPackFromSupabase,
      fetchCc0: (req) => fetchCc0ForRequest(req, apiKeys),
      persistFetchedAsset: persistFetchedAssetToStorage,
      recordUsage: recordAudioUsageForAsset,
    });

    reply.status(200).send({
      project_id: input.project_id,
      kind: input.kind,
      query: input.query,
      source: resolution.source,
      selection_reason: resolution.selection_reason,
      auto_fetched: resolution.auto_fetched,
      fallback: resolution.fallback,
      asset: resolution.asset,
    });
  });
}
