export type AudioKind = 'BGM' | 'SFX';

export type AudioSource = 'user_library' | 'starter_pack' | 'auto_fetch' | 'fallback';

export interface AudioResolutionRequest {
  project_id: string;
  user_id: string;
  tenant_id?: string | null;
  episode_no?: number;
  scene_order?: number;
  kind: AudioKind;
  query: string;
  category?: string;
  mood?: string;
  medium_tags?: string[];
  tags?: string[];
}

export interface AudioAsset {
  id?: string;
  kind: AudioKind;
  name: string;
  category?: string | null;
  mood?: string | null;
  medium_tags: string[];
  tags: string[];
  duration_sec?: number | null;
  file_url: string;
  file_id?: string | null;
  storage_provider?: string | null;
  license: string;
  license_url?: string | null;
  attribution_required: boolean;
  attribution_text?: string | null;
  source: string;
  source_id?: string | null;
  source_url?: string | null;
  content_hash?: string | null;
  usage_count?: number;
  tenant_id?: string | null;
  user_id?: string | null;
}

export interface AudioResolution {
  asset: AudioAsset;
  source: AudioSource;
  selection_reason: string;
  auto_fetched: boolean;
  fallback: boolean;
}

export interface AudioResolverDeps {
  lookupUserLibrary: (request: AudioResolutionRequest) => Promise<AudioAsset | null>;
  lookupStarterPack: (request: AudioResolutionRequest) => Promise<AudioAsset | null>;
  fetchCc0: (request: AudioResolutionRequest) => Promise<AudioAsset | null>;
  persistFetchedAsset?: (asset: AudioAsset, request: AudioResolutionRequest) => Promise<AudioAsset>;
  recordUsage?: (asset: AudioAsset, request: AudioResolutionRequest) => Promise<void>;
}
