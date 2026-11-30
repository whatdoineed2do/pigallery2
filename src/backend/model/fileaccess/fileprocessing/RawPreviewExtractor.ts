import { exiftool } from 'exiftool-vendored';
import sharp from 'sharp';
import path from 'path';
import { Logger } from '../../../Logger';

const PREVIEW_TAGS = ['PreviewImage', 'JpgFromRaw', 'OtherImage'] as const;

export async function resolveSharpSource(
  filePath: string,
  rawExtensions: readonly string[]
): Promise<Buffer | string> {
  const ext = path.extname(filePath).toLowerCase();
  const normalizedRawExts = new Set(
    rawExtensions.map((e) => {
      const clean = e.trim().toLowerCase().replace(/^\./, '');
      return clean ? `.${clean}` : '';
    })
  );

  Logger.debug(
    `[RawPreviewExtractor] file=${filePath} ext=${ext} rawExts=${JSON.stringify([...normalizedRawExts])}`
  );

  // Fast path: standard photos read directly from disk by sharp
  if (!normalizedRawExts.has(ext)) {
    Logger.silly(`[RawPreviewExtractor] non-RAW extension (${ext}), passing filePath directly`);
    return filePath;
  }

  // RAW path: extract largest embedded JPEG preview into a Buffer
  for (const tag of PREVIEW_TAGS) {
    try {
      const candidate = await exiftool.extractBinaryTagToBuffer(tag, filePath);
      if (!candidate || candidate.length === 0) {
        Logger.debug(`[RawPreviewExtractor] tag=${tag} returned empty buffer for ${filePath}`);
        continue;
      }

      const valid = await isValidImageBuffer(candidate);
      Logger.debug(
        `[RawPreviewExtractor] tag=${tag} bytes=${candidate.length} validImage=${valid} file=${filePath}`
      );

      if (valid) {
        return candidate;
      }
    } catch (err) {
      // Tag absent on this file/camera; try next candidate
       Logger.debug(
        `[RawPreviewExtractor] tag=${tag} failed for ${filePath}: ${(err as Error).message}`
      );
    }
  }

  // Fallback to original file path if no embedded preview exists
  Logger.warn(`[RawPreviewExtractor] no valid preview found for ${filePath}, falling back to raw file`);
  return filePath;
}

async function isValidImageBuffer(buf: Buffer): Promise<boolean> {
  try {
    const meta = await sharp(buf).metadata();
    return Boolean(meta.width && meta.height && meta.width > 0 && meta.height > 0);
  } catch {
    return false;
  }
}

export async function closeExifTool(): Promise<void> {
  await exiftool.end();
}
