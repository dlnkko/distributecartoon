import { NextResponse } from "next/server";
import { getAuthUser } from "@/lib/auth";
import { addTeamEmail, removeTeamEmail, teamView } from "@/lib/team";

export const runtime = "nodejs";

export async function GET() {
  const user = await getAuthUser();
  if (!user) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const team = await teamView(user.id);
  return NextResponse.json({ team, email: user.email || "" });
}

export async function POST(request: Request) {
  const user = await getAuthUser();
  if (!user) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const body = (await request.json().catch(() => ({}))) as { email?: string };
  const result = await addTeamEmail(user.id, user.email || "", body.email || "");
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: /another seat/i.test(result.error) ? 402 : 400 });
  return NextResponse.json({ team: result.team, email: user.email || "" });
}

export async function DELETE(request: Request) {
  const user = await getAuthUser();
  if (!user) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const body = (await request.json().catch(() => ({}))) as { email?: string };
  const result = await removeTeamEmail(user.id, body.email || "");
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: 400 });
  return NextResponse.json({ team: result.team, email: user.email || "" });
}
