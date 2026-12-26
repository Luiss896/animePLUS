export const WATCH_PARTY_START_HOST_CHANNEL = "watch-party:start-host";
export const WATCH_PARTY_STOP_CHANNEL = "watch-party:stop";
export const WATCH_PARTY_JOIN_CHANNEL = "watch-party:join";
export const WATCH_PARTY_SEND_CHANNEL = "watch-party:send";
export const WATCH_PARTY_KEEP_AWAKE_CHANNEL = "watch-party:keep-awake";
export const WATCH_PARTY_GET_DISPLAY_NAME_CHANNEL = "watch-party:get-display-name";
export const WATCH_PARTY_SET_DISPLAY_NAME_CHANNEL = "watch-party:set-display-name";

/** Main -> renderer push events; every other context is invoke-only. */
export const WATCH_PARTY_ONLINE_EVENT = "watch-party:online-event";
export const WATCH_PARTY_FAILED_EVENT = "watch-party:failed-event";
export const WATCH_PARTY_MESSAGE_EVENT = "watch-party:message-event";
