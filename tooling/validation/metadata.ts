import assert from "node:assert/strict";
import { parse } from "yaml";
import { z } from "zod";

const schema = z.strictObject({
  template: z.literal("dteske25/starter-template"),
  version: z.string().regex(/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/),
  status: z.enum(["uninitialized", "planning", "initializing", "adopting", "initialized"]),
  origin: z.enum(["adoption", "initialization"]).optional(),
  sourceCommit: z
    .string()
    .regex(/^(?!0{40}$)[a-f0-9]{40}$/)
    .optional(),
});
type Metadata = z.infer<typeof schema>;
export function metadata(text: string) {
  const m = schema.parse(parse(text));
  if (m.status === "adopting" || m.origin === "adoption")
    assert(
      m.origin === "adoption" && ["adopting", "initialized"].includes(m.status),
      "adoption state",
    );
  if (m.status === "initialized" && m.origin) assert(m.sourceCommit, "missing verified revision");
  if (m.status === "adopting") assert(!m.sourceCommit, "premature provenance");
  return m;
}
const next: Record<Metadata["status"], string[]> = {
  uninitialized: ["planning", "initializing", "initialized"],
  planning: ["initializing", "initialized"],
  initializing: ["initialized"],
  adopting: ["initialized"],
  initialized: [],
};
export function transition(old: Metadata, now: Metadata) {
  assert(
    old.status === now.status || next[old.status].includes(now.status),
    "invalid lifecycle transition",
  );
  if (old.status !== "initialized" && now.status === "initialized") {
    assert(now.origin && now.sourceCommit, "completion requires origin and revision");
  }
  if (old.origin) assert.equal(now.origin, old.origin, "origin changed");
  if (old.status !== "initialized" && old.status !== "adopting")
    assert(now.origin !== "adoption", "wrong origin");
  if (old.sourceCommit) assert(now.sourceCommit, "lost provenance");
  if (old.version !== now.version && now.status === "initialized")
    assert(
      now.sourceCommit && now.sourceCommit !== old.sourceCommit,
      "upgrade needs a new revision",
    );
}
export const coreSkills =
  "plan-feature implement-feature fix-bug review audit-capabilities upgrade-template".split(" ");
export const starterSkills = [...coreSkills, "kickoff", "adopt-template", "verify-preview"];
export function requiredSkills(status: Metadata["status"], deployed: boolean) {
  return status === "uninitialized" || status === "planning"
    ? starterSkills
    : deployed
      ? [...coreSkills, "verify-preview"]
      : coreSkills;
}
