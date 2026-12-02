import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { createClient as createAdmin } from "@supabase/supabase-js";
import { z } from "zod";
import { POST as createProjectRoute, PATCH as updateProjectRoute } from "@/app/api/projects/route";
import { POST as runRoute } from "@/app/api/run/route";
import { POST as scriptRoute } from "@/app/api/script/route";
import { listWorkspaceProjects, loadWorkspaceProject } from "@/lib/access";
import type { AuthUser } from "@/lib/auth";
import { cancelMembership, loadMembership } from "@/lib/billing";
import { CANONICAL_ORIGIN } from "@/lib/site";
import { DIALOGUE_LANGUAGES, type Project, type StudioEvent } from "@/lib/types";
import { projectDeliveredSrc, projectIsGenerating } from "@/lib/video-jobs";
import { workflowMinutes } from "@/lib/workflow-minutes";

// The owner always gets the admin tools; MCP_ADMIN_EMAILS (comma-separated) adds more.
const OWNER_EMAIL = "diegolinaresd10@gmail.com";

const LANGUAGE_IDS = DIALOGUE_LANGUAGES.map((item) => item.id) as [string, ...string[]];

function adminEmails() {
  const extra = (process.env.MCP_ADMIN_EMAILS || "")
    .split(",")
    .map((item) => item.trim().toLowerCase())
    .filter(Boolean);
  return new Set([OWNER_EMAIL, ...extra]);
}

export function isAdmin(user: AuthUser) {
  return Boolean(user.email) && adminEmails().has(user.email.toLowerCase());
}

function serviceClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("SUPABASE_SERVICE_ROLE_KEY is not configured.");
  return createAdmin(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

function text(value: unknown) {
  return { content: [{ type: "text" as const, text: typeof value === "string" ? value : JSON.stringify(value, null, 2) }] };
}

function failure(message: string) {
  return { content: [{ type: "text" as const, text: message }], isError: true };
}

function absolute(src: string) {
  if (!src) return "";
  return src.startsWith("/") ? `${CANONICAL_ORIGIN}${src}` : src;
}

function minutesView(minutes: Awaited<ReturnType<typeof workflowMinutes>>) {
  if (!minutes) return null;
  return {
    plan: minutes.plan,
    minutesTotal: +(minutes.totalSeconds / 60).toFixed(1),
    minutesUsed: +(minutes.usedSeconds / 60).toFixed(1),
    minutesLeft: +(minutes.leftSeconds / 60).toFixed(1),
    resetsAt: minutes.resetsAt || null,
  };
}

function projectStatus(project: Project) {
  if (projectDeliveredSrc(project)) return "ready";
  if (projectIsGenerating(project)) return "generating";
  if (project.pendingTask?.kind === "plan") return "planning";
  if (project.scenes.length) return "planned";
  if (project.scriptText.trim()) return "script";
  return "empty";
}

function projectSummary(project: Project) {
  return {
    id: project.id,
    title: project.title,
    status: projectStatus(project),
    style: project.style,
    aspectRatio: project.aspectRatio,
    videoUrl: absolute(projectDeliveredSrc(project)) || null,
    updatedAt: project.updatedAt,
  };
}

function projectDetail(project: Project) {
  return {
    ...projectSummary(project),
    language: project.dialogueLanguage || "english",
    targetDurationSeconds: project.targetDurationSeconds ?? null,
    script: project.scriptText,
    scenes: project.scenes.map((scene) => ({
      index: scene.index,
      title: scene.title,
      summary: scene.summary,
      location: scene.location,
      seconds: scene.estimatedSeconds,
      dialogue: scene.dialogue.map((line) => `${line.speaker}: ${line.line}`),
    })),
    characters: project.characters
      .filter((character) => !character.isExtra)
      .map((character) => ({
        name: character.name,
        description: character.description,
        portraitUrl: absolute(character.portraitPublicPath || character.portraitRemoteUrl || "") || null,
      })),
    openQuestions: project.pendingQuestions,
    error: project.produceError || project.taskError || null,
  };
}

async function readJson(response: Response) {
  const body = (await response.json().catch(() => ({}))) as Record<string, unknown>;
  if (!response.ok) throw new Error(String(body.error || `Request failed (${response.status}).`));
  return body;
}

function jsonRequest(body: unknown, method = "POST") {
  return new Request(`${CANONICAL_ORIGIN}/api/mcp-internal`, {
    method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

const sleep = (ms: number) => new Promise<null>((resolve) => setTimeout(() => resolve(null), ms));

// The studio routes stream progress as server-sent events. Read them until the
// work finishes or the wait runs out; the work itself keeps going in the
// background either way.
async function followRun(response: Response, waitMs: number) {
  if (!response.ok || !(response.headers.get("content-type") || "").includes("text/event-stream")) {
    await readJson(response);
    return { finished: true, project: null as Project | null, error: "", status: "" };
  }
  const reader = response.body!.getReader();
  const decoder = new TextDecoder();
  const deadline = Date.now() + waitMs;
  let buffer = "";
  let project: Project | null = null;
  let error = "";
  let status = "";
  let finished = false;
  while (!finished) {
    const left = deadline - Date.now();
    if (left <= 0) break;
    const chunk = await Promise.race([reader.read(), sleep(left)]);
    if (!chunk) break;
    if (chunk.done) {
      finished = true;
      break;
    }
    buffer += decoder.decode(chunk.value, { stream: true });
    const parts = buffer.split("\n\n");
    buffer = parts.pop() || "";
    for (const part of parts) {
      const line = part.split("\n").find((item) => item.startsWith("data: "));
      if (!line) continue;
      try {
        const event = JSON.parse(line.slice(6)) as StudioEvent;
        if (event.type === "project") project = event.project;
        if (event.type === "status") status = event.text;
        if (event.type === "error") error = event.text;
        if (event.type === "done") finished = true;
      } catch {
        // A partial event; the next chunk completes it.
      }
    }
  }
  void reader.cancel().catch(() => undefined);
  return { finished, project, error, status };
}

async function ownedProject(id: string) {
  const loaded = await loadWorkspaceProject(id);
  if ("response" in loaded) throw new Error("Project not found.");
  return loaded.project;
}

function registerCustomerTools(server: McpServer, user: AuthUser) {
  server.registerTool(
    "get_account",
    {
      title: "Get account",
      description: "Show the signed-in Clickframes account: plan, subscription status and the video minutes left this period.",
      inputSchema: {},
      annotations: { readOnlyHint: true },
    },
    async () => {
      const [minutes, membership] = await Promise.all([workflowMinutes(user.id), loadMembership(user.id).catch(() => null)]);
      return text({
        email: user.email,
        minutes: minutesView(minutes),
        subscription: membership
          ? { plan: membership.name, status: membership.status, renewsOrEndsAt: membership.periodEnd }
          : null,
      });
    },
  );

  server.registerTool(
    "list_projects",
    {
      title: "List projects",
      description: "List the user's Clickframes video projects, newest first, with their status and finished video link.",
      inputSchema: { limit: z.number().int().min(1).max(50).optional().describe("How many projects to return (default 20).") },
      annotations: { readOnlyHint: true },
    },
    async ({ limit }) => {
      const projects = await listWorkspaceProjects(user);
      return text(projects.slice(0, limit || 20).map(projectSummary));
    },
  );

  server.registerTool(
    "get_project",
    {
      title: "Get project",
      description: "Show one project in full: script, planned scenes, characters, open questions, status and the video link when it is ready.",
      inputSchema: { project_id: z.string().describe("The project id from list_projects or create_project.") },
      annotations: { readOnlyHint: true },
    },
    async ({ project_id }) => text(projectDetail(await ownedProject(project_id))),
  );

  server.registerTool(
    "create_project",
    {
      title: "Create project",
      description:
        "Create a new video project from a script. Next call plan_video to turn it into scenes and characters. Creating a project is free.",
      inputSchema: {
        script: z.string().min(1).describe("The script or story for the video. Put spoken lines in quotes."),
        style: z.enum(["pixar", "claymation", "realistic"]).optional().describe("Visual style (default pixar)."),
        aspect_ratio: z.enum(["9:16", "16:9"]).optional().describe("9:16 vertical (default) or 16:9 horizontal."),
        language: z.enum(LANGUAGE_IDS).optional().describe("Language of the dialogue. Detected from the script when omitted."),
        duration_seconds: z.number().int().min(5).max(600).optional().describe("Target video length in seconds."),
      },
    },
    async ({ script, style, aspect_ratio, language, duration_seconds }) => {
      const created = (await readJson(await createProjectRoute(jsonRequest({ style: style || "pixar", aspectRatio: aspect_ratio || "9:16" })))) as unknown as Project;
      await readJson(await scriptRoute(jsonRequest({ projectId: created.id, text: script, name: "mcp-script.txt", storyMode: "manual" })));
      const patch: Record<string, unknown> = { projectId: created.id, workflowStep: "structure" };
      if (language) patch.dialogueLanguage = language;
      if (duration_seconds) patch.targetDurationSeconds = duration_seconds;
      await readJson(await updateProjectRoute(jsonRequest(patch, "PATCH")));
      return text({ ...projectSummary(await ownedProject(created.id)), next: "Call plan_video with this project_id." });
    },
  );

  server.registerTool(
    "plan_video",
    {
      title: "Plan video",
      description:
        "Turn the project's script into scenes and cast the characters. Takes one to a few minutes. If it is still running when this returns, call get_project later.",
      inputSchema: {
        project_id: z.string(),
        fit_to_duration: z.boolean().optional().describe("Fit the scenes to the project's target duration."),
      },
    },
    async ({ project_id, fit_to_duration }) => {
      await ownedProject(project_id);
      const run = await followRun(await runRoute(jsonRequest({ projectId: project_id, mode: "plan", fitToDuration: fit_to_duration === true })), 240_000);
      if (run.error) return failure(run.error);
      const project = await ownedProject(project_id);
      return text({
        finished: run.finished,
        note: run.finished ? "Planned. Review the scenes, then call generate_video." : "Still planning in the background. Call get_project in a minute.",
        project: projectDetail(project),
      });
    },
  );

  server.registerTool(
    "generate_video",
    {
      title: "Generate video",
      description:
        "Start rendering the planned video. This spends the user's video minutes, so confirm with the user before calling it. Rendering continues in the background; call get_project to check when the video is ready.",
      inputSchema: { project_id: z.string() },
      annotations: { destructiveHint: false, idempotentHint: true },
    },
    async ({ project_id }) => {
      const before = await ownedProject(project_id);
      if (!before.scenes.length) return failure("Plan the video first with plan_video.");
      const run = await followRun(await runRoute(jsonRequest({ projectId: project_id, mode: "produce" })), 45_000);
      if (run.error) return failure(run.error);
      const project = await ownedProject(project_id);
      return text({
        status: projectStatus(project),
        videoUrl: absolute(projectDeliveredSrc(project)) || null,
        note: projectDeliveredSrc(project) ? "The video is ready." : "Rendering. Call get_project in a few minutes to get the video link.",
      });
    },
  );
}

async function findUserByEmail(email: string) {
  const client = serviceClient();
  const { data, error } = await client.from("profiles").select("id, email, display_name").ilike("email", email.trim()).limit(1).maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) throw new Error(`No Clickframes user with the email ${email}.`);
  return data as { id: string; email: string; display_name: string | null };
}

function registerAdminTools(server: McpServer) {
  server.registerTool(
    "admin_find_user",
    {
      title: "Admin: find user",
      description: "Admin only. Look up a Clickframes user by email: subscription in the app and in Whop, minutes left and project count.",
      inputSchema: { email: z.string().email() },
      annotations: { readOnlyHint: true },
    },
    async ({ email }) => {
      const found = await findUserByEmail(email);
      const client = serviceClient();
      const [{ data: row }, minutes, membership, { count }] = await Promise.all([
        client.from("memberships").select("plan, status, whop_membership_id, bonus_seconds, updated_at").eq("user_id", found.id).maybeSingle(),
        workflowMinutes(found.id),
        loadMembership(found.id).catch((error: unknown) => ({ error: error instanceof Error ? error.message : String(error) })),
        client.from("projects").select("id", { count: "exact", head: true }).eq("owner_id", found.id),
      ]);
      return text({ user: found, appMembership: row || null, whop: membership, minutes: minutesView(minutes), projects: count ?? null });
    },
  );

  server.registerTool(
    "admin_list_subscribers",
    {
      title: "Admin: list subscribers",
      description: "Admin only. List every membership row in the app with the user's email, plan, status and Whop membership id.",
      inputSchema: { status: z.enum(["active", "canceling", "canceled", "expired", "completed"]).optional() },
      annotations: { readOnlyHint: true },
    },
    async ({ status }) => {
      const client = serviceClient();
      let query = client.from("memberships").select("user_id, plan, status, whop_membership_id, bonus_seconds, updated_at").order("updated_at", { ascending: false });
      if (status) query = query.eq("status", status);
      const { data, error } = await query;
      if (error) return failure(error.message);
      const ids = (data || []).map((row) => row.user_id);
      const { data: profiles } = ids.length ? await client.from("profiles").select("id, email").in("id", ids) : { data: [] };
      const emails = new Map((profiles || []).map((item) => [item.id, item.email]));
      return text((data || []).map((row) => ({ email: emails.get(row.user_id) || null, ...row })));
    },
  );

  server.registerTool(
    "admin_add_minutes",
    {
      title: "Admin: add minutes",
      description: "Admin only. Add bonus video minutes to a subscriber's current membership. Confirm the email and amount with the admin first.",
      inputSchema: {
        email: z.string().email(),
        minutes: z.number().positive().max(600).describe("Minutes to add (up to 600 at once)."),
      },
    },
    async ({ email, minutes }) => {
      const found = await findUserByEmail(email);
      const client = serviceClient();
      const { data: row } = await client.from("memberships").select("status, bonus_seconds").eq("user_id", found.id).maybeSingle();
      if (!row || !["active", "trialing", "past_due", "canceling", "completed"].includes(String(row.status))) {
        return failure(`${email} has no live membership to add minutes to.`);
      }
      const next = Number(row.bonus_seconds || 0) + Math.round(minutes * 60);
      const { error } = await client.from("memberships").update({ bonus_seconds: next, updated_at: new Date().toISOString() }).eq("user_id", found.id);
      if (error) return failure(error.message);
      return text({ email, addedMinutes: minutes, minutes: minutesView(await workflowMinutes(found.id)) });
    },
  );

  server.registerTool(
    "admin_cancel_subscription",
    {
      title: "Admin: cancel subscription",
      description:
        "Admin only. Cancel a user's monthly subscription in Whop (at the end of the paid period) and in the app. Confirm with the admin before calling.",
      inputSchema: { email: z.string().email() },
      annotations: { destructiveHint: true },
    },
    async ({ email }) => {
      const found = await findUserByEmail(email);
      const result = await cancelMembership(found.id);
      if ("error" in result && result.error) return failure(result.error);
      return text({ email, membership: result.membership });
    },
  );
}

export function buildMcpServer(user: AuthUser) {
  const server = new McpServer(
    { name: "clickframes", title: "Clickframes", version: "1.0.0" },
    {
      instructions:
        "Clickframes makes short AI videos from a script. Flow: create_project with the script, plan_video to get scenes and characters, show the plan to the user, then generate_video (spends minutes, confirm first) and poll get_project until status is ready.",
    },
  );
  registerCustomerTools(server, user);
  if (isAdmin(user)) registerAdminTools(server);
  return server;
}
