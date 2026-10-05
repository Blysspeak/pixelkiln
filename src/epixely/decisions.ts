import { createHash } from "node:crypto"
import { appendFile, readFile } from "node:fs/promises"
import path from "node:path"

/**
 * The owner's word on a version of the art, kept as a file of the project:
 * one line per decision in `art/decisions.jsonl`, append-only, so the
 * history of what was accepted and what was sent back is never rewritten.
 * A decision names the version it was made about, so a redraw waits for its
 * own word however the versions before it ended. `tools/art/kiln.sh
 * decisions` prints the new ones to the coordinator without a chat.
 */
export interface Decision {
  asset: string
  verdict: "accepted" | "redo"
  note: string
  at: string
  /** The digest of the files the decision was made about. */
  version: string
}

export const DECISIONS_FILE = "decisions.jsonl"

/** The digest of a version: every named file with its recorded hash. */
export function versionOf(files: { name: string; sha: string | null }[]): string {
  const named = files.filter((f) => f.sha).map((f) => `${f.name} ${f.sha}`).sort()
  return createHash("sha256").update(named.join("\n")).digest("hex").slice(0, 12)
}

/** The digest of the version an asset's outputs make: basename and recorded hash of each file. */
export function versionOfOutputs(outputs: readonly { path?: string | null; sha256?: string | null }[]): string {
  return versionOf(outputs.map((o) => ({ name: (o.path ?? "").split(/[\\/]/).pop() ?? "", sha: o.sha256 ?? null })))
}

export async function readDecisions(art: string): Promise<Decision[]> {
  let text: string
  try {
    text = await readFile(path.join(art, DECISIONS_FILE), "utf8")
  } catch {
    return []
  }
  const read: Decision[] = []
  for (const line of text.split("\n")) {
    if (!line.trim()) continue
    try {
      const d = JSON.parse(line) as Decision
      if (d && d.asset && (d.verdict === "accepted" || d.verdict === "redo")) read.push(d)
    } catch {
      // A line someone else broke; the rest still count.
    }
  }
  return read
}

/** The decision that still stands for a version: the last one made about exactly it. */
export function standingOf(decisions: readonly Decision[], asset: string, version: string): Decision | null {
  let stands: Decision | null = null
  for (const d of decisions) if (d.asset === asset && d.version === version) stands = d
  return stands
}

export async function writeDecision(art: string, decision: Decision): Promise<void> {
  await appendFile(path.join(art, DECISIONS_FILE), JSON.stringify(decision) + "\n", "utf8")
}
