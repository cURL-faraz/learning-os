import { createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { getEnv } from "@/env";
import { parseJson } from "./json";
import { ContentSourceError } from "./problems";
import { refreshContent } from "./store";

// A push with many commits is large. Vercel itself refuses bodies above 4.5 MB.
const MAX_BODY_BYTES = 4_000_000;
const RETRY_AFTER_MS = 1_000;
/** `after` is the commit the branch now points to. */
const paths = z.array(z.string()).default([]);
const pushSchema = z.object({
  ref: z.string(),
  after: z.string().optional(),
  repository: z.object({ full_name: z.string() }).optional(),
  commits: z.array(z.object({ added: paths, modified: paths, removed: paths })).default([]),
});

/** A signed push to a repository that is not the vault. */
export interface ForeignPush {
  repository: string;
  ref: string;
  /** Every path that a commit in it names. */
  paths: string[];
}
interface PushOptions {
  /** Takes a push to another repository. Null when that one is not known either. */
  onOther?: (push: ForeignPush) => Promise<Response | null>;
  /** After the vault was read again. */
  onRefresh?: () => Promise<void>;
}


/** Answers GitHub's push webhook. Public, so nothing happens before the signature is checked. */
export async function receivePush(request: Request, { onOther, onRefresh }: PushOptions = {}): Promise<Response> {
  const { vault } = getEnv();
  if (vault?.kind !== "github") return Response.json({ error: "Not found." }, { status: 404 });

  const body = await readBody(request);
  if (!body) return Response.json({ error: "The body is too large." }, { status: 413 });
  if (!isSigned(body, request.headers.get("x-hub-signature-256"), vault.webhookSecret)) {
    return Response.json({ error: "The signature is missing or wrong." }, { status: 401 });
  }

  if (request.headers.get("x-github-event") !== "push") return Response.json({ refreshed: false });
  const push = pushSchema.safeParse(parseJson(body.toString("utf8"))).data;
  if (!push) return Response.json({ error: "This is not a push in JSON." }, { status: 400 });
  const repository = push.repository?.full_name.toLowerCase();
  const changed = push.commits.flatMap(({ added, modified, removed }) => [...added, ...modified, ...removed]);
  if (repository !== undefined && repository !== vault.repository.toLowerCase()) {
    return (await onOther?.({ repository, ref: push.ref, paths: changed })) ?? Response.json({ error: "This repository is not connected." }, { status: 404 });
  }
  if (push.ref !== `refs/heads/${vault.branch}`) return Response.json({ refreshed: false });

  // The app reads nothing in this folder. It writes there itself, and that must not start it again.
  if (changed.length && changed.every((path) => path.startsWith("Notes/Auto/"))) return Response.json({ refreshed: false });

  // GitHub lists this answer next to the delivery, so it says what happened, without lesson content.
  try {
    let status = await refreshContent();
    if (push.after && status?.version !== push.after) {
      // GitHub can answer with the commit before for a moment after a push.
      await new Promise((resolve) => setTimeout(resolve, RETRY_AFTER_MS));
      status = await refreshContent();
    }
    if (!status) return Response.json({ refreshed: false });
    const { version, failure, problems } = status;
    if (failure && version !== push.after) return Response.json({ error: failure }, { status: 502 });
    await onRefresh?.();
    return Response.json({ refreshed: true, version, problems: problems.length });
  } catch (error) {
    if (!(error instanceof ContentSourceError)) throw error;
    return Response.json({ error: error.message }, { status: 502 });
  }
}

/** The raw bytes, or undefined once there are too many, whatever Content-Length claims. */
async function readBody(request: Request): Promise<Buffer | undefined> {
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of request.body ?? []) {
    size += chunk.byteLength;
    if (size > MAX_BODY_BYTES) return undefined;
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

function isSigned(body: Buffer, header: string | null, secret: string): boolean {
  const expected = Buffer.from(`sha256=${createHmac("sha256", secret).update(body).digest("hex")}`);
  const given = Buffer.from(header ?? "");
  return given.byteLength === expected.byteLength && timingSafeEqual(given, expected);
}
