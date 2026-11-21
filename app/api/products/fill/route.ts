import { NextResponse } from "next/server";
import { getAuthUser } from "@/lib/auth";
import { fillProductUse, productPageUrl } from "@/lib/product-page";

export const runtime = "nodejs";
export const maxDuration = 90;

export async function POST(request: Request) {
  const user = await getAuthUser();
  if (!user) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const body = (await request.json().catch(() => ({}))) as { url?: string };
  const url = productPageUrl(String(body.url || ""));
  if (!url) return NextResponse.json({ error: "Use a public http or https page." }, { status: 422 });
  try {
    const notes = await fillProductUse(url);
    return NextResponse.json(notes);
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Couldn't read that product page." },
      { status: 502 },
    );
  }
}
