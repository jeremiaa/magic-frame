/** Helpers for Apple's public iCloud Shared Album links (legacy sharedstreams and CloudKit). */
export type IcloudSharedStreamsAlbum = {
  kind: "sharedstreams";
  token: string;
  serverPartition: number;
  streamGuid?: string;
};

export type IcloudCloudKitAlbum = {
  kind: "cloudkit";
  shortGUID: string;
};

export type IcloudAlbum = IcloudSharedStreamsAlbum | IcloudCloudKitAlbum;

export type IcloudPhoto = {
  photoGuid: string;
  width?: number | string;
  height?: number | string;
  caption?: string;
  timestamp?: number;
  derivatives: Array<{ checksum: string; width?: number | string; height?: number | string }>
    | Record<string, { checksum: string; width?: number | string; height?: number | string }>;
};

export type CloudKitFieldValue = {
  value?: unknown;
  type?: string;
};

export type CloudKitFields = Record<string, CloudKitFieldValue | undefined>;

export type CloudKitRecord = {
  recordName?: string;
  recordType?: string;
  fields?: CloudKitFields;
};

export type CloudKitPhoto = {
  assetId: string;
  downloadUrl: string;
  rendition: string;
  fileType: string;
  width: number;
  height: number;
  caption?: string;
  timestamp?: number;
};

export type CloudKitAlbumListing = {
  title?: string;
  photos: CloudKitPhoto[];
  totalAssets: number;
  fromCache: boolean;
};

type CloudKitResolveResult = {
  zoneID?: Record<string, unknown>;
  requireAppleLogin?: boolean;
  serverErrorCode?: string;
  reason?: string;
  anonymousPublicAccess?: {
    token?: string;
    tokenTTL?: number;
    databasePartition?: string;
  };
  share?: {
    fields?: CloudKitFields;
  };
};

type ResolvedCloudKitAlbum = {
  zoneID: Record<string, unknown>;
  token: string;
  databasePartition: string;
  title?: string;
  expiresAt: number;
};

type CachedCloudKitListing = {
  title?: string;
  photos: CloudKitPhoto[];
  totalAssets: number;
  expiresAt: number;
};

type CloudKitCacheState = {
  resolveCache: Map<string, ResolvedCloudKitAlbum>;
  albumCache: Map<string, CachedCloudKitListing>;
  /** Auflistungen, die gerade laufen. */
  listings: Map<string, Promise<CloudKitAlbumListing>>;
};

const MAX_SHARED_ALBUM_TOKEN_LENGTH = 512;
const CLOUDKIT_SHORT_GUID_RE = /^[A-Za-z0-9_-]{20,40}$/;
const CLOUDKIT_ASSET_ID_RE = /^[A-Za-z0-9_:+=-]{8,128}$/;
const ICLOUD_HOST_RE = /^[a-z0-9.-]+\.icloud\.com$/i;
const ICLOUD_CONTENT_HOST_RE = /^[a-z0-9.-]+\.icloud-content\.com$/i;

const CLOUDKIT_DATABASE_PATH = "/database/1/com.apple.photos.cloud/production";
const CLOUDKIT_RESOLVE_URL =
  `https://ckdatabasews.icloud.com${CLOUDKIT_DATABASE_PATH}/public/records/resolve?remapEnums=true`;
const CLOUDKIT_ORIGIN = "https://photos.icloud.com";
const CLOUDKIT_ALBUM_QUERY = "CPLAssetAndMasterByAssetDateWithoutHiddenOrDeleted";
const CLOUDKIT_PAGE_SIZE = 200;
const CLOUDKIT_MAX_PAGES = 60;
const CLOUDKIT_DEFAULT_RESOLVE_TTL_MS = 5 * 60_000;
const CLOUDKIT_MAX_RESOLVE_TTL_MS = 30 * 60_000;
const CLOUDKIT_TOKEN_REFRESH_BUFFER_MS = 60_000;
const CLOUDKIT_ALBUM_CACHE_TTL_MS = 5 * 60_000;
/** So lange nach Ablauf darf ein einzelnes Foto noch aus der alten Liste kommen. */
const CLOUDKIT_ALBUM_STALE_MS = 30 * 60_000;
/** Zeit für eine Anfrage an Apple und für ein ganzes Album. */
const CLOUDKIT_REQUEST_TIMEOUT_MS = 20_000;
const CLOUDKIT_LISTING_TIMEOUT_MS = 180_000;
const CLOUDKIT_MAX_CACHE_ENTRIES = 64;

const BROWSER_IMAGE_EXTENSIONS: Record<string, string> = {
  "public.jpeg": ".jpg",
  "public.png": ".png",
  "com.compuserve.gif": ".gif",
  "org.webmproject.webp": ".webp",
};

const MOVIE_FILE_TYPES = new Set([
  "com.apple.quicktime-movie",
  "public.mpeg-4",
  "public.avi",
  "public.mpeg",
  "public.mpeg-2-video",
  "public.mpeg-2-transport-stream",
  "public.3gpp",
  "public.3gpp2",
  "public.dv-movie",
  "com.microsoft.windows-media-wmv",
  "org.matroska.mkv",
  "com.adobe.flash.video",
  "org.webmproject.webm",
  "public.movie",
  "public.video",
]);

class CloudKitAuthError extends Error {
  status: number;

  constructor(status: number) {
    super(`Apple's Shared Album service returned ${status}.`);
    this.name = "CloudKitAuthError";
    this.status = status;
  }
}

const GLOBAL_CACHE_KEY = "__mfIcloudCloudKitState" as const;

function getCloudKitCacheState(): CloudKitCacheState {
  const holder = globalThis as typeof globalThis & {
    [GLOBAL_CACHE_KEY]?: CloudKitCacheState;
  };
  if (!holder[GLOBAL_CACHE_KEY]) {
    holder[GLOBAL_CACHE_KEY] = {
      resolveCache: new Map(),
      albumCache: new Map(),
      listings: new Map(),
    };
  }
  return holder[GLOBAL_CACHE_KEY];
}

function setBoundedCacheEntry<T>(cache: Map<string, T>, key: string, value: T) {
  if (cache.has(key)) {
    cache.delete(key);
  } else if (cache.size >= CLOUDKIT_MAX_CACHE_ENTRIES) {
    const oldestKey = cache.keys().next().value;
    if (oldestKey !== undefined) cache.delete(oldestKey);
  }
  cache.set(key, value);
}

export function clearIcloudCloudKitCaches() {
  const { resolveCache, albumCache, listings } = getCloudKitCacheState();
  resolveCache.clear();
  albumCache.clear();
  listings.clear();
}

export function isValidIcloudContentHost(hostname: string): boolean {
  return ICLOUD_CONTENT_HOST_RE.test(hostname);
}

export function validateIcloudContentUrl(rawUrl: string): string | null {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return null;
  }
  if (
    parsed.protocol !== "https:" ||
    parsed.username ||
    parsed.password ||
    !isValidIcloudContentHost(parsed.hostname)
  ) {
    return null;
  }
  return parsed.toString();
}

export function validateCloudKitPartition(rawPartition: string): string | null {
  let parsed: URL;
  try {
    parsed = new URL(rawPartition);
  } catch {
    return null;
  }
  if (
    parsed.protocol !== "https:" ||
    parsed.username ||
    parsed.password ||
    !ICLOUD_HOST_RE.test(parsed.hostname)
  ) {
    return null;
  }
  return parsed.origin;
}

export function isValidCloudKitAssetId(value: string): boolean {
  return CLOUDKIT_ASSET_ID_RE.test(value);
}

/**
 * Parse public Shared Album links copied from Apple Photos. Supports both
 * current CloudKit links (https://photos.icloud.com/shared/album/<shortGUID>)
 * and legacy sharedstreams links (https://www.icloud.com/sharedalbum/#...).
 */
export function parseIcloudSharedAlbumUrl(input: string): IcloudAlbum {
  let url: URL;
  try {
    url = new URL(input.trim());
  } catch {
    throw new Error("Enter a valid iCloud Shared Album URL.");
  }

  if (url.protocol !== "https:" || !/(^|\.)icloud\.com$/i.test(url.hostname)) {
    throw new Error("Use a public https://photos.icloud.com/shared/album/ or https://www.icloud.com/sharedalbum/ link.");
  }

  if (/^\/shared\/album(?:\/|$)/i.test(url.pathname)) {
    if (!/^(?:photos\.|www\.)?icloud\.com$/i.test(url.hostname)) {
      throw new Error("Use a public https://photos.icloud.com/shared/album/ or https://www.icloud.com/sharedalbum/ link.");
    }
    if (/^\/shared\/album\/?$/i.test(url.pathname)) {
      throw new Error("The iCloud Shared Album link is missing its share ID.");
    }
    const match = url.pathname.match(/^\/shared\/album\/([^/]+)\/?$/i);
    const shortGUID = match?.[1] ?? "";
    if (!CLOUDKIT_SHORT_GUID_RE.test(shortGUID)) {
      throw new Error("This iCloud Shared Album link format is unsupported. Please copy a fresh public link from Photos.");
    }
    return { kind: "cloudkit", shortGUID };
  }

  if (!/^\/sharedalbum(?:\/|$)/i.test(url.pathname)) {
    throw new Error("This is not an iCloud Shared Album link. Copy the link from the album’s Share menu.");
  }

  let hash: string;
  try {
    hash = decodeURIComponent(url.hash.replace(/^#/, "")).trim();
  } catch {
    throw new Error("This iCloud Shared Album link format is unsupported. Please copy a fresh public link from Photos.");
  }
  if (!hash || hash.length > MAX_SHARED_ALBUM_TOKEN_LENGTH) {
    throw new Error("The iCloud Shared Album link is missing its share token.");
  }

  if (hash.startsWith("v2;")) {
    const parts = hash.split(";");
    const serverPartition = Number(parts[1]);
    const streamGuid = parts[2];
    const token = parts[3];
    if (!Number.isInteger(serverPartition) || serverPartition < 0 || !streamGuid || !token) {
      throw new Error("This iCloud Shared Album link is incomplete or unsupported.");
    }
    return { kind: "sharedstreams", token, serverPartition, streamGuid };
  }

  // Legacy links use a capital-letter token (optionally followed by ';photoGuid'
  // when copied while viewing a single photo). Apple base62-decodes the
  // character after A, or the next two after B/C/D, as the initial partition.
  // Newer #D... tokens are longer base64url-style tokens that can include '-'
  // and '_' after the base62 partition prefix. The complete token is sent to
  // Apple, matching its official web client.
  const semiIndex = hash.indexOf(";");
  const v3Token = semiIndex >= 0 ? hash.slice(0, semiIndex) : hash;
  const photoSuffix = semiIndex >= 0 ? hash.slice(semiIndex + 1) : "";
  const validPhotoSuffix = semiIndex < 0 || /^[0-9A-Za-z-]+$/.test(photoSuffix);

  if (validPhotoSuffix && /^A[0-9A-Za-z][0-9A-Za-z_-]{6,}$/.test(v3Token)) {
    return { kind: "sharedstreams", token: v3Token, serverPartition: base62ToNumber(v3Token.slice(1, 2)) };
  }
  if (validPhotoSuffix && /^[BCD][0-9A-Za-z]{2}[0-9A-Za-z_-]{5,}$/.test(v3Token)) {
    return { kind: "sharedstreams", token: v3Token, serverPartition: base62ToNumber(v3Token.slice(1, 3)) };
  }

  throw new Error("This iCloud Shared Album link format is unsupported. Please copy a fresh public link from Photos.");
}

function base62ToNumber(value: string) {
  const alphabet = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";
  let result = 0;
  for (const character of value) result = result * 62 + alphabet.indexOf(character);
  return result;
}

export function sharedAlbumBaseUrl(album: IcloudSharedStreamsAlbum) {
  const partition = String(album.serverPartition).padStart(2, "0");
  return `https://p${partition}-sharedstreams.icloud.com/${encodeURIComponent(album.token)}/sharedstreams`;
}

/** Apple selects the actual stream host with a JSON response and status 330. */
export async function fetchSharedAlbumJson<T>(
  album: IcloudSharedStreamsAlbum,
  path: "webstream" | "webasseturls",
  body: Record<string, unknown>,
  signal?: AbortSignal,
): Promise<T> {
  let baseUrl = sharedAlbumBaseUrl(album);
  const headers = { "Content-Type": "application/json", Accept: "application/json" };
  for (let attempt = 0; attempt < 2; attempt++) {
    const response = await fetch(`${baseUrl}/${path}`, {
      method: "POST",
      headers,
      body: JSON.stringify(body),
      signal,
      redirect: "manual",
    });
    if (response.status === 330 || response.status === 301 || response.status === 302) {
      let host = response.headers.get("X-Apple-MMe-Host");
      if (!host && response.status === 330) {
        const redirect = await response.json() as { [key: string]: string };
        host = redirect["X-Apple-MMe-Host"];
      }
      if (!host || !ICLOUD_HOST_RE.test(host)) {
        throw new Error("Apple returned an invalid Shared Album server host.");
      }
      baseUrl = `https://${host}/${encodeURIComponent(album.token)}/sharedstreams`;
      continue;
    }
    if (!response.ok) {
      throw new Error(response.status === 404
        ? "The shared album was not found. Check that the link is public and still active."
        : `Apple's Shared Album service returned ${response.status}.`);
    }
    return await response.json() as T;
  }
  throw new Error("Apple could not resolve the Shared Album server.");
}

function parsePhotoDimension(value: number | string | undefined): number | null {
  if (typeof value === "number") return Number.isFinite(value) && value >= 0 ? value : null;
  if (typeof value === "string" && value.trim()) {
    const parsed = Number(value);
    return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
  }
  return null;
}

export function choosePhotoDerivative(photo: IcloudPhoto) {
  const derivatives = (Array.isArray(photo.derivatives)
    ? photo.derivatives
    : Object.values(photo.derivatives ?? {}))
    .filter((d) => d?.checksum);
  if (derivatives.length === 0) return null;
  // Prefer a usable large derivative without downloading the original full
  // resolution on the server. Dimensions are optional and may arrive as
  // numeric strings in Apple's webstream JSON.
  const sized = derivatives.filter(
    (d) => parsePhotoDimension(d.width) !== null && parsePhotoDimension(d.height) !== null,
  );
  const best = (sized.length ? sized : derivatives).reduce((a, b) =>
    ((parsePhotoDimension(b.width) ?? 0) * (parsePhotoDimension(b.height) ?? 0)) >
    ((parsePhotoDimension(a.width) ?? 0) * (parsePhotoDimension(a.height) ?? 0))
      ? b
      : a,
  );
  return best.checksum;
}

function getFieldString(fields: CloudKitFields | undefined, name: string): string {
  const value = fields?.[name]?.value;
  return typeof value === "string" ? value : "";
}

function getFieldNumber(fields: CloudKitFields | undefined, name: string): number {
  const value = fields?.[name]?.value;
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

function decodeBase64Utf8(encoded: string): string {
  if (!encoded) return "";
  try {
    return Buffer.from(encoded, "base64").toString("utf8");
  } catch {
    return "";
  }
}

function isMovieFileType(fileType: string): boolean {
  const lower = fileType.toLowerCase();
  return MOVIE_FILE_TYPES.has(lower) || /[.-](movie|video)$/.test(lower);
}

function buildRenditionFilename(originalFilename: string, extension: string): string {
  const baseName = originalFilename
    .split(/[\\/]/)
    .pop()
    ?.replace(/\.[^.]+$/, "")
    .replace(/[\u0000-\u001f]/g, "")
    .trim();
  return `${baseName || "photo"}${extension}`;
}

type CloudKitRenditionCandidate = {
  name: string;
  fileType: string;
  downloadUrl: string;
  width: number;
  height: number;
  size: number;
};

function renditionPriority(name: string): number {
  switch (name) {
    case "JPEGLarge":
      return 5;
    case "JPEGFull":
      return 4;
    case "JPEGMed":
      return 3;
    case "Original":
      return 1;
    case "JPEGThumb":
      return 0;
    default:
      return 2;
  }
}

function extractImageRenditions(
  fields: CloudKitFields | undefined,
  originalFilename: string,
): CloudKitRenditionCandidate[] {
  if (!fields) return [];
  const candidates: CloudKitRenditionCandidate[] = [];
  for (const [key, field] of Object.entries(fields)) {
    const match = key.match(/^res(.+)Res$/);
    if (!match) continue;
    const rawValue = field?.value;
    if (!rawValue || typeof rawValue !== "object" || Array.isArray(rawValue)) continue;
    const rawDownloadUrl = (rawValue as { downloadURL?: unknown }).downloadURL;
    if (typeof rawDownloadUrl !== "string" || !rawDownloadUrl) continue;

    const name = match[1];
    const fileType = getFieldString(fields, `res${name}FileType`).toLowerCase();
    const extension = BROWSER_IMAGE_EXTENSIONS[fileType];
    if (!extension) continue;

    const filename = buildRenditionFilename(originalFilename, extension);
    const expandedUrl = rawDownloadUrl.replaceAll("${f}", encodeURIComponent(filename));
    const downloadUrl = validateIcloudContentUrl(expandedUrl);
    if (!downloadUrl) continue;

    const rawSize = (rawValue as { size?: unknown }).size;
    candidates.push({
      name,
      fileType,
      downloadUrl,
      width: getFieldNumber(fields, `res${name}Width`),
      height: getFieldNumber(fields, `res${name}Height`),
      size: typeof rawSize === "number" && Number.isFinite(rawSize) ? rawSize : 0,
    });
  }
  return candidates;
}

function chooseBestCloudKitRendition(
  candidates: CloudKitRenditionCandidate[],
): CloudKitRenditionCandidate | null {
  if (candidates.length === 0) return null;
  return candidates.reduce((best, current) => {
    const bestPriority = renditionPriority(best.name);
    const currentPriority = renditionPriority(current.name);
    if (currentPriority !== bestPriority) {
      return currentPriority > bestPriority ? current : best;
    }
    const bestArea = best.width * best.height;
    const currentArea = current.width * current.height;
    if (currentArea !== bestArea) {
      return currentArea > bestArea ? current : best;
    }
    return current.size > best.size ? current : best;
  });
}

/**
 * Pair CloudKit CPLAsset and CPLMaster records and pick one browser-displayable
 * image rendition per still photo. Videos and non-browser formats (such as HEIC
 * originals) are skipped; edited renditions on CPLAsset take precedence over
 * CPLMaster renditions.
 */
export function extractCloudKitPhotos(records: CloudKitRecord[]): {
  photos: CloudKitPhoto[];
  totalAssets: number;
} {
  const masters = new Map<string, CloudKitFields>();
  for (const record of records) {
    if (record.recordType === "CPLMaster" && typeof record.recordName === "string" && record.fields) {
      masters.set(record.recordName, record.fields);
    }
  }

  const photos: CloudKitPhoto[] = [];
  let totalAssets = 0;

  for (const record of records) {
    if (record.recordType !== "CPLAsset" || typeof record.recordName !== "string" || !record.fields) {
      continue;
    }
    const assetFields = record.fields;
    const masterRefValue = assetFields.masterRef?.value;
    const masterRecordName =
      masterRefValue && typeof masterRefValue === "object" && !Array.isArray(masterRefValue)
        ? (masterRefValue as { recordName?: unknown }).recordName
        : undefined;
    if (typeof masterRecordName !== "string") continue;

    const masterFields = masters.get(masterRecordName);
    if (!masterFields) continue;

    // Live Photos have duration 0 (or unset) and a still original file type;
    // true videos have positive duration or a movie original file type.
    if (getFieldNumber(assetFields, "duration") > 0) continue;
    const originalFileType = getFieldString(masterFields, "resOriginalFileType");
    if (originalFileType && isMovieFileType(originalFileType)) continue;

    totalAssets += 1;

    const originalFilename = decodeBase64Utf8(getFieldString(masterFields, "filenameEnc"));
    const editedRenditions = extractImageRenditions(assetFields, originalFilename);
    const chosen = chooseBestCloudKitRendition(
      editedRenditions.length > 0
        ? editedRenditions
        : extractImageRenditions(masterFields, originalFilename),
    );
    if (!chosen) continue;

    let width = chosen.width;
    let height = chosen.height;
    const orientation = getFieldNumber(assetFields, "orientation");
    if (chosen.name === "Original" && orientation >= 5 && orientation <= 8) {
      [width, height] = [height, width];
    }

    const assetDate = getFieldNumber(assetFields, "assetDate");
    const caption = decodeBase64Utf8(getFieldString(assetFields, "captionEnc")).trim();

    photos.push({
      assetId: record.recordName,
      downloadUrl: chosen.downloadUrl,
      rendition: chosen.name,
      fileType: chosen.fileType,
      width,
      height,
      ...(caption ? { caption } : {}),
      ...(assetDate > 0 ? { timestamp: assetDate } : {}),
    });
  }

  return { photos, totalAssets };
}

function isAbortOrTimeout(error: unknown): boolean {
  return error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError");
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function requestSignal(deadline?: AbortSignal): AbortSignal {
  const own = AbortSignal.timeout(CLOUDKIT_REQUEST_TIMEOUT_MS);
  return deadline ? AbortSignal.any([deadline, own]) : own;
}

async function resolveCloudKitAlbum(
  shortGUID: string,
  signal?: AbortSignal,
  options?: { forceRefresh?: boolean; fetchImpl?: typeof fetch },
): Promise<ResolvedCloudKitAlbum> {
  const { resolveCache } = getCloudKitCacheState();
  const now = Date.now();
  if (!options?.forceRefresh) {
    const cached = resolveCache.get(shortGUID);
    if (cached && cached.expiresAt > now) {
      return cached;
    }
  }

  const fetchFn = options?.fetchImpl ?? fetch;
  let response: Response;
  try {
    response = await fetchFn(CLOUDKIT_RESOLVE_URL, {
      method: "POST",
      headers: {
        "Content-Type": "text/plain",
        Origin: CLOUDKIT_ORIGIN,
      },
      body: JSON.stringify({ shortGUIDs: [{ value: shortGUID }] }),
      signal: requestSignal(signal),
    });
  } catch (error) {
    if (isAbortOrTimeout(error)) throw error;
    throw new Error("Unable to reach Apple's Shared Album service.");
  }

  if (!response.ok) {
    throw new Error(response.status === 404
      ? "The shared album was not found. Check that the link is public and still active."
      : `Apple's Shared Album service returned ${response.status}.`);
  }

  const data = await response.json() as { results?: CloudKitResolveResult[] };
  const result = Array.isArray(data.results) ? data.results[0] : undefined;
  if (!result) {
    throw new Error("The shared album was not found. Check that the link is public and still active.");
  }

  if (result.serverErrorCode) {
    if (result.serverErrorCode === "NOT_FOUND") {
      throw new Error("The shared album was not found. Check that the link is public and still active.");
    }
    if (result.serverErrorCode === "ACCESS_DENIED" || result.serverErrorCode === "AUTHENTICATION_REQUIRED") {
      throw new Error("This shared album is not public. Enable 'Anyone with the Link' in Photos.");
    }
    throw new Error("Apple's Shared Album service could not resolve this album.");
  }

  const access = result.anonymousPublicAccess;
  if (
    result.requireAppleLogin === true ||
    !isPlainObject(result.zoneID) ||
    !access?.token ||
    !access?.databasePartition
  ) {
    throw new Error("This shared album is not public. Enable 'Anyone with the Link' in Photos.");
  }

  const databasePartition = validateCloudKitPartition(access.databasePartition);
  if (!databasePartition) {
    throw new Error("Apple returned an invalid Shared Album server host.");
  }

  const rawTtl = typeof access.tokenTTL === "number" && Number.isFinite(access.tokenTTL)
    ? access.tokenTTL
    : null;
  let cacheDurationMs = CLOUDKIT_DEFAULT_RESOLVE_TTL_MS;
  if (rawTtl !== null) {
    cacheDurationMs = rawTtl > CLOUDKIT_TOKEN_REFRESH_BUFFER_MS
      ? Math.min(rawTtl - CLOUDKIT_TOKEN_REFRESH_BUFFER_MS, CLOUDKIT_MAX_RESOLVE_TTL_MS)
      : 0;
  }

  const rawTitle = result.share?.fields?.["cloudkit.title"]?.value;
  const resolved: ResolvedCloudKitAlbum = {
    zoneID: result.zoneID,
    token: access.token,
    databasePartition,
    ...(typeof rawTitle === "string" && rawTitle.trim() ? { title: rawTitle.trim() } : {}),
    expiresAt: now + cacheDurationMs,
  };

  if (cacheDurationMs > 0) {
    setBoundedCacheEntry(resolveCache, shortGUID, resolved);
  } else {
    resolveCache.delete(shortGUID);
  }
  return resolved;
}

async function queryCloudKitRecords(
  resolved: ResolvedCloudKitAlbum,
  signal?: AbortSignal,
  fetchImpl?: typeof fetch,
): Promise<CloudKitRecord[]> {
  const fetchFn = fetchImpl ?? fetch;
  const queryUrl =
    `${resolved.databasePartition}${CLOUDKIT_DATABASE_PATH}/shared/records/query` +
    `?remapEnums=true&publicAccessAuthToken=${encodeURIComponent(resolved.token)}`;

  const allRecords: CloudKitRecord[] = [];
  let continuationMarker = "";

  for (let page = 0; page < CLOUDKIT_MAX_PAGES; page++) {
    const payload: Record<string, unknown> = {
      query: {
        recordType: CLOUDKIT_ALBUM_QUERY,
        filterBy: [
          {
            fieldName: "direction",
            comparator: "EQUALS",
            fieldValue: { value: "ASCENDING", type: "STRING" },
          },
        ],
      },
      zoneID: resolved.zoneID,
      resultsLimit: CLOUDKIT_PAGE_SIZE,
    };
    if (continuationMarker) {
      payload.continuationMarker = continuationMarker;
    }

    let response: Response;
    try {
      response = await fetchFn(queryUrl, {
        method: "POST",
        headers: {
          "Content-Type": "text/plain",
          Origin: CLOUDKIT_ORIGIN,
        },
        body: JSON.stringify(payload),
        signal: requestSignal(signal),
      });
    } catch (error) {
      if (isAbortOrTimeout(error)) throw error;
      // Do not rethrow transport errors verbatim as they may carry the URL/token.
      throw new Error("Unable to reach Apple's Shared Album service.");
    }

    if (response.status === 401 || response.status === 403) {
      throw new CloudKitAuthError(response.status);
    }
    if (!response.ok) {
      throw new Error(response.status === 404
        ? "The shared album was not found. Check that the link is public and still active."
        : `Apple's Shared Album service returned ${response.status}.`);
    }

    const data = await response.json() as {
      records?: CloudKitRecord[];
      continuationMarker?: string;
    };
    const pageRecords = Array.isArray(data.records) ? data.records : [];
    allRecords.push(...pageRecords);

    const nextMarker = typeof data.continuationMarker === "string" ? data.continuationMarker : "";
    if (!nextMarker || pageRecords.length === 0 || nextMarker === continuationMarker) {
      return allRecords;
    }
    continuationMarker = nextMarker;
  }

  return allRecords;
}

/** Wartet auf eine gemeinsame Auflistung, aber höchstens so lange wie der eigene Aufrufer. */
function waitFor<T>(work: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) return work;
  return new Promise<T>((resolve, reject) => {
    const giveUp = () => reject(signal.reason);
    if (signal.aborted) return giveUp();
    signal.addEventListener("abort", giveUp, { once: true });
    work.then(resolve, reject).finally(() => signal.removeEventListener("abort", giveUp));
  });
}

/**
 * Resolve and list a CloudKit public shared album, caching both the resolved
 * anonymous access token (until shortly before tokenTTL) and the album photo
 * listing (for a few minutes) in memory so photo requests do not re-list the
 * whole album. On 401/403 from query, re-resolves once.
 *
 * There is at most one listing per album at a time, and everybody who asks
 * meanwhile waits for it. `signal` only ends the waiting: a big album takes
 * dozens of requests, and a listing that is thrown away halfway would start at
 * page one the next time and never finish.
 *
 * `allowStale` hands out a listing that ran out a short while ago and renews it
 * in the background. Meant for single photos, which are on a screen right now.
 */
export async function fetchCloudKitAlbumListing(
  shortGUID: string,
  signal?: AbortSignal,
  options?: { forceRefresh?: boolean; allowStale?: boolean; fetchImpl?: typeof fetch },
): Promise<CloudKitAlbumListing> {
  const { albumCache, listings } = getCloudKitCacheState();
  const now = Date.now();
  const cached = options?.forceRefresh ? undefined : albumCache.get(shortGUID);
  const known: CloudKitAlbumListing | null = cached
    ? { title: cached.title, photos: cached.photos, totalAssets: cached.totalAssets, fromCache: true }
    : null;
  if (known && cached && cached.expiresAt > now) return known;

  let listing = listings.get(shortGUID);
  if (!listing) {
    listing = listCloudKitAlbum(shortGUID, options).finally(() => {
      if (listings.get(shortGUID) === listing) listings.delete(shortGUID);
    });
    // Vielleicht wartet am Ende niemand mehr darauf. Ein Fehler ohne Empfänger
    // würde sonst den ganzen Prozess beenden.
    listing.catch(() => {});
    listings.set(shortGUID, listing);
  }
  if (known && cached && options?.allowStale && cached.expiresAt + CLOUDKIT_ALBUM_STALE_MS > now) return known;
  return waitFor(listing, signal);
}

async function listCloudKitAlbum(
  shortGUID: string,
  options?: { forceRefresh?: boolean; fetchImpl?: typeof fetch },
): Promise<CloudKitAlbumListing> {
  const { resolveCache, albumCache } = getCloudKitCacheState();
  const deadline = AbortSignal.timeout(CLOUDKIT_LISTING_TIMEOUT_MS);

  let resolved = await resolveCloudKitAlbum(shortGUID, deadline, options);
  let records: CloudKitRecord[];
  try {
    records = await queryCloudKitRecords(resolved, deadline, options?.fetchImpl);
  } catch (error) {
    if (!(error instanceof CloudKitAuthError)) throw error;
    resolveCache.delete(shortGUID);
    resolved = await resolveCloudKitAlbum(shortGUID, deadline, { ...options, forceRefresh: true });
    try {
      records = await queryCloudKitRecords(resolved, deadline, options?.fetchImpl);
    } catch (retryError) {
      if (retryError instanceof CloudKitAuthError) {
        throw new Error(`Apple's Shared Album service returned ${retryError.status}.`);
      }
      throw retryError;
    }
  }

  const { photos, totalAssets } = extractCloudKitPhotos(records);
  setBoundedCacheEntry(albumCache, shortGUID, {
    title: resolved.title,
    photos,
    totalAssets,
    expiresAt: Date.now() + CLOUDKIT_ALBUM_CACHE_TTL_MS,
  });
  return { title: resolved.title, photos, totalAssets, fromCache: false };
}
