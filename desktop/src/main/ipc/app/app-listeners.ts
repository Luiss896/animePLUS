import { app, ipcMain } from "electron";
import { platform as nodePlatform } from "node:os";

import { openLogsDirectory } from "@/main/logger";
import type { ShaderCaptureFiles } from "@/shared/types";

import {
  APP_CHECK_FOR_UPDATE_CHANNEL,
  APP_OPEN_LOGS_DIRECTORY_CHANNEL,
  APP_OS_CHANNEL,
  APP_SAVE_SHADER_CAPTURE_CHANNEL,
  APP_VERSION_CHANNEL,
} from "./app-channels";
import { checkGitHubReleaseVsCurrent } from "./check-for-update";
import { saveShaderCapture } from "./save-shader-capture";

export function addAppEventListeners() {
  ipcMain.handle(APP_VERSION_CHANNEL, () => app.getVersion());
  ipcMain.handle(APP_OS_CHANNEL, () => nodePlatform());
  ipcMain.handle(APP_CHECK_FOR_UPDATE_CHANNEL, () => checkGitHubReleaseVsCurrent());
  ipcMain.handle(APP_OPEN_LOGS_DIRECTORY_CHANNEL, () => openLogsDirectory());
  ipcMain.handle(APP_SAVE_SHADER_CAPTURE_CHANNEL, (_event, capture: ShaderCaptureFiles) =>
    saveShaderCapture(capture)
  );
}
