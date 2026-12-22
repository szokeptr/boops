export const THREAD_SIDEBAR_WIDTH_STORAGE_KEY = "chat_thread_sidebar_width";
const THREAD_SIDEBAR_DEFAULT_WIDTH = 280;
/** The window's buttons and the controls beside them, over a name that still reads. */
export const THREAD_SIDEBAR_MIN_WIDTH = 220;
export const THREAD_MAIN_CONTENT_MIN_WIDTH = 40 * 16;

export function resolveThreadSidebarMaximumWidth(viewportWidth: number): number {
  return Math.max(
    THREAD_SIDEBAR_MIN_WIDTH,
    Math.floor(viewportWidth) - THREAD_MAIN_CONTENT_MIN_WIDTH,
  );
}

export function clampThreadSidebarWidth(width: number, maximumWidth: number): number {
  return Math.min(maximumWidth, Math.max(THREAD_SIDEBAR_MIN_WIDTH, width));
}

/** What the sidebar would like to be; the window may give it less for as long as it is narrow. */
export const preferredThreadSidebarWidth = (storedWidth: number | null): number =>
  storedWidth ?? THREAD_SIDEBAR_DEFAULT_WIDTH;
