import { AnimeError, AnimeErrorCode } from '../errors/anime.errors';
import type { AudioAsset, AudioKind } from './audio.types';

export type Cc0Provider = 'pixabay' | 'freesound' | 'internet_archive';

export interface Cc0FetchInput {
  provider?: Cc0Provider | string;
  kind: AudioKind;
  query: string;
  apiKeys?: Partial<Record<Cc0Provider, string>>;
}

const ALLOWED_HOSTS = new Set([
  'pixabay.com',
  'cdn.pixabay.com',
  'freesound.org',
  'cdn.freesound.org',
  'archive.org',
]);
const IA_FILE_HOST = /^ia\d+\.us\.archive\.org$/i;
const CC0_URL = 'creativecommons.org/publicdomain/zero/1.0';
const CC0_LICENSE_URL = 'https://creativecommons.org/publicdomain/zero/1.0/';

function unavailable(message: string): AnimeError {
  return new AnimeError({ code: AnimeErrorCode.PROVIDER_UNAVAILABLE, message, httpStatus: 503, retryable: true });
}

function invalid(message: string): AnimeError {
  return new AnimeError({ code: AnimeErrorCode.OUTPUT_INVALID, message, httpStatus: 422, retryable: false });
}

export function normalizeCc0License(license: unknown, licenseUrl: unknown): string | null {
  const raw = `${typeof license === 'string' ? license : ''} ${typeof licenseUrl === 'string' ? licenseUrl : ''}`.toLowerCase();
  if (!raw.trim()) return null;
  if (raw.includes(CC0_URL) || /\bcc0\b/.test(raw) || raw.includes('creative commons 0')) return 'CC0';
  return null;
}

export function assertCc0Asset(asset: Pick<AudioAsset, 'license' | 'license_url'>): void {
  if (normalizeCc0License(asset.license, asset.license_url) !== 'CC0') {
    throw invalid('Only CC0-licensed audio may be auto-fetched.');
  }
}

export function validateCc0Url(url: string): string {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw invalid('CC0 asset URL is invalid.');
  }
  if (parsed.protocol !== 'https:' || parsed.username || parsed.password) {
    throw invalid('CC0 asset URL must be a plain HTTPS URL.');
  }
  const host = parsed.hostname.toLowerCase();
  if (!ALLOWED_HOSTS.has(host) && !IA_FILE_HOST.test(host)) {
    throw invalid('CC0 asset host is not allowed.');
  }
  if (parsed.pathname.includes('..') || parsed.pathname.includes('//')) {
    throw invalid('CC0 asset URL contains an unsafe path.');
  }
  return parsed.toString();
}

function validateLicenseUrl(url: string): string {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw invalid('CC0 license URL is invalid.');
  }
  if (parsed.protocol !== 'https:' || parsed.username || parsed.password) {
    throw invalid('CC0 license URL must be a plain HTTPS URL.');
  }
  return parsed.toString();
}

function normalizeProvider(value: unknown): Cc0Provider {
  const provider = String(value || '').trim().toLowerCase().replace(/[-_]/g, '');
  if (provider === 'pixabay') return 'pixabay';
  if (provider === 'freesound') return 'freesound';
  if (provider === 'internetarchive' || provider === 'archiveorg' || provider === 'archive') return 'internet_archive';
  throw invalid('Unknown CC0 provider.');
}

function providerOrder(input: Cc0FetchInput): Cc0Provider[] {
  if (input.provider) return [normalizeProvider(input.provider)];
  return input.kind === 'BGM'
    ? ['internet_archive', 'pixabay', 'freesound']
    : ['freesound', 'internet_archive', 'pixabay'];
}

export function buildCc0ProviderRequest(input: Cc0FetchInput, provider: Cc0Provider): { url: string; headers: Record<string, string> } {
  const query = String(input.query || '').trim().slice(0, 120);
  if (!query) throw invalid('Auto-fetch query is required.');
  if (provider === 'pixabay') {
    const apiKey = String(input.apiKeys?.pixabay || '').trim();
    if (!apiKey) throw unavailable('Pixabay credentials are not configured for this user.');
    const url = new URL('https://pixabay.com/api/audio/');
    url.searchParams.set('key', apiKey);
    url.searchParams.set('q', query);
    url.searchParams.set('type', input.kind === 'BGM' ? 'music' : 'sound');
    url.searchParams.set('per_page', '10');
    return { url: validateCc0Url(url.toString()), headers: {} };
  }
  if (provider === 'freesound') {
    const apiKey = String(input.apiKeys?.freesound || '').trim();
    if (!apiKey) throw unavailable('Freesound credentials are not configured for this user.');
    const url = new URL('https://freesound.org/apiv2/search/text/');
    url.searchParams.set('query', query);
    url.searchParams.set('filter', 'license:"Creative Commons 0"');
    url.searchParams.set('fields', 'id,name,previews,license,duration,url');
    url.searchParams.set('page_size', '10');
    return { url: validateCc0Url(url.toString()), headers: { Authorization: `Token ${apiKey}` } };
  }
  const url = new URL('https://archive.org/advancedsearch.php');
  url.searchParams.set('q', `${query} AND licenseurl:(${CC0_URL})`);
  url.searchParams.set('fl[]', 'identifier');
  url.searchParams.set('fl[]', 'title');
  url.searchParams.set('fl[]', 'licenseurl');
  url.searchParams.set('rows', '10');
  url.searchParams.set('page', '1');
  url.searchParams.set('output', 'json');
  return { url: validateCc0Url(url.toString()), headers: {} };
}

async function getJson(url: string, headers: Record<string, string>, fetchImpl: typeof fetch): Promise<any> {
  validateCc0Url(url);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const response = await fetchImpl(url, { headers, redirect: 'manual', signal: controller.signal });
    if (!response.ok) throw unavailable(`CC0 provider request failed with status ${response.status}.`);
    const text = await response.text();
    if (text.length > 1_000_000) throw invalid('CC0 provider response is too large.');
    return JSON.parse(text);
  } catch (error) {
    if (error instanceof AnimeError) throw error;
    throw unavailable('CC0 provider request failed.');
  } finally {
    clearTimeout(timer);
  }
}

function assetFromCandidate(input: Cc0FetchInput, provider: Cc0Provider, candidate: {
  id: string;
  name: string;
  fileUrl: string;
  license: string;
  licenseUrl: string;
  durationSec?: number;
  sourceUrl?: string;
}): AudioAsset {
  assertCc0Asset({ license: candidate.license, license_url: candidate.licenseUrl });
  return {
    kind: input.kind,
    name: candidate.name,
    category: input.kind === 'BGM' ? 'cc0_auto_fetch' : undefined,
    mood: undefined,
    medium_tags: [],
    tags: [],
    duration_sec: candidate.durationSec ?? null,
    file_url: validateCc0Url(candidate.fileUrl),
    file_id: null,
    storage_provider: null,
    license: 'CC0',
    license_url: validateLicenseUrl(candidate.licenseUrl),
    attribution_required: false,
    attribution_text: null,
    source: `cc0:${provider}`,
    source_id: candidate.id,
    source_url: candidate.sourceUrl ? validateCc0Url(candidate.sourceUrl) : null,
    content_hash: null,
    tenant_id: null,
    user_id: null,
  };
}

function parsePixabay(input: Cc0FetchInput, json: any): AudioAsset {
  const hits = Array.isArray(json?.hits) ? json.hits : [];
  for (const hit of hits) {
    const license = normalizeCc0License(hit?.license, hit?.license_url);
    if (!license || !hit?.preview_url) continue;
    return assetFromCandidate(input, 'pixabay', {
      id: String(hit.id ?? hit.preview_url),
      name: String(hit.tags || hit.title || 'Pixabay CC0 audio'),
      fileUrl: String(hit.preview_url),
      license,
      licenseUrl: String(hit.license_url || CC0_LICENSE_URL),
      durationSec: Number(hit.duration) || undefined,
      sourceUrl: hit.page_url ? String(hit.page_url) : undefined,
    });
  }
  throw unavailable('No strict CC0 Pixabay result was found.');
}

function parseFreesound(input: Cc0FetchInput, json: any): AudioAsset {
  const results = Array.isArray(json?.results) ? json.results : [];
  for (const result of results) {
    const license = normalizeCc0License(result?.license, result?.license_url);
    const fileUrl = result?.previews?.['preview-hq-mp3'] || result?.previews?.['preview-mp3'];
    if (!license || !fileUrl) continue;
    return assetFromCandidate(input, 'freesound', {
      id: String(result.id ?? fileUrl),
      name: String(result.name || 'Freesound CC0 audio'),
      fileUrl: String(fileUrl),
      license,
      licenseUrl: String(result.license_url || CC0_LICENSE_URL),
      durationSec: Number(result.duration) || undefined,
      sourceUrl: result.url ? String(result.url) : undefined,
    });
  }
  throw unavailable('No strict CC0 Freesound result was found.');
}

async function parseInternetArchive(input: Cc0FetchInput, json: any, fetchImpl: typeof fetch): Promise<AudioAsset> {
  const docs = Array.isArray(json?.response?.docs) ? json.response.docs : [];
  for (const doc of docs) {
    const license = normalizeCc0License(doc?.license, doc?.licenseurl);
    const identifier = String(doc?.identifier || '');
    if (!license || !identifier) continue;
    const metadataUrl = validateCc0Url(`https://archive.org/metadata/${encodeURIComponent(identifier)}`);
    const metadata = await getJson(metadataUrl, {}, fetchImpl);
    const files = Array.isArray(metadata?.files) ? metadata.files : [];
    const file = files.find((entry: any) => /\.(mp3|wav|ogg|m4a|flac)$/i.test(String(entry?.name || '')))
      || files.find((entry: any) => String(entry?.format || '').toLowerCase().includes('audio'));
    if (!file?.name) continue;
    return assetFromCandidate(input, 'internet_archive', {
      id: identifier,
      name: String(doc.title || file.name),
      fileUrl: `https://archive.org/download/${encodeURIComponent(identifier)}/${encodeURIComponent(String(file.name))}`,
      license,
      licenseUrl: String(doc.licenseurl || CC0_LICENSE_URL),
      durationSec: Number(file.length) || undefined,
      sourceUrl: `https://archive.org/details/${encodeURIComponent(identifier)}`,
    });
  }
  throw unavailable('No strict CC0 Internet Archive result was found.');
}

export async function fetchCc0Asset(input: Cc0FetchInput, fetchImpl: typeof fetch = fetch): Promise<AudioAsset> {
  let lastError: unknown = null;
  for (const provider of providerOrder(input)) {
    try {
      const request = buildCc0ProviderRequest(input, provider);
      const json = await getJson(request.url, request.headers, fetchImpl);
      if (provider === 'pixabay') return parsePixabay(input, json);
      if (provider === 'freesound') return parseFreesound(input, json);
      return await parseInternetArchive(input, json, fetchImpl);
    } catch (error) {
      lastError = error;
      if (input.provider) throw error;
    }
  }
  if (lastError instanceof AnimeError) throw lastError;
  throw unavailable('No CC0 provider returned an allowed asset.');
}
