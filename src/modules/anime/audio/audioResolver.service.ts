import { animeFlags } from '../config/anime.env';
import { assertCc0Asset } from './cc0Fetch.service';
import type { AudioAsset, AudioResolutionRequest, AudioResolution, AudioResolverDeps } from './audio.types';

async function safeLookup<T>(fn: () => Promise<T | null>): Promise<T | null> {
  try {
    return await fn();
  } catch {
    return null;
  }
}

async function safeRecord(deps: AudioResolverDeps, asset: AudioAsset, request: AudioResolutionRequest): Promise<void> {
  if (!deps.recordUsage || !asset.id) return;
  try {
    await deps.recordUsage(asset, request);
  } catch {
    return;
  }
}

function fallbackAsset(request: AudioResolutionRequest): AudioAsset {
  return {
    kind: request.kind,
    name: request.kind === 'BGM' ? 'Deterministic fallback bed' : 'Deterministic silence',
    category: request.kind === 'BGM' ? 'fallback_bgm' : 'fallback_sfx',
    mood: null,
    medium_tags: request.medium_tags || [],
    tags: request.tags || [],
    duration_sec: null,
    file_url: request.kind === 'BGM' ? 'assets/audio/fallback/fallback-bgm.wav' : 'assets/audio/fallback/silence.wav',
    file_id: null,
    storage_provider: null,
    license: 'CC0',
    license_url: 'https://creativecommons.org/publicdomain/zero/1.0/',
    attribution_required: false,
    attribution_text: null,
    source: 'fallback',
    source_id: null,
    source_url: null,
    content_hash: null,
    tenant_id: request.tenant_id ?? null,
    user_id: request.user_id,
  };
}

export async function resolveAudioForScene(
  request: AudioResolutionRequest,
  deps: AudioResolverDeps,
): Promise<AudioResolution> {
  const userAsset = await safeLookup(() => deps.lookupUserLibrary(request));
  if (userAsset) {
    await safeRecord(deps, userAsset, request);
    return {
      asset: userAsset,
      source: 'user_library',
      selection_reason: 'user_library_hit',
      auto_fetched: false,
      fallback: false,
    };
  }

  if (animeFlags.audioStarterPackEnabled) {
    const starterAsset = await safeLookup(() => deps.lookupStarterPack(request));
    if (starterAsset) {
      await safeRecord(deps, starterAsset, request);
      return {
        asset: starterAsset,
        source: 'starter_pack',
        selection_reason: 'starter_pack_hit',
        auto_fetched: false,
        fallback: false,
      };
    }
  }

  if (animeFlags.audioAutofetchEnabled) {
    try {
      const fetched = await deps.fetchCc0(request);
      if (fetched) {
        assertCc0Asset(fetched);
        const stored = deps.persistFetchedAsset
          ? await deps.persistFetchedAsset(fetched, request)
          : fetched;
        await safeRecord(deps, stored, request);
        return {
          asset: stored,
          source: 'auto_fetch',
          selection_reason: 'cc0_auto_fetch_hit',
          auto_fetched: true,
          fallback: false,
        };
      }
    } catch {
      return {
        asset: fallbackAsset(request),
        source: 'fallback',
        selection_reason: 'auto_fetch_failed',
        auto_fetched: false,
        fallback: true,
      };
    }
  }

  return {
    asset: fallbackAsset(request),
    source: 'fallback',
    selection_reason: 'no_allowed_source',
    auto_fetched: false,
    fallback: true,
  };
}
