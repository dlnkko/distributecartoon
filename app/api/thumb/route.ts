import { createHash } from "node:crypto";
import { NextResponse } from "next/server";
import { getAuthUser } from "@/lib/auth";
import { jpegFrame } from "@/lib/thumbnail";
import { teamOwnerIdsForEmail } from "@/lib/team";
import { readR2Object, r2Ready, uploadToR2 } from "@/lib/r2";

export const runtime = "nodejs";
export const maxDuration = 30;

function allowedVideo(src: string, ownerIds: string[]) {
  let url: URL;
  try {
    url = new URL(src);
  } catch {
    return false;
  }
  if (url.protocol !== "https:") return false;
  const root = (process.env.R2_PUBLIC_URL || "").replace(/\/$/, "");
  const onR2 = Boolean(root && src.startsWith(`${root}/`));
  const onSupabase = url.hostname.endsWith(".supabase.co") && url.pathname.includes("/storage/v1/object/");
  if (!onR2 && !onSupabase) return false;
  return ownerIds.some((id) => id.length > 8 && src.includes(id));
}

export async function GET(request: Request) {
  const user = await getAuthUser();
  if (!user) return new NextResponse(null, { status: 401 });
  const src = new URL(request.url).searchParams.get("src") || "";
  const owners = [user.id, ...(user.email ? await teamOwnerIdsForEmail(user.email) : [])];
  if (!allowedVideo(src, owners)) return new NextResponse(null, { status: 400 });

  const key = `thumbs/${createHash("sha256").update(src).digest("hex").slice(0, 32)}.jpg`;
  if (r2Ready()) {
    try {
      const cached = await readR2Object(key);
      return new NextResponse(new Uint8Array(cached), {
        headers: {
          "Content-Type": "image/jpeg",
          "Cache-Control": "private, max-age=31536000, immutable",
        },
      });
    } catch {
      // The first view creates the still.
    }
  }

  try {
    const jpeg = await jpegFrame(src);
    if (r2Ready()) {
      try {
        await uploadToR2(key, jpeg, "image/jpeg");
      } catch {
        // The response still shows the still. The next view can store it.
      }
    }
    return new NextResponse(new Uint8Array(jpeg), {
      headers: {
        "Content-Type": "image/jpeg",
        "Cache-Control": "private, max-age=31536000, immutable",
      },
    });
  } catch {
    return new NextResponse(null, { status: 404 });
  }
}
