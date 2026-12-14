"use client";

/**
 * A screen with unsaved edits registers here so in-app navigation elsewhere on the page (the event
 * workspace's tabs and switcher) can ask before leaving. Reloads and closing the tab are covered by the
 * screen's own `beforeunload` listener.
 */
const holders = new Map<string, string>();

export function setUnsaved(key: string, message: string | null) {
  if (message) holders.set(key, message);
  else holders.delete(key);
}

/** True when it's fine to navigate: nothing unsaved, or the person confirmed. */
export function confirmLeave(): boolean {
  const [message] = holders.values();
  return message === undefined || window.confirm(message);
}
