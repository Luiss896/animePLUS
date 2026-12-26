import { app } from "electron";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

import type { ShaderCaptureFiles } from "@/shared/types";

/** Show titles contain characters that Windows does not allow in folder names. */
function toFolderName(title: string): string {
  const cleaned = title
    .replace(/[^\p{L}\p{N} _-]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 80)
    .trim();
  return cleaned || "capture";
}

export async function saveShaderCapture(capture: ShaderCaptureFiles): Promise<string> {
  const time = new Date().toISOString().slice(0, 19).replace(/:/g, "-");
  const folder = path.join(
    app.getPath("pictures"),
    "animePLUS",
    `${toFolderName(capture.title)} ${time}`
  );
  await mkdir(folder, { recursive: true });
  await Promise.all([
    writeFile(path.join(folder, "source.png"), capture.source),
    writeFile(path.join(folder, "before.png"), capture.before),
    writeFile(path.join(folder, "after.png"), capture.after),
    writeFile(path.join(folder, "details.json"), JSON.stringify(capture.details, null, 2)),
  ]);
  return folder;
}
