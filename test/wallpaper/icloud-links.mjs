// Unit tests for iCloud Shared Album URL parsing, CloudKit record pairing,
// rendition selection, host validation, and resolve/query caching (no network).
//
//   node test/wallpaper/icloud-links.mjs
import assert from 'node:assert/strict';
import {
  choosePhotoDerivative,
  clearIcloudCloudKitCaches,
  extractCloudKitPhotos,
  fetchCloudKitAlbumListing,
  isValidCloudKitAssetId,
  isValidIcloudContentHost,
  parseIcloudSharedAlbumUrl,
  sharedAlbumBaseUrl,
  validateCloudKitPartition,
  validateIcloudContentUrl,
} from '../../src/lib/wallpaper-engine/icloud.ts';

let checks = 0;
const ok = (cond, msg) => { checks += 1; assert.ok(cond, msg); };
const eq = (actual, expected, msg) => { checks += 1; assert.deepEqual(actual, expected, msg); };
const throws = (fn, pattern, msg) => { checks += 1; assert.throws(fn, pattern, msg); };
const step = (title) => console.log(`\n── ${title}`);

const FAKE_SHORT_GUID = '00FakeAlbumGuidExample123'; // 25 chars
const FAKE_SHORT_GUID_20 = '00FakeGuidLen20Chars';
const FAKE_SHORT_GUID_40 = '00FakeGuidLen40Chars_With-Hyphen12345678';

step('URL parsing: CloudKit links');
eq(
  parseIcloudSharedAlbumUrl(`https://photos.icloud.com/shared/album/${FAKE_SHORT_GUID}`),
  { kind: 'cloudkit', shortGUID: FAKE_SHORT_GUID },
  'parses photos.icloud.com /shared/album/<id>',
);
eq(
  parseIcloudSharedAlbumUrl(`  https://www.icloud.com/shared/album/${FAKE_SHORT_GUID}/?ref=share#ignored  `),
  { kind: 'cloudkit', shortGUID: FAKE_SHORT_GUID },
  'parses www.icloud.com with trailing slash, query, fragment, and whitespace',
);
eq(
  parseIcloudSharedAlbumUrl(`https://photos.icloud.com/shared/album/${FAKE_SHORT_GUID_20}`),
  { kind: 'cloudkit', shortGUID: FAKE_SHORT_GUID_20 },
  'accepts 20-character shortGUID',
);
eq(
  parseIcloudSharedAlbumUrl(`https://photos.icloud.com/shared/album/${FAKE_SHORT_GUID_40}`),
  { kind: 'cloudkit', shortGUID: FAKE_SHORT_GUID_40 },
  'accepts 40-character shortGUID with hyphen and underscore',
);

step('URL parsing: legacy sharedstreams links');
const legacyB = parseIcloudSharedAlbumUrl('https://www.icloud.com/sharedalbum/#B00FakeToken12345');
eq(
  legacyB,
  { kind: 'sharedstreams', token: 'B00FakeToken12345', serverPartition: 0 },
  'parses legacy #B... link',
);
eq(
  sharedAlbumBaseUrl(legacyB),
  'https://p00-sharedstreams.icloud.com/B00FakeToken12345/sharedstreams',
  'builds sharedstreams base URL for legacy album',
);
eq(
  parseIcloudSharedAlbumUrl('https://www.icloud.com/sharedalbum/de-de/#A5FakeToken123'),
  { kind: 'sharedstreams', token: 'A5FakeToken123', serverPartition: 5 },
  'parses legacy #A... link with locale path segment',
);
eq(
  parseIcloudSharedAlbumUrl('https://www.icloud.com/sharedalbum/#v2;12;FAKE-STREAM-GUID;FAKE-TOKEN'),
  { kind: 'sharedstreams', token: 'FAKE-TOKEN', serverPartition: 12, streamGuid: 'FAKE-STREAM-GUID' },
  'parses legacy #v2;... link',
);
const fakeDToken = 'D2JFakeBase64UrlToken_With-HyphenAndUnderscore0123456789ABCDEFabcdef_012345678';
const legacyD = parseIcloudSharedAlbumUrl(`https://www.icloud.com/sharedalbum/#${fakeDToken}`);
eq(
  legacyD,
  { kind: 'sharedstreams', token: fakeDToken, serverPartition: 143 },
  'parses long #D... token containing underscore and hyphen',
);
eq(
  sharedAlbumBaseUrl(legacyD),
  `https://p143-sharedstreams.icloud.com/${encodeURIComponent(fakeDToken)}/sharedstreams`,
  'builds sharedstreams base URL for #D... album',
);
eq(
  parseIcloudSharedAlbumUrl(`https://www.icloud.com/sharedalbum/#${fakeDToken};11111111-2222-3333-4444-555555555555`),
  { kind: 'sharedstreams', token: fakeDToken, serverPartition: 143 },
  'strips optional ;photoGuid suffix from sharedstreams link',
);
eq(
  parseIcloudSharedAlbumUrl('https://www.icloud.com/sharedalbum/#A5Fake_Token-123'),
  { kind: 'sharedstreams', token: 'A5Fake_Token-123', serverPartition: 5 },
  'parses #A... token containing underscore and hyphen',
);

step('Sharedstreams derivative selection');
eq(
  choosePhotoDerivative({
    photoGuid: '11111111-2222-3333-4444-555555555555',
    width: '1537',
    height: '2305',
    derivatives: {
      '385': { checksum: '01thumbchecksum000000000000000000000000000', width: '257', height: '385' },
      '2305': { checksum: '01largechecksum000000000000000000000000000', width: '1537', height: '2305' },
      unsized: { checksum: '01unsizedchecksum0000000000000000000000000' },
    },
  }),
  '01largechecksum000000000000000000000000000',
  'picks largest derivative when width/height are numeric strings',
);

step('URL parsing: rejection cases');
for (const [label, badUrl] of [
  ['invalid URL', 'not a url'],
  ['http protocol', `http://photos.icloud.com/shared/album/${FAKE_SHORT_GUID}`],
  ['non-icloud domain', `https://example.com/shared/album/${FAKE_SHORT_GUID}`],
  ['lookalike domain', `https://photos.icloud.com.evil.test/shared/album/${FAKE_SHORT_GUID}`],
  ['wrong icloud subdomain for cloudkit', `https://calendar.icloud.com/shared/album/${FAKE_SHORT_GUID}`],
  ['wrong path', 'https://photos.icloud.com/photos/something'],
  ['missing cloudkit id', 'https://photos.icloud.com/shared/album/'],
  ['too short cloudkit id (19 chars)', 'https://photos.icloud.com/shared/album/00FakeShortId19Char'],
  ['too long cloudkit id (41 chars)', `https://photos.icloud.com/shared/album/${FAKE_SHORT_GUID_40}X`],
  ['invalid chars in cloudkit id', 'https://photos.icloud.com/shared/album/00FakeAlbumGuid+Invalid12'],
  ['extra path segment', `https://photos.icloud.com/shared/album/${FAKE_SHORT_GUID}/extra`],
  ['legacy missing hash', 'https://www.icloud.com/sharedalbum/'],
  ['legacy unsupported token', 'https://www.icloud.com/sharedalbum/#Z00Unsupported'],
  ['legacy non-base62 partition in #A token', 'https://www.icloud.com/sharedalbum/#A_FakeToken123'],
  ['legacy non-base62 partition in #D token', 'https://www.icloud.com/sharedalbum/#D2_FakeToken123'],
  ['legacy empty photoGuid suffix', 'https://www.icloud.com/sharedalbum/#B00FakeToken12345;'],
  ['legacy invalid photoGuid suffix', 'https://www.icloud.com/sharedalbum/#B00FakeToken12345;../bad'],
  ['legacy incomplete v2', 'https://www.icloud.com/sharedalbum/#v2;12;ONLYGUID'],
  ['legacy malformed percent encoding', 'https://www.icloud.com/sharedalbum/#%ZZ'],
]) {
  throws(() => parseIcloudSharedAlbumUrl(badUrl), Error, `rejects ${label}`);
}

step('Host and identifier validation');
ok(isValidIcloudContentHost('cvws-h2.icloud-content.com'), 'accepts valid icloud-content host');
ok(!isValidIcloudContentHost('icloud-content.com'), 'rejects bare icloud-content.com without subdomain');
ok(!isValidIcloudContentHost('cvws-h2.icloud-content.com.evil.test'), 'rejects suffix-spoofed host');
eq(
  validateIcloudContentUrl('https://cvws-h2.icloud-content.com/B/fake/photo.jpg?e=1'),
  'https://cvws-h2.icloud-content.com/B/fake/photo.jpg?e=1',
  'accepts valid https icloud-content URL',
);
eq(validateIcloudContentUrl('http://cvws-h2.icloud-content.com/B/fake/photo.jpg'), null, 'rejects http download URL');
eq(validateIcloudContentUrl('https://user:pass@cvws-h2.icloud-content.com/B/fake/photo.jpg'), null, 'rejects URL with credentials');
eq(validateIcloudContentUrl('https://evil.example/B/fake/photo.jpg'), null, 'rejects non-icloud download host');
eq(
  validateCloudKitPartition('https://p131-ckdatabasews.icloud.com:443'),
  'https://p131-ckdatabasews.icloud.com',
  'normalizes valid CloudKit partition origin',
);
eq(validateCloudKitPartition('https://evil.example:443'), null, 'rejects non-icloud partition');
ok(isValidCloudKitAssetId('11111111-2222-3333-4444-555555555555'), 'accepts UUID asset id');
ok(!isValidCloudKitAssetId('../secret'), 'rejects traversal asset id');
ok(!isValidCloudKitAssetId('11111111-2222/original'), 'rejects slash in asset id');
ok(!isValidCloudKitAssetId('short'), 'rejects overly short asset id');

step('CloudKit record pairing and rendition selection');
const b64 = (s) => Buffer.from(s, 'utf8').toString('base64');
const cdnUrl = (id) => `https://cvws-h2.icloud-content.com/B/${id}/\${f}?e=1`;

const fixtureRecords = [
  // 1. Standard still with JPEGLarge, JPEGMed, JPEGThumb, and larger JPEG Original -> pick JPEGLarge
  {
    recordName: 'MASTER-0001',
    recordType: 'CPLMaster',
    fields: {
      filenameEnc: { value: b64('IMG_1001.JPG') },
      resOriginalRes: { value: { downloadURL: cdnUrl('orig-1'), size: 5_000_000 } },
      resOriginalFileType: { value: 'public.jpeg' },
      resOriginalWidth: { value: 4032 },
      resOriginalHeight: { value: 3024 },
      resJPEGLargeRes: { value: { downloadURL: cdnUrl('large-1'), size: 1_200_000 } },
      resJPEGLargeFileType: { value: 'public.jpeg' },
      resJPEGLargeWidth: { value: 2048 },
      resJPEGLargeHeight: { value: 1536 },
      resJPEGMedRes: { value: { downloadURL: cdnUrl('med-1'), size: 400_000 } },
      resJPEGMedFileType: { value: 'public.jpeg' },
      resJPEGMedWidth: { value: 1024 },
      resJPEGMedHeight: { value: 768 },
    },
  },
  {
    recordName: 'ASSET-LARGE-0001',
    recordType: 'CPLAsset',
    fields: {
      masterRef: { value: { recordName: 'MASTER-0001' } },
      assetDate: { value: 1750000000000 },
      captionEnc: { value: b64('Lake view') },
    },
  },

  // 2. Live Photo (HEIC original + video complement + JPEGMed + duration 0) -> pick JPEGMed with .jpg filename
  {
    recordName: 'MASTER-0002',
    recordType: 'CPLMaster',
    fields: {
      filenameEnc: { value: b64('IMG_1002.HEIC') },
      resOriginalRes: { value: { downloadURL: cdnUrl('orig-2'), size: 3_000_000 } },
      resOriginalFileType: { value: 'public.heic' },
      resOriginalWidth: { value: 4032 },
      resOriginalHeight: { value: 3024 },
      resJPEGMedRes: { value: { downloadURL: cdnUrl('med-2'), size: 700_000 } },
      resJPEGMedFileType: { value: 'public.jpeg' },
      resJPEGMedWidth: { value: 1536 },
      resJPEGMedHeight: { value: 2048 },
      resVidMedRes: { value: { downloadURL: cdnUrl('vid-2'), size: 900_000 } },
      resVidMedFileType: { value: 'com.apple.quicktime-movie' },
    },
  },
  {
    recordName: 'ASSET-LIVE-0002',
    recordType: 'CPLAsset',
    fields: {
      masterRef: { value: { recordName: 'MASTER-0002' } },
      duration: { value: 0 },
      assetDate: { value: 1750000100000 },
    },
  },

  // 3. Edited asset: CPLAsset has HEIC resJPEGFullRes (must skip!) and JPEG resJPEGMedRes (must win over master)
  {
    recordName: 'MASTER-0003',
    recordType: 'CPLMaster',
    fields: {
      filenameEnc: { value: b64('IMG_1003.HEIC') },
      resJPEGLargeRes: { value: { downloadURL: cdnUrl('master-large-3'), size: 1_100_000 } },
      resJPEGLargeFileType: { value: 'public.jpeg' },
      resJPEGLargeWidth: { value: 2048 },
      resJPEGLargeHeight: { value: 1536 },
    },
  },
  {
    recordName: 'ASSET-EDITED-0003',
    recordType: 'CPLAsset',
    fields: {
      masterRef: { value: { recordName: 'MASTER-0003' } },
      resJPEGFullRes: { value: { downloadURL: cdnUrl('edited-heic-3'), size: 900_000 } },
      resJPEGFullFileType: { value: 'public.heic' },
      resJPEGFullWidth: { value: 4032 },
      resJPEGFullHeight: { value: 3024 },
      resJPEGMedRes: { value: { downloadURL: cdnUrl('edited-med-3'), size: 500_000 } },
      resJPEGMedFileType: { value: 'public.jpeg' },
      resJPEGMedWidth: { value: 2048 },
      resJPEGMedHeight: { value: 1365 },
    },
  },

  // 4. JPEG Original + only JPEGThumb -> pick Original JPEG and honor EXIF orientation 6 swap
  {
    recordName: 'MASTER-0004',
    recordType: 'CPLMaster',
    fields: {
      resOriginalRes: { value: { downloadURL: cdnUrl('orig-jpeg-4'), size: 2_000_000 } },
      resOriginalFileType: { value: 'public.jpeg' },
      resOriginalWidth: { value: 4032 },
      resOriginalHeight: { value: 3024 },
      resJPEGThumbRes: { value: { downloadURL: cdnUrl('thumb-4'), size: 40_000 } },
      resJPEGThumbFileType: { value: 'public.jpeg' },
      resJPEGThumbWidth: { value: 360 },
      resJPEGThumbHeight: { value: 480 },
    },
  },
  {
    recordName: 'ASSET-ORIGJPEG-0004',
    recordType: 'CPLAsset',
    fields: {
      masterRef: { value: { recordName: 'MASTER-0004' } },
      orientation: { value: 6 },
    },
  },

  // 5. Video -> skipped completely
  {
    recordName: 'MASTER-0005',
    recordType: 'CPLMaster',
    fields: {
      resOriginalFileType: { value: 'com.apple.quicktime-movie' },
      resJPEGThumbRes: { value: { downloadURL: cdnUrl('vid-poster-5'), size: 50_000 } },
      resJPEGThumbFileType: { value: 'public.jpeg' },
      resJPEGThumbWidth: { value: 640 },
      resJPEGThumbHeight: { value: 360 },
    },
  },
  {
    recordName: 'ASSET-VIDEO-0005',
    recordType: 'CPLAsset',
    fields: {
      masterRef: { value: { recordName: 'MASTER-0005' } },
      duration: { value: 14_500 },
    },
  },

  // 6. HEIC-only photo (no browser-displayable renditions) -> skipped, counted in totalAssets
  {
    recordName: 'MASTER-0006',
    recordType: 'CPLMaster',
    fields: {
      resOriginalRes: { value: { downloadURL: cdnUrl('heic-only-6'), size: 2_500_000 } },
      resOriginalFileType: { value: 'public.heic' },
    },
  },
  {
    recordName: 'ASSET-HEIC-0006',
    recordType: 'CPLAsset',
    fields: {
      masterRef: { value: { recordName: 'MASTER-0006' } },
    },
  },

  // 7. Bad CDN host -> skipped
  {
    recordName: 'MASTER-0007',
    recordType: 'CPLMaster',
    fields: {
      resJPEGLargeRes: { value: { downloadURL: 'https://evil.example/B/bad/${f}?e=1', size: 100_000 } },
      resJPEGLargeFileType: { value: 'public.jpeg' },
    },
  },
  {
    recordName: 'ASSET-BADHOST-0007',
    recordType: 'CPLAsset',
    fields: {
      masterRef: { value: { recordName: 'MASTER-0007' } },
    },
  },
];

const extracted = extractCloudKitPhotos(fixtureRecords);
eq(extracted.totalAssets, 6, 'counts all 6 paired non-video assets');
eq(extracted.photos.map((p) => p.assetId), [
  'ASSET-LARGE-0001',
  'ASSET-LIVE-0002',
  'ASSET-EDITED-0003',
  'ASSET-ORIGJPEG-0004',
], 'keeps only displayable still photos on valid icloud-content hosts');

eq(extracted.photos[0], {
  assetId: 'ASSET-LARGE-0001',
  downloadUrl: 'https://cvws-h2.icloud-content.com/B/large-1/IMG_1001.jpg?e=1',
  rendition: 'JPEGLarge',
  fileType: 'public.jpeg',
  width: 2048,
  height: 1536,
  caption: 'Lake view',
  timestamp: 1750000000000,
}, 'prefers JPEGLarge over Original and preserves caption + assetDate');

eq(extracted.photos[1], {
  assetId: 'ASSET-LIVE-0002',
  downloadUrl: 'https://cvws-h2.icloud-content.com/B/med-2/IMG_1002.jpg?e=1',
  rendition: 'JPEGMed',
  fileType: 'public.jpeg',
  width: 1536,
  height: 2048,
  timestamp: 1750000100000,
}, 'keeps Live Photo still rendition and uses .jpg filename extension');

eq(extracted.photos[2], {
  assetId: 'ASSET-EDITED-0003',
  downloadUrl: 'https://cvws-h2.icloud-content.com/B/edited-med-3/IMG_1003.jpg?e=1',
  rendition: 'JPEGMed',
  fileType: 'public.jpeg',
  width: 2048,
  height: 1365,
}, 'prefers edited CPLAsset rendition while skipping HEIC resJPEGFullRes');

eq(extracted.photos[3], {
  assetId: 'ASSET-ORIGJPEG-0004',
  downloadUrl: 'https://cvws-h2.icloud-content.com/B/orig-jpeg-4/photo.jpg?e=1',
  rendition: 'Original',
  fileType: 'public.jpeg',
  width: 3024,
  height: 4032,
}, 'uses JPEG Original when only Thumb exists, falls back to photo.jpg, and swaps EXIF orientation 6');

step('CloudKit resolve, pagination, caching, and 401 re-resolve');
clearIcloudCloudKitCaches();

let resolveCalls = 0;
let queryCalls = 0;
const mockFetch = async (url, init) => {
  const urlStr = String(url);
  const body = JSON.parse(String(init?.body ?? '{}'));

  if (urlStr.includes('/public/records/resolve')) {
    resolveCalls += 1;
    eq(init?.headers?.['Content-Type'], 'text/plain', 'resolve sends text/plain');
    eq(init?.headers?.Origin, 'https://photos.icloud.com', 'resolve sends photos.icloud.com Origin');
    eq(body, { shortGUIDs: [{ value: FAKE_SHORT_GUID }] }, 'resolve sends shortGUIDs payload');
    return new Response(JSON.stringify({
      results: [{
        zoneID: { zoneName: 'SharedCollection-FAKE', ownerRecordName: '_fakeowner' },
        requireAppleLogin: false,
        share: { fields: { 'cloudkit.title': { value: 'Fake Trip' } } },
        anonymousPublicAccess: {
          token: `fake-token-${resolveCalls}`,
          tokenTTL: 1_800_000,
          databasePartition: 'https://p131-ckdatabasews.icloud.com:443',
        },
      }],
    }), { status: 200 });
  }

  if (urlStr.includes('/shared/records/query')) {
    queryCalls += 1;
    // Simulate first query returning 401 on resolve #1, then succeeding after re-resolve #2.
    if (urlStr.includes('publicAccessAuthToken=fake-token-1')) {
      return new Response(JSON.stringify({ serverErrorCode: 'AUTHENTICATION_FAILED' }), { status: 401 });
    }
    ok(urlStr.includes('publicAccessAuthToken=fake-token-2'), 'retry uses refreshed token');
    if (!body.continuationMarker) {
      return new Response(JSON.stringify({
        records: fixtureRecords.slice(0, 2),
        continuationMarker: 'page-2',
      }), { status: 200 });
    }
    eq(body.continuationMarker, 'page-2', 'second page sends continuationMarker');
    return new Response(JSON.stringify({
      records: fixtureRecords.slice(2, 4),
    }), { status: 200 });
  }

  throw new Error(`Unexpected URL in test: ${urlStr}`);
};

const firstListing = await fetchCloudKitAlbumListing(FAKE_SHORT_GUID, undefined, { fetchImpl: mockFetch });
eq(firstListing.fromCache, false, 'first listing is fresh');
eq(firstListing.title, 'Fake Trip', 'extracts album title');
eq(firstListing.photos.map((p) => p.assetId), ['ASSET-LARGE-0001', 'ASSET-LIVE-0002'], 'merges paginated query results');
eq(resolveCalls, 2, 're-resolved once after 401');
eq(queryCalls, 3, 'made 1 failed query + 2 paginated queries');

const secondListing = await fetchCloudKitAlbumListing(FAKE_SHORT_GUID, undefined, { fetchImpl: mockFetch });
eq(secondListing.fromCache, true, 'second listing served from in-memory album cache');
eq(resolveCalls, 2, 'cached listing does not call resolve');
eq(queryCalls, 3, 'cached listing does not call query');

step('CloudKit: one listing for everybody, and time for a big album');
{
  clearIcloudCloudKitCaches();
  let resolves = 0;
  let pages = 0;
  const PAGES = 6;
  const slowFetch = async (url, init) => {
    await new Promise((r) => setTimeout(r, 20));
    init.signal.throwIfAborted();
    if (String(url).includes('/public/records/resolve')) {
      resolves += 1;
      return new Response(JSON.stringify({ results: [{
        zoneID: { zoneName: 'SharedCollection-FAKE' },
        requireAppleLogin: false,
        anonymousPublicAccess: { token: 't', tokenTTL: 1_800_000, databasePartition: 'https://p131-ckdatabasews.icloud.com:443' },
      }] }), { status: 200 });
    }
    pages += 1;
    const page = Number(JSON.parse(init.body).continuationMarker ?? 1);
    return new Response(JSON.stringify({
      records: fixtureRecords.slice(0, 2),
      ...(page < PAGES ? { continuationMarker: String(page + 1) } : {}),
    }), { status: 200 });
  };
  const list = (signal, options) => fetchCloudKitAlbumListing(FAKE_SHORT_GUID, signal, { fetchImpl: slowFetch, ...options });

  await assert.rejects(() => list(AbortSignal.timeout(50)), { name: 'TimeoutError' });
  ok(pages < PAGES, 'the first caller gave up halfway');
  const all = await Promise.all([list(), list(), list(), list(undefined, { forceRefresh: true })]);
  eq([resolves, pages], [1, PAGES], 'the listing went on, and four more callers shared it');
  ok(all.every((l) => l.photos.length === all[0].photos.length && !l.fromCache), 'all got the same album');
  eq((await list()).fromCache, true, 'after that it is remembered');

  const realNow = Date.now;
  try {
    Date.now = () => realNow() + 6 * 60_000;
    eq((await list(undefined, { allowStale: true })).fromCache, true, 'a photo on a screen does not wait for the new list');
    await list();
    eq(pages, 2 * PAGES, 'which is fetched once, in the background');
    Date.now = () => realNow() + 60 * 60_000;
    eq((await list(undefined, { allowStale: true })).fromCache, false, 'a list from an hour ago is too old');
  } finally {
    Date.now = realNow;
  }

  clearIcloudCloudKitCaches();
  const lost = [];
  const onLost = (e) => lost.push(e);
  process.on('unhandledRejection', onLost);
  const broken = async () => { await new Promise((r) => setTimeout(r, 30)); return new Response('', { status: 500 }); };
  await assert.rejects(() => fetchCloudKitAlbumListing(FAKE_SHORT_GUID, AbortSignal.timeout(5), { fetchImpl: broken }), { name: 'TimeoutError' });
  await new Promise((r) => setTimeout(r, 80));
  process.off('unhandledRejection', onLost);
  eq(lost.length, 0, 'a failure nobody waits for does not take the server down');
  await assert.rejects(() => fetchCloudKitAlbumListing(FAKE_SHORT_GUID, undefined, { fetchImpl: broken }), /500/);
  checks += 3;
}

step('CloudKit token non-leakage on transport error');
clearIcloudCloudKitCaches();
const SECRET_TOKEN = 'super-secret-cloudkit-token-never-leak';
const failingFetch = async (url) => {
  if (String(url).includes('/public/records/resolve')) {
    return new Response(JSON.stringify({
      results: [{
        zoneID: { zoneName: 'SharedCollection-FAKE' },
        requireAppleLogin: false,
        anonymousPublicAccess: {
          token: SECRET_TOKEN,
          tokenTTL: 1_800_000,
          databasePartition: 'https://p131-ckdatabasews.icloud.com:443',
        },
      }],
    }), { status: 200 });
  }
  throw new Error(`network failure reaching ${String(url)}`);
};

await assert.rejects(
  () => fetchCloudKitAlbumListing(FAKE_SHORT_GUID, undefined, { fetchImpl: failingFetch }),
  (err) => {
    ok(err instanceof Error, 'rejects with Error');
    ok(!err.message.includes(SECRET_TOKEN), 'error message does not leak access token');
    return true;
  },
);

clearIcloudCloudKitCaches();
console.log(`\nAll ${checks} checks passed.`);
