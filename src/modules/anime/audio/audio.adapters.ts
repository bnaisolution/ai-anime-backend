import { createHash } from 'node:crypto';
import { animeSupabase } from '../db/anime.supabase';
import { AnimeError, AnimeErrorCode } from '../errors/anime.errors';
import { putForUser } from '../storage/storage.service';
import { assertCc0Asset, fetchCc0Asset, validateCc0Url } from './cc0Fetch.service';
import type { AudioAsset, AudioResolutionRequest } from './audio.types';

const MAX_ASSET_BYTES = 8 * 1024 * 1024;
const FETCH_TIMEOUT_MS = 8000;

function rowsToAssets(rows: any[], kind: AudioAsset['kind']): AudioAsset[] {
  return rows
    .filter((row) => row && typeof row === 'object')
    .map((row) => ({
      id: typeof row.id === 'string' ? row.id : undefined,
      kind,
      name: String(row.track_name || row.sfx_name || row.name || 'Untitled CC0 audio'),
      category: row.category ?? null,
      mood: row.mood ?? null,
      medium_tags: Array.isArray(row.medium_tags) ? row.medium_tags.map(String) : [],
      tags: Array.isArray(row.tags) ? row.tags.map(String) : [],
      duration_sec: row.duration_sec === null || row.duration_sec === undefined ? null : Number(row.duration_sec),
      file_url: String(row.file_url || ''),
      file_id: row.file_id ?? null,
      storage_provider: row.storage_provider ?? null,
      license: String(row.license || 'CC0'),
      license_url: row.license_url ?? null,
      attribution_required: Boolean(row.attribution_required),
      attribution_text: row.attribution_text ?? null,
      source: String(row.source || 'library'),
      source_id: row.source_id ?? null,
      source_url: row.source_url ?? null,
      content_hash: row.content_hash ?? null,
      usage_count: Number(row.usage_count || 0),
      tenant_id: row.tenant_id ?? null,
      user_id: row.user_id ?? null,
    }))
    .filter((asset) => Boolean(asset.file_url));
}

export async function lookupUserLibraryFromSupabase(request: AudioResolutionRequest): Promise<AudioAsset | null> {
  let query = animeSupabase
    .from('audio_library_items')
    .select('*')
    .eq('user_id', request.user_id)
    .eq('kind', request.kind);
  if (request.tenant_id) query = query.eq('tenant_id', request.tenant_id);
  const { data, error } = await query.order('usage_count', { ascending: false }).limit(1).maybeSingle();
  if (error) throw new AnimeError({ code: AnimeErrorCode.INTERNAL, message: 'User audio library lookup failed.' });
  const asset = data ? rowsToAssets([data], request.kind)[0] : null;
  if (asset) assertCc0Asset(asset);
  return asset;
}

export async function lookupStarterPackFromSupabase(request: AudioResolutionRequest): Promise<AudioAsset | null> {
  const table = request.kind === 'BGM' ? 'bgm_library' : 'sfx_library';
  const { data, error } = await animeSupabase.from(table).select('*').limit(200);
  if (error) throw new AnimeError({ code: AnimeErrorCode.INTERNAL, message: 'Starter pack lookup failed.' });
  const assets = rowsToAssets(data || [], request.kind).filter((asset) => {
    const license = `${asset.license} ${asset.license_url || ''}`.toLowerCase();
    if (!license.includes('cc0') && !license.includes('publicdomain/zero')) return false;
    if (request.category && asset.category && String(asset.category).toLowerCase() !== request.category.toLowerCase()) return false;
    if (request.mood && asset.mood && String(asset.mood).toLowerCase() !== request.mood.toLowerCase()) return false;
    const tags = [...asset.medium_tags, ...asset.tags].map((tag) => String(tag).toLowerCase());
    const requested = [...(request.medium_tags || []), ...(request.tags || [])].map((tag) => String(tag).toLowerCase());
    return requested.length === 0 || requested.some((tag) => tags.includes(tag));
  });
  return assets[0] || null;
}

function extensionFor(contentType: string, url: string): string {
  const fromUrl = url.split('?')[0].match(/\.(mp3|wav|ogg|m4a|flac)$/i);
  if (fromUrl) return fromUrl[1].toLowerCase();
  if (contentType.includes('mpeg')) return 'mp3';
  if (contentType.includes('wav')) return 'wav';
  if (contentType.includes('ogg')) return 'ogg';
  if (contentType.includes('mp4')) return 'm4a';
  if (contentType.includes('flac')) return 'flac';
  return 'bin';
}

async function downloadCc0Bytes(url: string): Promise<{ data: Buffer; contentType: string }> {
  validateCc0Url(url);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const response = await fetch(url, { redirect: 'manual', signal: controller.signal });
    if (!response.ok) throw new AnimeError({ code: AnimeErrorCode.PROVIDER_UNAVAILABLE, message: 'CC0 asset download failed.', httpStatus: 503 });
    const contentType = String(response.headers.get('content-type') || '').toLowerCase();
    if (!contentType.startsWith('audio/') && !contentType.includes('octet-stream')) {
      throw new AnimeError({ code: AnimeErrorCode.OUTPUT_INVALID, message: 'CC0 asset content type is not audio.' });
    }
    const declaredLength = Number(response.headers.get('content-length') || 0);
    if (declaredLength > MAX_ASSET_BYTES) {
      throw new AnimeError({ code: AnimeErrorCode.OUTPUT_INVALID, message: 'CC0 asset exceeds the size limit.' });
    }
    const buffer = Buffer.from(await response.arrayBuffer());
    if (buffer.length > MAX_ASSET_BYTES || buffer.length === 0) {
      throw new AnimeError({ code: AnimeErrorCode.OUTPUT_INVALID, message: 'CC0 asset size is invalid.' });
    }
    return { data: buffer, contentType };
  } catch (error) {
    if (error instanceof AnimeError) throw error;
    throw new AnimeError({ code: AnimeErrorCode.PROVIDER_UNAVAILABLE, message: 'CC0 asset download failed.', httpStatus: 503 });
  } finally {
    clearTimeout(timer);
  }
}

export async function persistFetchedAssetToStorage(asset: AudioAsset, request: AudioResolutionRequest): Promise<AudioAsset> {
  assertCc0Asset(asset);
  const downloaded = await downloadCc0Bytes(asset.file_url);
  const hash = createHash('sha256').update(downloaded.data).digest('hex');
  const extension = extensionFor(downloaded.contentType, asset.file_url);
  const key = `audio-library/${request.tenant_id || 'central'}/${hash}.${extension}`;
  const stored = await putForUser(request.user_id, {
    key,
    filename: `${asset.name || 'cc0-audio'}.${extension}`,
    content_type: downloaded.contentType,
    data: downloaded.data,
    metadata: {
      content_hash: hash,
      license: 'CC0',
      source: asset.source,
      source_id: asset.source_id || '',
    },
  }, request.tenant_id || undefined);

  const row = {
    kind: request.kind,
    tenant_id: request.tenant_id || null,
    user_id: request.user_id,
    category: request.category || null,
    mood: request.mood || null,
    medium_tags: request.medium_tags || [],
    tags: request.tags || [],
    name: asset.name,
    duration_sec: asset.duration_sec,
    file_url: stored.url || `storage://${stored.provider}/${stored.key}`,
    file_id: stored.remote_id,
    storage_provider: stored.provider,
    license: 'CC0',
    license_url: asset.license_url,
    attribution_required: false,
    attribution_text: null,
    source: asset.source,
    source_id: asset.source_id,
    source_url: asset.source_url,
    content_hash: hash,
    usage_count: 0,
  };
  const { data, error } = await animeSupabase
    .from('audio_library_items')
    .upsert(row, { onConflict: 'source,source_id' })
    .select('*')
    .maybeSingle();
  if (error) throw new AnimeError({ code: AnimeErrorCode.INTERNAL, message: 'Fetched audio persistence failed.' });
  return data ? rowsToAssets([data], request.kind)[0] : { ...asset, ...row, content_hash: hash };
}

export async function recordAudioUsageForAsset(asset: AudioAsset, request: AudioResolutionRequest): Promise<void> {
  const { error } = await animeSupabase.rpc('record_audio_usage', {
    p_rows: [{
      project_id: request.project_id,
      episode_no: request.episode_no ?? null,
      audio_type: asset.kind,
      audio_id: asset.id ?? null,
      resolved_code: asset.source_id || asset.name,
      resolved_url: asset.file_url,
      fallback_tier: asset.source,
      requested_hint: {
        query: request.query,
        category: request.category || null,
        mood: request.mood || null,
        medium_tags: request.medium_tags || [],
      },
      scene_order: request.scene_order ?? null,
      license: asset.license,
      engine: asset.source.startsWith('cc0:') ? 'cc0-auto-fetch' : 'hybrid-resolver',
      selection_reason: asset.source,
      attribution_required: asset.attribution_required,
    }],
  });
  if (error) throw new AnimeError({ code: AnimeErrorCode.INTERNAL, message: 'Audio usage logging failed.' });
  if (asset.id) {
    await animeSupabase
      .from('audio_library_items')
      .update({ usage_count: Number(asset.usage_count || 0) + 1 })
      .eq('id', asset.id);
  }
}

export async function fetchCc0ForRequest(request: AudioResolutionRequest, apiKeys: Partial<Record<'pixabay' | 'freesound', string>>): Promise<AudioAsset | null> {
  try {
    return await fetchCc0Asset({ kind: request.kind, query: request.query, apiKeys });
  } catch {
    return null;
  }
}
