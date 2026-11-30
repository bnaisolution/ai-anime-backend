import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { animeSupabase } from '../modules/anime/db/anime.supabase';
import { AnimeError, AnimeErrorCode } from '../modules/anime/errors/anime.errors';
import {
  resolveAssetBaseUrl,
  starterPackAssetUrl,
  validateStarterPackManifest,
  type StarterPackManifest,
} from '../modules/anime/audio/starterPack.service';

const MANIFEST_PATH = path.resolve(__dirname, '..', '..', 'assets', 'audio', 'starter_pack_v1', 'manifest.json');

function readManifest(): StarterPackManifest {
  try {
    return JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf8')) as StarterPackManifest;
  } catch {
    throw new AnimeError({ code: AnimeErrorCode.INTERNAL, message: 'Unable to read starter pack manifest.' });
  }
}

function contentHash(sourceId: string): string {
  return createHash('sha256').update(sourceId).digest('hex');
}

async function upsertByName(table: 'bgm_library' | 'sfx_library', source: string, nameColumn: string, rows: any[]): Promise<number> {
  const names = rows.map((row) => String(row[nameColumn]));
  const { data, error } = await animeSupabase.from(table).select(`id,${nameColumn}`).in(nameColumn, names);
  if (error) throw new AnimeError({ code: AnimeErrorCode.INTERNAL, message: `Starter pack ${table} lookup failed.` });
  const existing = new Map((data || []).map((row: any) => [String(row[nameColumn]), String(row.id)]));
  const missing = rows.filter((row) => !existing.has(String(row[nameColumn])));
  if (missing.length > 0) {
    const insertResult = await animeSupabase.from(table).insert(missing);
    if (insertResult.error) throw new AnimeError({ code: AnimeErrorCode.INTERNAL, message: `Starter pack ${table} seed failed.` });
  }
  for (const row of rows) {
    const id = existing.get(String(row[nameColumn]));
    if (!id) continue;
    const { error: updateError } = await animeSupabase.from(table).update({
      file_url: row.file_url,
      source: row.source,
      license: row.license,
      license_url: row.license_url,
      attribution_required: row.attribution_required,
    }).eq('id', id);
    if (updateError) throw new AnimeError({ code: AnimeErrorCode.INTERNAL, message: `Starter pack ${table} update failed.` });
  }
  return missing.length;
}

export async function seedStarterPack(): Promise<{ version: string; bgm_inserted: number; sfx_inserted: number; library_rows: number }> {
  const manifest = readManifest();
  const baseUrl = resolveAssetBaseUrl(manifest);
  const validation = validateStarterPackManifest(manifest, baseUrl);
  const source = validation.version;

  const bgmRows = manifest.bgm.map((item) => ({
    track_name: item.name,
    source,
    mood: item.mood,
    genre: item.genre,
    duration_sec: item.duration_sec,
    file_id: null,
    file_url: starterPackAssetUrl(baseUrl, item.file_name),
    license: 'CC0',
    license_url: manifest.license_url,
    attribution_required: false,
  }));
  const sfxRows = manifest.sfx.map((item) => ({
    sfx_name: item.name,
    source,
    category: item.category,
    tags: [...item.tags, item.medium],
    duration_sec: item.duration_sec,
    file_id: null,
    file_url: starterPackAssetUrl(baseUrl, item.file_name),
    license: 'CC0',
    license_url: manifest.license_url,
    attribution_required: false,
  }));
  const libraryRows = [
    ...manifest.bgm.map((item) => ({
      kind: 'BGM',
      tenant_id: null,
      user_id: null,
      category: item.genre,
      mood: item.mood,
      medium_tags: [],
      tags: [item.genre, item.mood],
      name: item.name,
      duration_sec: item.duration_sec,
      file_url: starterPackAssetUrl(baseUrl, item.file_name),
      file_id: null,
      storage_provider: null,
      license: 'CC0',
      license_url: manifest.license_url,
      attribution_required: false,
      attribution_text: null,
      source,
      source_id: item.id,
      source_url: starterPackAssetUrl(baseUrl, item.file_name),
      content_hash: contentHash(item.id),
      usage_count: 0,
    })),
    ...manifest.sfx.map((item) => ({
      kind: 'SFX',
      tenant_id: null,
      user_id: null,
      category: item.category,
      mood: null,
      medium_tags: [item.medium],
      tags: item.tags,
      name: item.name,
      duration_sec: item.duration_sec,
      file_url: starterPackAssetUrl(baseUrl, item.file_name),
      file_id: null,
      storage_provider: null,
      license: 'CC0',
      license_url: manifest.license_url,
      attribution_required: false,
      attribution_text: null,
      source,
      source_id: item.id,
      source_url: starterPackAssetUrl(baseUrl, item.file_name),
      content_hash: contentHash(item.id),
      usage_count: 0,
    })),
  ];

  const bgmInserted = await upsertByName('bgm_library', source, 'track_name', bgmRows);
  const sfxInserted = await upsertByName('sfx_library', source, 'sfx_name', sfxRows);
  const upsert = await animeSupabase
    .from('audio_library_items')
    .upsert(libraryRows, { onConflict: 'source,source_id' });
  if (upsert.error) throw new AnimeError({ code: AnimeErrorCode.INTERNAL, message: 'Starter pack library seed failed.' });

  return { version: source, bgm_inserted: bgmInserted, sfx_inserted: sfxInserted, library_rows: libraryRows.length };
}

if (require.main === module) {
  seedStarterPack()
    .then((result) => {
      console.log(JSON.stringify({
        event: 'starter_pack_seed_complete',
        version: result.version,
        bgm_inserted: result.bgm_inserted,
        sfx_inserted: result.sfx_inserted,
        library_rows: result.library_rows,
      }));
    })
    .catch(() => {
      console.error(JSON.stringify({ event: 'starter_pack_seed_failed' }));
      process.exitCode = 1;
    });
}
