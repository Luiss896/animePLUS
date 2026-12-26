import { contextBridge, ipcRenderer } from "electron";

import { AppUpdateCheckResult } from "@/shared/app-update-types";
import type { ShaderCaptureFiles } from "@/shared/types";

import {
  APP_CHECK_FOR_UPDATE_CHANNEL,
  APP_OPEN_LOGS_DIRECTORY_CHANNEL,
  APP_OS_CHANNEL,
  APP_SAVE_SHADER_CAPTURE_CHANNEL,
  APP_VERSION_CHANNEL,
} from "./app-channels";

export function exposeAppContext() {
  contextBridge.exposeInMainWorld("app", {
    version: () => ipcRenderer.invoke(APP_VERSION_CHANNEL) as Promise<string>,
    os: () => ipcRenderer.invoke(APP_OS_CHANNEL) as Promise<string>,
    checkForUpdate: () =>
      ipcRenderer.invoke(APP_CHECK_FOR_UPDATE_CHANNEL) as Promise<AppUpdateCheckResult>,
    openLogsDirectory: () => ipcRenderer.invoke(APP_OPEN_LOGS_DIRECTORY_CHANNEL) as Promise<void>,
    saveShaderCapture: (capture: ShaderCaptureFiles) =>
      ipcRenderer.invoke(APP_SAVE_SHADER_CAPTURE_CHANNEL, capture) as Promise<string>,
  });
}
