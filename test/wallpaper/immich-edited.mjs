// Unit tests for photos rotated or cropped inside Immich (#155, no network).
//
//   node test/wallpaper/immich-edited.mjs
//
// Needs Node 22.18 or newer (runs the TypeScript source directly).
import assert from 'node:assert/strict';
import { assetOrientation, editedParams, editedQuery } from '../../src/lib/immich/edited.ts';

let checks = 0;
const eq = (actual, expected, msg) => { checks += 1; assert.deepEqual(actual, expected, msg); };

const landscapeExif = { exifImageWidth: 4032, exifImageHeight: 3024, orientation: '1' };
const sidewaysExif = { exifImageWidth: 4032, exifImageHeight: 3024, orientation: '6' };

// ── the address our displays load ──
eq(editedParams({ id: 'a', thumbhash: 'x' }), '', 'an Immich without the field gets the request it always got');
eq(editedParams({ isEdited: false, thumbhash: 'x' }), '', 'an unedited photo keeps its address, and its place in the browser cache');
eq(editedParams({ isEdited: 'true', thumbhash: 'x' }), '', 'only a real true counts');
eq(editedParams({ isEdited: true, thumbhash: 'q1+/w==' }), '&edited=1&v=q1%2B%2Fw%3D%3D', 'an edited photo asks for the edited picture, hash encoded');
eq(
  editedParams({ isEdited: true, thumbhash: null, updatedAt: '2026-12-23T10:00:00.000Z' }),
  '&edited=1&v=2026-12-23T10%3A00%3A00.000Z',
  'without a hash the change date marks the version',
);
eq(editedParams({ isEdited: true }), '&edited=1', 'without either it still asks for the edited picture');
eq([editedParams(null), editedParams(undefined)], ['', ''], 'nothing in, nothing out');
eq(
  editedParams({ isEdited: true, thumbhash: 'one' }) === editedParams({ isEdited: true, thumbhash: 'two' }),
  false,
  'editing again changes the address, so a cached picture cannot stay',
);

// ── what we pass on to Immich ──
const query = (s) => editedQuery(new URLSearchParams(s));
eq(query('id=a&edited=1&v=x'), '&edited=true', 'our flag becomes the one Immich knows');
eq(query('id=a'), '', 'no flag, no parameter');
eq(query('id=a&edited=true'), '', 'only our own spelling');
eq(query('id=a&edited=1%26size%3Doriginal'), '', 'nothing else can ride along into the request made with the key');

// ── portrait or landscape, for the split view ──
eq(assetOrientation({ exifInfo: landscapeExif }), 'landscape', 'unedited landscape');
eq(assetOrientation({ exifInfo: sidewaysExif }), 'portrait', 'EXIF rotation swaps the sides');
eq(
  assetOrientation({ isEdited: true, width: 3024, height: 4032, exifInfo: landscapeExif }),
  'portrait',
  'turned upright in Immich: the size after the edit counts, not the EXIF of the original',
);
eq(
  assetOrientation({ isEdited: true, width: 4032, height: 3024, exifInfo: sidewaysExif }),
  'landscape',
  'turned back to landscape: the EXIF rotation must not be applied a second time',
);
eq(
  assetOrientation({ isEdited: true, width: null, height: null, exifInfo: sidewaysExif }),
  'portrait',
  'edited but without a size falls back to EXIF',
);
eq(assetOrientation({ isEdited: false, width: 3024, height: 4032, exifInfo: landscapeExif }), 'landscape', 'unedited stays on EXIF as before');
eq([assetOrientation({}), assetOrientation(null)], ['landscape', 'landscape'], 'no size at all counts as landscape');

console.log(`\nAll ${checks} checks passed.`);
