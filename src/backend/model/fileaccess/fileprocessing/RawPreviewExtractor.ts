import { exiftool } from 'exiftool-vendored';
import sharp from 'sharp';
import path from 'path';
import { Logger } from '../../../Logger';

const THUMBNAIL_PREVIEW_TAGS = ['PreviewImage', 'JpgFromRaw', 'OtherImage'] as const;
const FULL_PREVIEW_TAGS = ['PreviewImage', 'JpgFromRaw'] as const;

interface PreviewCandidate {
  tag: string;
  buffer: Buffer;
  pixels: number;
  bytes: number;
}

function normalizeDotExtensions(extensions: readonly string[]): Set<string> {
  return new Set(
    extensions
      .map((e) => {
        const clean = e.trim().toLowerCase().replace(/^\./, '');
        return clean ? `.${clean}` : '';
      })
      .filter(Boolean)
  );
}

async function collectPreviewCandidates(
  filePath: string,
  tags: readonly string[],
  stopOnFirstValid: boolean
): Promise<PreviewCandidate[]> {
  const candidates: PreviewCandidate[] = [];

  for (const tag of tags) {
    try {
      const buf = await exiftool.extractBinaryTagToBuffer(tag, filePath);
      if (!buf || buf.length === 0) {
        Logger.debug(`[RawPreviewExtractor] tag=${tag} returned empty buffer for ${filePath}`);
        continue;
      }

      const meta = await sharp(buf).metadata();
      const valid = Boolean(meta.width && meta.height && meta.width > 0 && meta.height > 0);
      Logger.debug(
        `[RawPreviewExtractor] tag=${tag} bytes=${buf.length} validImage=${valid} file=${filePath}`
      );

      if (!valid || !meta.width || !meta.height) {
        continue;
      }

      candidates.push({
        tag,
        buffer: buf,
        pixels: meta.width * meta.height,
        bytes: buf.length,
      });

      if (stopOnFirstValid) {
        return candidates;
      }
    } catch (err) {
      Logger.debug(
        `[RawPreviewExtractor] tag=${tag} failed for ${filePath}: ${(err as Error).message}`
      );
    }
  }

  return candidates;
}

export async function resolveSharpSource(
  filePath: string,
  rawExtensions: readonly string[]
): Promise<Buffer | string> {
  const ext = path.extname(filePath).toLowerCase();
  const normalizedRawExts = normalizeDotExtensions(rawExtensions);

  Logger.debug(
    `[RawPreviewExtractor] file=${filePath} ext=${ext} rawExts=${JSON.stringify([...normalizedRawExts])}`
  );

  if (!normalizedRawExts.has(ext)) {
    Logger.silly(`[RawPreviewExtractor] non-RAW extension (${ext}), passing filePath directly`);
    return filePath;
  }

  const [firstValid] = await collectPreviewCandidates(filePath, THUMBNAIL_PREVIEW_TAGS, true);
  if (firstValid) {
    return firstValid.buffer;
  }

  Logger.warn(`[RawPreviewExtractor] no valid preview found for ${filePath}, falling back to raw file`);
  return filePath;
}

export async function extractLargestRawPreview(filePath: string): Promise<Buffer | null> {
  Logger.silly(`[RawPreviewExtractor] request for largest embedded RAW for ${filePath}`);

  const candidates = await collectPreviewCandidates(filePath, FULL_PREVIEW_TAGS, false);
  if (candidates.length === 0) {
    return null;
  }

  candidates.sort((a, b) => b.pixels - a.pixels || b.bytes - a.bytes);
  const best = candidates[0];
  Logger.debug(
    `[RawPreviewExtractor] selected tag=${best.tag} pixels=${best.pixels} bytes=${best.bytes} for ${filePath}`
  );
  return best.buffer;
}

export async function closeExifTool(): Promise<void> {
  await exiftool.end();
}
