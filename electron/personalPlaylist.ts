import fs from "node:fs";

export type PersonalPlaylistFormat = "pdf" | "pptx";

export type PersonalPlaylistRecord = {
  id: string;
  name: string;
  format: PersonalPlaylistFormat;
  path: string;
  lastSlidePosition: number;
  slideCount: number;
};

export type PersonalPlaylistStore = {
  items: PersonalPlaylistRecord[];
  selectedId: string | null;
};

export type PersonalPlaylistViewItem = {
  id: string;
  name: string;
  format: PersonalPlaylistFormat;
  available: boolean;
  lastSlidePosition: number;
  slideCount: number;
};

export type PersonalPlaylistView = {
  items: PersonalPlaylistViewItem[];
  selectedId: string | null;
};

export const PERSONAL_PLAYLIST_LIMIT = 60;

function positiveInteger(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= 5000 ? value : fallback;
}

export function emptyPersonalPlaylist(): PersonalPlaylistStore {
  return { items: [], selectedId: null };
}

export function parsePersonalPlaylistStore(raw: unknown): PersonalPlaylistStore {
  if (!raw || typeof raw !== "object") return emptyPersonalPlaylist();
  const source = raw as { items?: unknown; selectedId?: unknown };
  if (!Array.isArray(source.items)) return emptyPersonalPlaylist();
  const items: PersonalPlaylistRecord[] = [];
  const seenIds = new Set<string>();
  const seenPaths = new Set<string>();
  for (const entry of source.items) {
    if (!entry || typeof entry !== "object") continue;
    const item = entry as Record<string, unknown>;
    if (typeof item.id !== "string" || !item.id || typeof item.name !== "string" || typeof item.path !== "string" || !item.path) continue;
    if (item.format !== "pdf" && item.format !== "pptx") continue;
    if (seenIds.has(item.id) || seenPaths.has(item.path)) continue;
    seenIds.add(item.id);
    seenPaths.add(item.path);
    const slideCount = positiveInteger(item.slideCount, 0) || 0;
    const lastSlidePosition = positiveInteger(item.lastSlidePosition, 1);
    items.push({
      id: item.id,
      name: item.name,
      format: item.format,
      path: item.path,
      slideCount,
      lastSlidePosition: slideCount > 0 ? Math.min(lastSlidePosition, slideCount) : lastSlidePosition,
    });
    if (items.length >= PERSONAL_PLAYLIST_LIMIT) break;
  }
  const selectedId = typeof source.selectedId === "string" && items.some((item) => item.id === source.selectedId)
    ? source.selectedId
    : items[0]?.id ?? null;
  return { items, selectedId };
}

export function readPersonalPlaylistFile(file: string): PersonalPlaylistStore {
  try {
    return parsePersonalPlaylistStore(JSON.parse(fs.readFileSync(file, "utf8")));
  } catch {
    return emptyPersonalPlaylist();
  }
}

export function writePersonalPlaylistFile(file: string, store: PersonalPlaylistStore) {
  const temporary = `${file}.tmp`;
  fs.writeFileSync(temporary, JSON.stringify(store, null, 2));
  fs.renameSync(temporary, file);
}

export function addPersonalPlaylistRecords(
  store: PersonalPlaylistStore,
  records: Array<Pick<PersonalPlaylistRecord, "id" | "name" | "format" | "path">>,
): { store: PersonalPlaylistStore; addedIds: string[]; skipped: number } {
  const items = [...store.items];
  const addedIds: string[] = [];
  let skipped = 0;
  for (const record of records) {
    const existing = items.find((item) => item.path === record.path);
    if (existing) {
      addedIds.push(existing.id);
      continue;
    }
    if (items.length >= PERSONAL_PLAYLIST_LIMIT) {
      skipped += 1;
      continue;
    }
    items.push({ ...record, lastSlidePosition: 1, slideCount: 0 });
    addedIds.push(record.id);
  }
  const selectedId = store.selectedId && items.some((item) => item.id === store.selectedId)
    ? store.selectedId
    : addedIds[0] ?? items[0]?.id ?? null;
  return { store: { items, selectedId }, addedIds, skipped };
}

export function selectPersonalPlaylistRecord(store: PersonalPlaylistStore, id: string): PersonalPlaylistStore {
  if (!store.items.some((item) => item.id === id)) return store;
  return { ...store, selectedId: id };
}

export function removePersonalPlaylistRecord(store: PersonalPlaylistStore, id: string): PersonalPlaylistStore {
  const index = store.items.findIndex((item) => item.id === id);
  if (index < 0) return store;
  const items = store.items.filter((item) => item.id !== id);
  let selectedId = store.selectedId;
  if (selectedId === id) selectedId = items[Math.min(index, items.length - 1)]?.id ?? null;
  return { items, selectedId };
}

export function movePersonalPlaylistRecord(store: PersonalPlaylistStore, id: string, direction: -1 | 1): PersonalPlaylistStore {
  const index = store.items.findIndex((item) => item.id === id);
  const target = index + direction;
  if (index < 0 || target < 0 || target >= store.items.length) return store;
  const items = [...store.items];
  [items[index], items[target]] = [items[target], items[index]];
  return { ...store, items };
}

export function rememberPersonalPlaylistSlide(
  store: PersonalPlaylistStore,
  id: string,
  slidePosition: number,
  slideCount: number,
): PersonalPlaylistStore {
  const index = store.items.findIndex((item) => item.id === id);
  if (index < 0) return store;
  if (!Number.isInteger(slidePosition) || slidePosition < 1 || !Number.isInteger(slideCount) || slideCount < 1 || slideCount > 5000) return store;
  const position = Math.min(slidePosition, slideCount);
  const current = store.items[index];
  if (current.lastSlidePosition === position && current.slideCount === slideCount) return store;
  const items = [...store.items];
  items[index] = { ...current, lastSlidePosition: position, slideCount };
  return { ...store, items };
}

export function stepPersonalPlaylistId(store: PersonalPlaylistStore, fromId: string | null, direction: -1 | 1): string | null {
  if (store.items.length === 0) return null;
  const index = fromId ? store.items.findIndex((item) => item.id === fromId) : -1;
  if (index < 0) return direction === 1 ? store.items[0].id : store.items[store.items.length - 1].id;
  const target = index + direction;
  if (target < 0 || target >= store.items.length) return null;
  return store.items[target].id;
}

export function toPersonalPlaylistView(
  store: PersonalPlaylistStore,
  isAvailable: (record: PersonalPlaylistRecord) => boolean,
): PersonalPlaylistView {
  return {
    items: store.items.map((item) => ({
      id: item.id,
      name: item.name,
      format: item.format,
      available: isAvailable(item),
      lastSlidePosition: item.lastSlidePosition,
      slideCount: item.slideCount,
    })),
    selectedId: store.selectedId,
  };
}
