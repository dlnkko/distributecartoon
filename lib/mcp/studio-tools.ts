import { randomUUID } from "node:crypto";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { POST as castRoute } from "@/app/api/cast/route";
import { POST as cloneRoute } from "@/app/api/clone/route";
import { POST as cloneUploadRoute } from "@/app/api/clone/upload/route";
import { GET as editSecondsRoute } from "@/app/api/edit-seconds/route";
import { POST as fillProductRoute } from "@/app/api/products/fill/route";
import { DELETE as deleteProductRoute, GET as listProductsRoute, POST as saveProductRoute } from "@/app/api/products/route";
import { POST as useProductRoute } from "@/app/api/products/use/route";
import { DELETE as deleteProjectRoute, PATCH as updateProjectRoute, POST as createProjectRoute } from "@/app/api/projects/route";
import { DELETE as clearRefRoute, POST as uploadRefRoute } from "@/app/api/refs/route";
import { POST as scriptRoute } from "@/app/api/script/route";
import { POST as songBriefRoute } from "@/app/api/song/brief/route";
import { POST as songRoute } from "@/app/api/song/route";
import { POST as storiesRoute } from "@/app/api/stories/route";
import { DELETE as removeTeamRoute, GET as teamRoute, POST as addTeamRoute } from "@/app/api/team/route";
import { POST as videoEditRoute } from "@/app/api/video-edit/route";
import { CLONE_CHUNK_BYTES, CLONE_UPLOAD_MAX_BYTES } from "@/lib/clone-upload";
import type { SavedProduct } from "@/lib/saved-products";
import { DIALOGUE_LANGUAGES, type Project } from "@/lib/types";
import {
  absolute,
  apiRequest,
  failure,
  fileFromInput,
  ownedProject,
  projectDetail,
  readJson,
  text,
} from "./helpers";

const LANGUAGE_IDS = DIALOGUE_LANGUAGES.map((item) => item.id) as [string, ...string[]];
const MB = 1024 * 1024;

const fileInput = {
  file_url: z.string().optional().describe("A public http(s) link to the file. Use this or file_base64."),
  file_base64: z.string().optional().describe("The file contents as base64 (a data: URL works too), for small local files."),
  file_name: z.string().optional().describe("File name with extension, e.g. song.mp3. Needed with file_base64."),
};

const style = z.enum(["pixar", "claymation", "realistic"]);
const aspect = z.enum(["9:16", "16:9"]);
const language = z.enum(LANGUAGE_IDS);

function productView(product: SavedProduct) {
  return {
    id: product.id,
    name: product.name,
    isApp: product.isApp,
    pageUrl: product.pageUrl || null,
    howItIsUsed: product.useNotes,
    whenItIsUsed: product.whenNotes,
    extraContext: product.extraContext,
    photos: product.photos.map((item) => ({ path: item.path, url: absolute(item.path), note: item.note })),
    videos: product.videos.map((item) => ({ path: item.path, url: absolute(item.path), note: item.note })),
    updatedAt: product.updatedAt,
  };
}

async function listProducts() {
  const body = await readJson(await listProductsRoute());
  return (body.products || []) as SavedProduct[];
}

async function findProduct(id: string) {
  const product = (await listProducts()).find((item) => item.id === id);
  if (!product) throw new Error("Product not found. Call list_products for the ids.");
  return product;
}

function projectOf(body: Record<string, unknown>) {
  return body.project as Project;
}

async function guarded<T>(work: () => Promise<T>) {
  try {
    return await work();
  } catch (error) {
    return failure(error instanceof Error ? error.message : String(error));
  }
}

function registerTeamTools(server: McpServer) {
  server.registerTool(
    "get_team",
    {
      title: "Get team",
      description: "Show the user's team: seats included in the plan, extra seats, and the emails that share the workspace.",
      inputSchema: {},
      annotations: { readOnlyHint: true },
    },
    async () => guarded(async () => text(await readJson(await teamRoute()))),
  );

  server.registerTool(
    "add_team_member",
    {
      title: "Add team member",
      description: "Give a teammate access to all of the user's projects by email. Uses one seat. Confirm the email with the user first.",
      inputSchema: { email: z.string().email() },
    },
    async ({ email }) => guarded(async () => text(await readJson(await addTeamRoute(apiRequest("/api/team", { body: { email } }))))),
  );

  server.registerTool(
    "remove_team_member",
    {
      title: "Remove team member",
      description: "Remove a teammate's access to the user's projects. Confirm with the user first.",
      inputSchema: { email: z.string().email() },
      annotations: { destructiveHint: true },
    },
    async ({ email }) =>
      guarded(async () => text(await readJson(await removeTeamRoute(apiRequest("/api/team", { method: "DELETE", body: { email } }))))),
  );
}

function registerProductTools(server: McpServer) {
  server.registerTool(
    "list_products",
    {
      title: "List products",
      description: "List the user's saved products (the things their ads sell), with notes, photos and use videos.",
      inputSchema: {},
      annotations: { readOnlyHint: true },
    },
    async () => guarded(async () => text((await listProducts()).map(productView))),
  );

  server.registerTool(
    "read_product_page",
    {
      title: "Read product page",
      description:
        "Read a public product or app page and draft the product notes: name, how it is used, when it is used. Does not save anything; pass the result to save_product.",
      inputSchema: { url: z.string().url() },
      annotations: { readOnlyHint: true },
    },
    async ({ url }) => guarded(async () => text(await readJson(await fillProductRoute(apiRequest("/api/products/fill", { body: { url } }))))),
  );

  server.registerTool(
    "save_product",
    {
      title: "Save product",
      description:
        "Create a saved product, or update one when product_id is given (only the fields you pass change). Add photos and use videos after with add_product_media.",
      inputSchema: {
        product_id: z.string().optional().describe("Omit to create a new product."),
        name: z.string().max(80).optional(),
        page_url: z.string().optional().describe("Public product or app page. Empty string removes it."),
        how_it_is_used: z.string().max(2000).optional(),
        when_it_is_used: z.string().max(2000).optional(),
        extra_context: z.string().max(2000).optional(),
        is_app: z.boolean().optional().describe("True for an app or software product (photos become screens)."),
      },
    },
    async (input) =>
      guarded(async () => {
        const body: Record<string, unknown> = {};
        if (input.product_id) body.id = input.product_id;
        if (input.name !== undefined) body.name = input.name;
        if (input.page_url !== undefined) body.pageUrl = input.page_url;
        if (input.how_it_is_used !== undefined) body.useNotes = input.how_it_is_used;
        if (input.when_it_is_used !== undefined) body.whenNotes = input.when_it_is_used;
        if (input.extra_context !== undefined) body.extraContext = input.extra_context;
        if (input.is_app !== undefined) body.isApp = input.is_app;
        const saved = await readJson(await saveProductRoute(apiRequest("/api/products", { body })));
        return text(productView(saved.product as SavedProduct));
      }),
  );

  server.registerTool(
    "add_product_media",
    {
      title: "Add product media",
      description:
        "Add a photo (or app screen) or a short use video (up to 20 seconds) to a saved product. Up to 5 photos and 2 videos per product.",
      inputSchema: {
        product_id: z.string(),
        kind: z.enum(["image", "video"]),
        ...fileInput,
      },
    },
    async ({ product_id, kind, ...file }) =>
      guarded(async () => {
        const { file: upload } = await fileFromInput(file, 32 * MB, kind === "image" ? "photo" : "use-video");
        const form = new FormData();
        form.set("id", product_id);
        form.set("kind", kind);
        form.set("file", upload);
        const saved = await readJson(await saveProductRoute(apiRequest("/api/products", { form })));
        return text(productView(saved.product as SavedProduct));
      }),
  );

  server.registerTool(
    "remove_product_media",
    {
      title: "Remove product media",
      description: "Remove one photo or video from a saved product, by the path list_products shows.",
      inputSchema: { product_id: z.string(), path: z.string() },
      annotations: { destructiveHint: true },
    },
    async ({ product_id, path }) =>
      guarded(async () => {
        const product = await findProduct(product_id);
        const photos = product.photos.map((item) => item.path).filter((item) => item !== path);
        const videos = product.videos.map((item) => item.path).filter((item) => item !== path);
        if (photos.length === product.photos.length && videos.length === product.videos.length) {
          return failure("That product has no photo or video at that path.");
        }
        const saved = await readJson(
          await saveProductRoute(apiRequest("/api/products", { body: { id: product_id, photoPaths: photos, videoPaths: videos } })),
        );
        return text(productView(saved.product as SavedProduct));
      }),
  );

  server.registerTool(
    "delete_product",
    {
      title: "Delete product",
      description: "Delete a saved product. Projects already made with it keep their copy. Confirm with the user first.",
      inputSchema: { product_id: z.string() },
      annotations: { destructiveHint: true },
    },
    async ({ product_id }) =>
      guarded(async () => {
        await readJson(await deleteProductRoute(apiRequest("/api/products", { method: "DELETE", query: { id: product_id } })));
        return text({ deleted: product_id });
      }),
  );

  server.registerTool(
    "attach_product",
    {
      title: "Attach product to project",
      description: "Put a saved product in a project so the video shows and sells it, or take it out with remove: true.",
      inputSchema: {
        project_id: z.string(),
        product_id: z.string(),
        remove: z.boolean().optional(),
      },
    },
    async ({ project_id, product_id, remove }) =>
      guarded(async () => {
        const project = await ownedProject(project_id);
        const attached = project.references.some((item) => item.kind === "product" && item.savedProductId === product_id);
        // The route toggles, so only call it when the state has to change.
        if (attached === !remove) return text({ unchanged: true, project: projectDetail(project) });
        const body = await readJson(await useProductRoute(apiRequest("/api/products/use", { body: { projectId: project_id, productId: product_id } })));
        return text(projectDetail(projectOf(body)));
      }),
  );
}

function registerStoryTools(server: McpServer) {
  server.registerTool(
    "propose_ad_story",
    {
      title: "Propose ad story",
      description:
        "Step 1 of a drama ad for a saved product: propose the pain point, the audience and who the story follows. Show it to the user, adjust with vary_ad_story or by hand, then call write_ad_story.",
      inputSchema: { product_id: z.string(), language: language.optional() },
      annotations: { readOnlyHint: true },
    },
    async ({ product_id, language: lang }) =>
      guarded(async () => {
        const body = await readJson(await storiesRoute(apiRequest("/api/stories", { body: { productId: product_id, language: lang } })));
        return text({ pain: body.pain, audience: body.audience, who: body.person });
      }),
  );

  server.registerTool(
    "vary_ad_story",
    {
      title: "Vary ad story",
      description: "Propose a different pain point, audience or main person for a drama ad, keeping the other two.",
      inputSchema: {
        product_id: z.string(),
        field: z.enum(["pain", "audience", "who"]),
        pain: z.string(),
        audience: z.string(),
        who: z.string(),
        language: language.optional(),
      },
      annotations: { readOnlyHint: true },
    },
    async ({ product_id, field, pain, audience, who, language: lang }) =>
      guarded(async () => {
        const body = await readJson(
          await storiesRoute(
            apiRequest("/api/stories", {
              body: { action: "vary", productId: product_id, field: field === "who" ? "person" : field, pain, audience, who, language: lang },
            }),
          ),
        );
        return text({ pain: body.pain ?? pain, audience: body.audience ?? audience, who: body.person ?? who });
      }),
  );

  server.registerTool(
    "write_ad_story",
    {
      title: "Write ad story",
      description:
        "Write the drama ad script from the approved pain point, audience and person, and open it as a new project with the product attached. Then call plan_video.",
      inputSchema: {
        product_id: z.string(),
        pain: z.string(),
        audience: z.string(),
        who: z.string(),
        seconds: z.number().int().min(5).max(600).optional().describe("Video length in seconds (default 30)."),
        language: language.optional(),
      },
    },
    async ({ product_id, pain, audience, who, seconds, language: lang }) =>
      guarded(async () => {
        const body = await readJson(
          await storiesRoute(
            apiRequest("/api/stories", { body: { action: "approve", productId: product_id, pain, audience, who, seconds, language: lang } }),
          ),
        );
        return text({ ...projectDetail(projectOf(body)), next: "Review the script, then call plan_video with this project_id." });
      }),
  );

  server.registerTool(
    "clone_video_ad",
    {
      title: "Clone video ad",
      description:
        "Adapt an existing video ad (up to 10 minutes, mp4/mov/webm, under 32 MB) into a new story for one of the user's saved products. Opens it as a new project; then call plan_video.",
      inputSchema: {
        product_id: z.string(),
        pain: z.string().describe("The pain point the new ad speaks to."),
        audience: z.string().describe("Who the new ad is for."),
        seconds: z.number().int().min(5).max(600).optional().describe("Length of the new video (default 30)."),
        language: language.optional(),
        ...fileInput,
      },
    },
    async ({ product_id, pain, audience, seconds, language: lang, ...file }) =>
      guarded(async () => {
        const { buffer, name } = await fileFromInput(file, CLONE_UPLOAD_MAX_BYTES, "source.mp4");
        const uploadId = randomUUID();
        let partCount = 0;
        for (let start = 0; start < buffer.length; start += CLONE_CHUNK_BYTES) {
          const form = new FormData();
          form.set("uploadId", uploadId);
          form.set("index", String(partCount));
          form.set("chunk", new File([new Uint8Array(buffer.subarray(start, start + CLONE_CHUNK_BYTES))], `part-${partCount}`));
          await readJson(await cloneUploadRoute(apiRequest("/api/clone/upload", { form })));
          partCount += 1;
        }
        const body = await readJson(
          await cloneRoute(
            apiRequest("/api/clone", { body: { uploadId, partCount, name, productId: product_id, pain, audience, seconds, language: lang } }),
          ),
        );
        return text({ ...projectDetail(projectOf(body)), next: "Review the adapted script, then call plan_video with this project_id." });
      }),
  );
}

function registerSongTools(server: McpServer) {
  server.registerTool(
    "create_song_project",
    {
      title: "Create song video",
      description:
        "Make a music video from a song (for example an mp3 from Suno, 4 seconds to 10 minutes, under 25 MB). The lyrics are transcribed with their times. Optionally attach a saved product, a short product note, and a video brief: the brief is matched to the lyrics and their times (times written in the brief are kept), and the scenes follow that timeline. Then call plan_video, then cast_characters.",
      inputSchema: {
        ...fileInput,
        style: style.optional().describe("Visual style (default pixar)."),
        aspect_ratio: aspect.optional().describe("9:16 vertical (default) or 16:9 horizontal."),
        product_id: z.string().optional().describe("Saved product the video should show."),
        product_brief: z.string().optional().describe("What the product is about, in a sentence or two."),
        brief: z
          .string()
          .max(20000)
          .optional()
          .describe("The video brief: its beats, optionally with times like 0:00-0:05. It is matched to the song's lyrics and clock."),
      },
    },
    async ({ style: look, aspect_ratio, product_id, product_brief, brief, ...file }) =>
      guarded(async () => {
        const { file: upload } = await fileFromInput(file, 25 * MB, "song");
        const created = (await readJson(
          await createProjectRoute(apiRequest("/api/projects", { body: { style: look || "pixar", aspectRatio: aspect_ratio || "9:16", workflowStep: "song" } })),
        )) as unknown as Project;
        const form = new FormData();
        form.set("projectId", created.id);
        form.set("file", upload);
        try {
          await readJson(await songRoute(apiRequest("/api/song", { form })));
        } catch (error) {
          await deleteProjectRoute(apiRequest("/api/projects", { method: "DELETE", query: { id: created.id } })).catch(() => undefined);
          throw error;
        }
        if (product_id) {
          await readJson(await useProductRoute(apiRequest("/api/products/use", { body: { projectId: created.id, productId: product_id } })));
        }
        if (product_brief) {
          await readJson(await updateProjectRoute(apiRequest("/api/projects", { method: "PATCH", body: { projectId: created.id, songBrief: product_brief } })));
        }
        if (brief?.trim()) {
          await readJson(await songBriefRoute(apiRequest("/api/song/brief", { body: { projectId: created.id, text: brief } })));
        }
        return text({
          ...projectDetail(await ownedProject(created.id)),
          next: "Show the brief timeline to the user if there is one. Then call plan_video, then cast_characters, then generate_video.",
        });
      }),
  );

  server.registerTool(
    "set_song_brief",
    {
      title: "Set song brief",
      description:
        "Add, replace or remove (empty text) the video brief of a song video. The brief is matched to the lyrics and their times; times written in the brief are kept. This clears the planned scenes, so call plan_video after. Returns the brief timeline.",
      inputSchema: {
        project_id: z.string(),
        brief: z.string().max(20000).optional().describe("The brief as text. Empty removes it."),
        ...fileInput,
      },
    },
    async ({ project_id, brief, ...file }) =>
      guarded(async () => {
        let request: Request;
        if (file.file_url || file.file_base64) {
          const { file: upload } = await fileFromInput(file, 10 * MB, "brief.txt");
          const form = new FormData();
          form.set("projectId", project_id);
          form.set("file", upload);
          request = apiRequest("/api/song/brief", { form });
        } else {
          request = apiRequest("/api/song/brief", { body: { projectId: project_id, text: brief || "" } });
        }
        const body = await readJson(await songBriefRoute(request));
        return text({ ...projectDetail(projectOf(body)), next: "Review the brief timeline, then call plan_video." });
      }),
  );
}

function registerProjectTools(server: McpServer) {
  server.registerTool(
    "update_project",
    {
      title: "Update project",
      description:
        "Change a project's settings: style, dialogue language, aspect ratio, video model (Seedance 2.5 or the faster, cheaper Seedance 2.5 Flash), target duration, or (for song videos) the product brief. Changing the song brief clears the planned scenes.",
      inputSchema: {
        project_id: z.string(),
        style: style.optional(),
        language: language.optional(),
        aspect_ratio: aspect.optional(),
        video_model: z.enum(["seedance-2.5", "seedance-2.5-flash"]).optional(),
        duration_seconds: z.number().int().min(5).max(600).optional().describe("Not used for song videos: their length is the song's."),
        song_product_brief: z.string().optional(),
      },
    },
    async ({ project_id, style: look, language: lang, aspect_ratio, video_model, duration_seconds, song_product_brief }) =>
      guarded(async () => {
        const body: Record<string, unknown> = { projectId: project_id };
        if (look) body.style = look;
        if (lang) body.dialogueLanguage = lang;
        if (aspect_ratio) body.aspectRatio = aspect_ratio;
        if (video_model) body.videoModel = video_model;
        if (duration_seconds) body.targetDurationSeconds = duration_seconds;
        if (song_product_brief !== undefined) body.songBrief = song_product_brief;
        const project = (await readJson(await updateProjectRoute(apiRequest("/api/projects", { method: "PATCH", body })))) as unknown as Project;
        return text(projectDetail(project));
      }),
  );

  server.registerTool(
    "replace_script",
    {
      title: "Replace script",
      description: "Replace a project's script. This clears the planned scenes, so call plan_video again after.",
      inputSchema: { project_id: z.string(), script: z.string().min(1) },
    },
    async ({ project_id, script }) =>
      guarded(async () => {
        const body = await readJson(await scriptRoute(apiRequest("/api/script", { body: { projectId: project_id, text: script, name: "mcp-script.txt" } })));
        return text(projectDetail(projectOf(body)));
      }),
  );

  server.registerTool(
    "edit_scene",
    {
      title: "Edit scene",
      description:
        "Change one planned scene before generating: title, what happens, location, camera, length or dialogue. Scene lengths are rescaled to the project's duration.",
      inputSchema: {
        project_id: z.string(),
        scene_index: z.number().int().min(1).describe("The scene's index from get_project."),
        title: z.string().optional(),
        summary: z.string().optional().describe("What happens in the scene."),
        location: z.string().optional(),
        camera: z.string().optional(),
        seconds: z.number().min(2).max(30).optional(),
        dialogue: z
          .array(z.object({ speaker: z.string(), line: z.string() }))
          .optional()
          .describe("Replaces the scene's dialogue. Ignored for song videos."),
      },
    },
    async ({ project_id, scene_index, title, summary, location, camera, seconds, dialogue }) =>
      guarded(async () => {
        const project = await ownedProject(project_id);
        const scene = project.scenes.find((item) => item.index === scene_index);
        if (!scene) return failure("No scene with that index. Call get_project to see the scenes.");
        if (title !== undefined) scene.title = title;
        if (summary !== undefined) scene.summary = summary;
        if (location !== undefined) scene.location = location;
        if (camera !== undefined) scene.camera = camera;
        if (seconds !== undefined) scene.estimatedSeconds = seconds;
        if (dialogue) scene.dialogue = dialogue;
        const updated = (await readJson(
          await updateProjectRoute(apiRequest("/api/projects", { method: "PATCH", body: { projectId: project_id, scenes: project.scenes } })),
        )) as unknown as Project;
        return text(projectDetail(updated));
      }),
  );

  server.registerTool(
    "delete_project",
    {
      title: "Delete project",
      description: "Delete a project and its videos. Only the owner can. This cannot be undone, so confirm with the user first.",
      inputSchema: { project_id: z.string() },
      annotations: { destructiveHint: true },
    },
    async ({ project_id }) =>
      guarded(async () => {
        await readJson(await deleteProjectRoute(apiRequest("/api/projects", { method: "DELETE", query: { id: project_id } })));
        return text({ deleted: project_id });
      }),
  );

  server.registerTool(
    "add_reference_image",
    {
      title: "Add reference image",
      description:
        "Upload a reference image to a project: a character's look, a product photo, a logo, a location, or anything else the video should match.",
      inputSchema: {
        project_id: z.string(),
        kind: z.enum(["character", "product", "logo", "location", "other"]),
        notes: z.string().optional().describe("What the image is, e.g. the character's name."),
        slot_id: z.string().optional().describe("A reference id from get_project, to replace that image."),
        ...fileInput,
      },
    },
    async ({ project_id, kind, notes, slot_id, ...file }) =>
      guarded(async () => {
        const { file: upload } = await fileFromInput(file, 20 * MB, kind);
        const form = new FormData();
        form.set("projectId", project_id);
        form.set("kind", kind);
        if (slot_id) form.set("slotId", slot_id);
        if (notes) form.set("notes", notes);
        form.set("file", upload);
        const body = await readJson(await uploadRefRoute(apiRequest("/api/refs", { form })));
        return text(projectDetail(projectOf(body)));
      }),
  );

  server.registerTool(
    "remove_reference_image",
    {
      title: "Remove reference image",
      description: "Remove a reference image from a project, by the reference id get_project shows.",
      inputSchema: { project_id: z.string(), slot_id: z.string() },
      annotations: { destructiveHint: true },
    },
    async ({ project_id, slot_id }) =>
      guarded(async () => {
        const body = await readJson(await clearRefRoute(apiRequest("/api/refs", { method: "DELETE", query: { projectId: project_id, slotId: slot_id } })));
        return text(projectDetail(projectOf(body)));
      }),
  );
}

function registerCastTools(server: McpServer) {
  server.registerTool(
    "cast_characters",
    {
      title: "Cast characters",
      description:
        "Create the look (portrait) of each main character in a planned project. Needed for song videos after plan_video; script videos are cast during planning, but this fills in any missing look. Takes up to a few minutes.",
      inputSchema: { project_id: z.string() },
    },
    async ({ project_id }) =>
      guarded(async () => {
        const project = await ownedProject(project_id);
        const body = await readJson(
          await castRoute(apiRequest("/api/cast", { body: project.song ? { projectId: project_id, prepareSong: true } : { projectId: project_id } })),
        );
        return text({ ...projectDetail(projectOf(body)), next: "Show the looks to the user. Change one with revise_character, then confirm_cast." });
      }),
  );

  server.registerTool(
    "revise_character",
    {
      title: "Revise character",
      description:
        "Change one character. With notes, a new look is generated from them (e.g. 'older, red jacket'). With description only, the written description is saved without a new image.",
      inputSchema: {
        project_id: z.string(),
        character_id: z.string().describe("From get_project's characters."),
        notes: z.string().optional().describe("What to change in the look."),
        description: z.string().max(500).optional(),
      },
    },
    async ({ project_id, character_id, notes, description }) =>
      guarded(async () => {
        if (!notes && description === undefined) return failure("Pass notes for a new look or a description.");
        const body = await readJson(
          await castRoute(
            apiRequest("/api/cast", {
              body: notes ? { projectId: project_id, characterId: character_id, notes } : { projectId: project_id, characterId: character_id, description },
            }),
          ),
        );
        return text(projectDetail(projectOf(body)));
      }),
  );

  server.registerTool(
    "confirm_cast",
    {
      title: "Confirm cast",
      description: "Lock the characters' looks so the video uses them. Call it before generate_video once the user is happy with the cast.",
      inputSchema: { project_id: z.string() },
    },
    async ({ project_id }) =>
      guarded(async () => {
        const body = await readJson(await castRoute(apiRequest("/api/cast", { body: { projectId: project_id, confirm: true } })));
        return text({ ...projectDetail(projectOf(body)), next: "Ready to generate_video." });
      }),
  );
}

function registerEditTools(server: McpServer) {
  server.registerTool(
    "edit_video",
    {
      title: "Edit video",
      description:
        "Edit a finished video. mode 'edit' redoes a 4 to 10 second stretch (start_seconds to end_seconds) following the change, and spends edit seconds. mode 'add' generates a new scene of new_scene_seconds after end_seconds and spends video credits. Confirm with the user before calling. Runs in the background; call get_project and read videoEdit until it is done.",
      inputSchema: {
        project_id: z.string(),
        mode: z.enum(["edit", "add"]),
        change: z.string().min(2).max(500).describe("The change in one sentence, e.g. 'make her laugh instead of frown'."),
        start_seconds: z.number().min(0),
        end_seconds: z.number().min(0),
        new_scene_seconds: z.number().int().min(4).max(30).optional().describe("Length of the added scene (mode add)."),
        characters: z.array(z.string()).optional().describe("Character names to appear in the added scene (mode add)."),
        use_selected_fragment: z
          .boolean()
          .optional()
          .describe("Mode add: use the selected stretch as a visual reference (default true; then it must be 4 to 10 seconds)."),
        source_path: z.string().optional().describe("Which video to edit, from get_project's editableVideos. Default: the final video."),
      },
    },
    async (input) =>
      guarded(async () => {
        const body = await readJson(
          await videoEditRoute(
            apiRequest("/api/video-edit", {
              body: {
                projectId: input.project_id,
                mode: input.mode,
                note: input.change,
                start: input.start_seconds,
                end: input.end_seconds,
                outputSeconds: input.new_scene_seconds,
                characters: input.characters,
                referenceFragment: input.use_selected_fragment,
                sourcePath: input.source_path,
              },
            }),
          ),
        );
        return text({ ...projectDetail(projectOf(body)), note: "Editing in the background. Call get_project in a few minutes." });
      }),
  );

  server.registerTool(
    "get_edit_seconds",
    {
      title: "Get edit seconds",
      description: "Show how many seconds of video edits the project's owner has left.",
      inputSchema: { project_id: z.string() },
      annotations: { readOnlyHint: true },
    },
    async ({ project_id }) =>
      guarded(async () => text(await readJson(await editSecondsRoute(apiRequest("/api/edit-seconds", { method: "GET", query: { projectId: project_id } }))))),
  );
}

export function registerStudioTools(server: McpServer) {
  registerProductTools(server);
  registerStoryTools(server);
  registerSongTools(server);
  registerProjectTools(server);
  registerCastTools(server);
  registerEditTools(server);
  registerTeamTools(server);
}
