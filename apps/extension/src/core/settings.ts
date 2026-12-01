import { DEFAULT_SETTINGS, type Sender, type Settings } from "./types";
import type { Store } from "./store";

const KEY = "settings";

export async function loadSettings(store: Store): Promise<Settings> {
  const saved = await store.get<Partial<Settings>>(KEY);
  return { ...DEFAULT_SETTINGS, ...saved, senders: saved?.senders ?? [] };
}

export async function saveSettings(store: Store, settings: Settings): Promise<void> {
  await store.set(KEY, settings);
}

export async function upsertSender(store: Store, sender: Sender): Promise<Settings> {
  const settings = await loadSettings(store);
  const index = settings.senders.findIndex((s) => s.id === sender.id);
  if (index >= 0) settings.senders[index] = sender;
  else settings.senders.push(sender);
  await saveSettings(store, settings);
  return settings;
}

export async function deleteSender(store: Store, id: string): Promise<Settings> {
  const settings = await loadSettings(store);
  settings.senders = settings.senders.filter((s) => s.id !== id);
  if (settings.lastSenderId === id) settings.lastSenderId = null;
  await saveSettings(store, settings);
  return settings;
}
