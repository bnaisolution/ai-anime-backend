import { AnimeError, AnimeErrorCode } from '../errors/anime.errors';

export const REQUIRED_GENRES = [
  'ACTION', 'ADVENTURE', 'COMEDY', 'DRAMA', 'FANTASY', 'HORROR', 'MYSTERY',
  'ROMANCE', 'SCI_FI', 'SHONEN', 'SHOJO', 'SLICE_OF_LIFE', 'THRILLER', 'TRAGEDY',
];
export const REQUIRED_MEDIUMS = [
  'ANIME', 'MANHWA', '3D', '2D_ANIMATION', 'REAL_HUMAN', 'LIVE_ACTION', 'CINEMATIC', 'HYBRID',
];
export const STARTER_PACK_LICENSE_URL = 'https://creativecommons.org/publicdomain/zero/1.0/';

export interface StarterPackBgmItem {
  id: string;
  name: string;
  genre: string;
  mood: string;
  duration_sec: number;
  file_name: string;
}

export interface StarterPackSfxItem {
  id: string;
  name: string;
  medium: string;
  category: string;
  tags: string[];
  duration_sec: number;
  file_name: string;
}

export interface StarterPackManifest {
  version: string;
  license: string;
  license_url: string;
  asset_base_url_env: string;
  bgm: StarterPackBgmItem[];
  sfx: StarterPackSfxItem[];
}

export interface StarterPackValidation {
  version: string;
  bgm_count: number;
  sfx_count: number;
  genres: string[];
  mediums: string[];
}

function invalid(message: string): never {
  throw new AnimeError({ code: AnimeErrorCode.OUTPUT_INVALID, message });
}

function safeFileName(fileName: string): string {
  if (!/^[a-z0-9][a-z0-9_-]*\.(mp3|wav|ogg|m4a|flac)$/i.test(fileName) || fileName.includes('..')) {
    invalid('Starter pack asset file name is invalid.');
  }
  return fileName;
}

export function resolveAssetBaseUrl(manifest: StarterPackManifest, env: NodeJS.ProcessEnv = process.env): string {
  const raw = String(env[manifest.asset_base_url_env] || '').trim();
  if (!raw) invalid(`${manifest.asset_base_url_env} is required.`);
  let parsed: URL;
  try {
    parsed = new URL(raw.endsWith('/') ? raw : `${raw}/`);
  } catch {
    invalid(`${manifest.asset_base_url_env} must be an absolute URL.`);
  }
  if (parsed.protocol !== 'https:' || parsed.username || parsed.password) {
    invalid(`${manifest.asset_base_url_env} must be a plain HTTPS URL.`);
  }
  return parsed.toString();
}

export function starterPackAssetUrl(baseUrl: string, fileName: string): string {
  const base = resolveAssetBaseUrl({ asset_base_url_env: 'ANIME_STARTER_PACK_ASSET_BASE_URL' } as StarterPackManifest, {
    ANIME_STARTER_PACK_ASSET_BASE_URL: baseUrl,
  });
  return new URL(safeFileName(fileName), base).toString();
}

export function validateStarterPackManifest(manifest: StarterPackManifest, baseUrl: string): StarterPackValidation {
  if (manifest.license !== 'CC0' || manifest.license_url !== STARTER_PACK_LICENSE_URL) {
    invalid('Starter pack must be strictly CC0.');
  }
  const bgm = Array.isArray(manifest.bgm) ? manifest.bgm : [];
  const sfx = Array.isArray(manifest.sfx) ? manifest.sfx : [];
  const bgmGenres = new Set(bgm.map((item) => item.genre));
  const sfxMediums = new Set(sfx.map((item) => item.medium));
  for (const genre of REQUIRED_GENRES) if (!bgmGenres.has(genre)) invalid(`Starter pack is missing genre ${genre}.`);
  for (const medium of REQUIRED_MEDIUMS) if (!sfxMediums.has(medium)) invalid(`Starter pack is missing medium ${medium}.`);

  const ids = new Set<string>();
  for (const item of [...bgm, ...sfx]) {
    if (!item.id || ids.has(item.id)) invalid('Starter pack ids must be unique.');
    ids.add(item.id);
    safeFileName(item.file_name);
    starterPackAssetUrl(baseUrl, item.file_name);
  }
  return {
    version: String(manifest.version),
    bgm_count: bgm.length,
    sfx_count: sfx.length,
    genres: REQUIRED_GENRES,
    mediums: REQUIRED_MEDIUMS,
  };
}
