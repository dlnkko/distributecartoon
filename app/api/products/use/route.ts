import { NextResponse } from "next/server";
import { loadWorkspaceProject as loadOwnedProject } from "@/lib/access";
import { ensureReferenceSlots, syncReferenceInclusion } from "@/lib/refs";
import { applySavedProduct, clearProductSlot, savedProductFromRow } from "@/lib/saved-products";
import { saveProject } from "@/lib/store";
import { createClient } from "@/lib/supabase/server";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const body = (await request.json().catch(() => ({}))) as { projectId?: string; productId?: string };
  if (!body.projectId || !body.productId) {
    return NextResponse.json({ error: "Missing project or product." }, { status: 400 });
  }
  const loaded = await loadOwnedProject(body.projectId);
  if ("response" in loaded) return loaded.response;
  const { user, project } = loaded;
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("saved_products")
    .select("*")
    .eq("id", body.productId)
    .eq("owner_id", user.id)
    .maybeSingle();
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  if (!data) return NextResponse.json({ error: "Product not found." }, { status: 404 });
  const product = savedProductFromRow(data);
  ensureReferenceSlots(project);
  const products = project.references.filter((item) => item.kind === "product");
  const slot = products[0];
  if (!slot) return NextResponse.json({ error: "Couldn't add that product." }, { status: 500 });
  if (slot.savedProductId === product.id) {
    clearProductSlot(slot);
  } else {
    applySavedProduct(project, slot, product);
  }
  syncReferenceInclusion(project);
  await saveProject(project);
  return NextResponse.json({ project });
}
