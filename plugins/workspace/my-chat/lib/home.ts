// The folder Chat sessions run in. bb lets a thread run in a folder of its own
// choice only through a project rooted there (the personal project accepts
// none), so the folder gets one.
import { basename } from "node:path";
import type { BbPluginApi } from "@get-bb/plugin-sdk";

export interface Home {
  projectId: string;
  hostId: string;
  path: string;
}

/** The project rooted at `folder`, created on first use. */
export async function findOrCreateHome(
  bb: BbPluginApi,
  folder: string,
): Promise<Home> {
  const path = folder.replace(/(?<=.)\/+$/, "");
  const { primaryHostId } = await bb.sdk.system.config();
  if (!primaryHostId) throw new Error("No machine is connected");
  const projects = await bb.sdk.projects.list();
  const existing = projects.find((project) =>
    project.sources.some(
      (source) =>
        source.type === "local_path" &&
        source.hostId === primaryHostId &&
        source.path === path,
    ),
  );
  const project =
    existing ??
    (await bb.sdk.projects.create({
      name: basename(path),
      source: { type: "local_path", hostId: primaryHostId, path },
    }));
  return { projectId: project.id, hostId: primaryHostId, path };
}
