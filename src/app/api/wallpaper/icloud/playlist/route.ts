import { NextRequest, NextResponse } from "next/server";
import { PrismaClient } from "@prisma/client";
import { Pool } from "pg";
import { PrismaPg } from "@prisma/adapter-pg";
import {
  choosePhotoDerivative,
  fetchCloudKitAlbumListing,
  fetchSharedAlbumJson,
  isValidCloudKitAssetId,
  parseIcloudSharedAlbumUrl,
  type IcloudPhoto,
} from "@/lib/wallpaper-engine/icloud";
import { intlDateLocale } from "@/lib/i18n/locales";

const pool = new Pool({ connectionString: `${process.env.DATABASE_URL}` });
const prisma = new PrismaClient({ adapter: new PrismaPg(pool) });
export const dynamic = "force-dynamic";

const MAX_PLAYLIST = 1500;

function shuffleInPlace<T>(items: T[]) {
  // Fisher–Yates sample to avoid returning an excessive playlist to displays.
  for (let i = items.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [items[i], items[j]] = [items[j], items[i]];
  }
}

function buildPhotoMetadata(
  showMetadata: boolean,
  dateLocale: string,
  caption?: string,
  timestamp?: number,
): Record<string, string> | undefined {
  if (!showMetadata) return undefined;
  const metadata: Record<string, string> = {};
  if (caption) metadata.locationName = String(caption).slice(0, 160);
  if (timestamp) {
    const date = new Date(Number(timestamp));
    if (!Number.isNaN(date.getTime())) {
      metadata.dateTaken = new Intl.DateTimeFormat(dateLocale, {
        day: "2-digit",
        month: "long",
        year: "numeric",
      }).format(date);
    }
  }
  return metadata;
}

export async function GET(req: NextRequest) {
  try {
    const dashboardId = req.nextUrl.searchParams.get("dashboardId") || "1";
    const dashboard = await prisma.dashboard.findUnique({ where: { id: dashboardId } });
    if (!dashboard?.wallpaper) return NextResponse.json({ error: "View not found." }, { status: 404 });

    const wp = dashboard.wallpaper as Record<string, unknown>;
    if (wp.source !== "icloud") return NextResponse.json({ error: "This view does not use iCloud." }, { status: 400 });
    if (typeof wp.icloudUrl !== "string" || !wp.icloudUrl) return NextResponse.json({ error: "Add a public iCloud Shared Album link in Wallpaper settings." }, { status: 400 });

    const album = parseIcloudSharedAlbumUrl(String(wp.icloudUrl));
    const dateLocale = intlDateLocale(req.nextUrl.searchParams.get("lang"));
    const showMetadata = wp.showMetadata === true;

    if (album.kind === "cloudkit") {
      // Ein Album mit Tausenden Fotos sind Dutzende Anfragen an Apple. Der Bildschirm
      // fragt die Liste nur einmal an, also lieber warten als aufgeben.
      const listing = await fetchCloudKitAlbumListing(album.shortGUID, AbortSignal.timeout(90_000));
      if (listing.totalAssets === 0 && listing.photos.length === 0) {
        return NextResponse.json({ error: "This shared album has no photos available." }, { status: 404 });
      }

      const displayable = listing.photos.filter((photo) => isValidCloudKitAssetId(photo.assetId));
      if (displayable.length === 0) {
        return NextResponse.json({ error: "Apple did not provide displayable photo versions for this album." }, { status: 404 });
      }

      shuffleInPlace(displayable);

      const playlist = displayable.slice(0, MAX_PLAYLIST).map((photo) => ({
        id: photo.assetId,
        url: `/api/wallpaper/icloud/photo?dashboardId=${encodeURIComponent(dashboardId)}&asset=${encodeURIComponent(photo.assetId)}`,
        orientation: photo.height > photo.width ? "portrait" : "landscape",
        metadata: buildPhotoMetadata(showMetadata, dateLocale, photo.caption, photo.timestamp),
      }));

      return NextResponse.json(playlist, { headers: { "Cache-Control": "no-store" } });
    }

    const stream = await fetchSharedAlbumJson<{ photos?: IcloudPhoto[] }>(
      album,
      "webstream",
      { ...(album.streamGuid ? { streamGuid: album.streamGuid } : {}), streamCtag: null },
      AbortSignal.timeout(15_000),
    );
    const photos = Array.isArray(stream.photos) ? stream.photos : [];
    if (photos.length === 0) {
      return NextResponse.json({ error: "This shared album has no photos available." }, { status: 404 });
    }

    const withDerivatives = photos
      .map((photo) => ({ photo, checksum: choosePhotoDerivative(photo) }))
      .filter((item): item is { photo: IcloudPhoto; checksum: string } => Boolean(item.checksum));

    if (withDerivatives.length === 0) {
      return NextResponse.json({ error: "Apple did not provide displayable photo versions for this album." }, { status: 404 });
    }

    shuffleInPlace(withDerivatives);

    const playlist = withDerivatives.slice(0, MAX_PLAYLIST).map(({ photo, checksum }) => {
      const width = Number(photo.width || 0);
      const height = Number(photo.height || 0);
      return {
        id: photo.photoGuid,
        url: `/api/wallpaper/icloud/photo?dashboardId=${encodeURIComponent(dashboardId)}&checksum=${encodeURIComponent(checksum)}`,
        orientation: height > width ? "portrait" : "landscape",
        metadata: buildPhotoMetadata(showMetadata, dateLocale, photo.caption, photo.timestamp),
      };
    });

    return NextResponse.json(playlist, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    const caught = error instanceof Error ? error : new Error("Unable to load the iCloud Shared Album.");
    const status = caught.name === "TimeoutError" || caught.name === "AbortError" ? 504 : 400;
    console.error("iCloud Shared Album playlist error:", caught.message);
    return NextResponse.json({ error: status === 504 ? "Apple's Shared Album service timed out." : caught.message }, { status });
  }
}
