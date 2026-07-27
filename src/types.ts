// types.ts | 定义 Zotero API、文库快照和界面状态的数据契约 | Codex | 2026-07-26

export interface ZoteroLibraryRef {
  type: "user" | "group";
  id: number;
  name: string;
  links?: Record<string, ZoteroLink>;
}

export interface ZoteroLink {
  href: string;
  type?: string;
  attachmentType?: string;
  attachmentSize?: number;
}

export interface ZoteroApiObject<TData, TMeta = Record<string, unknown>> {
  key: string;
  version: number;
  library: ZoteroLibraryRef;
  links: Record<string, ZoteroLink>;
  meta: TMeta;
  data: TData;
}

export interface ZoteroCollectionData {
  key: string;
  version: number;
  name: string;
  parentCollection: string | false;
  relations?: Record<string, unknown>;
}

export interface ZoteroCollectionMeta {
  numCollections?: number;
  numItems?: number;
}

export type ZoteroCollection = ZoteroApiObject<ZoteroCollectionData, ZoteroCollectionMeta>;

export interface ZoteroCreator {
  creatorType: string;
  firstName?: string;
  lastName?: string;
  name?: string;
}

export interface ZoteroTag {
  tag: string;
  type?: number;
}

export interface ZoteroItemData {
  key: string;
  version: number;
  itemType: string;
  title?: string;
  creators?: ZoteroCreator[];
  abstractNote?: string;
  date?: string;
  dateAdded?: string;
  dateModified?: string;
  publicationTitle?: string;
  journalAbbreviation?: string;
  volume?: string;
  issue?: string;
  pages?: string;
  DOI?: string;
  url?: string;
  tags?: ZoteroTag[];
  collections?: string[];
  parentItem?: string;
  contentType?: string;
  filename?: string;
  linkMode?: string;
  note?: string;
  annotationText?: string;
  annotationComment?: string;
  annotationPageLabel?: string;
  annotationType?: string;
  annotationPosition?: string;
  relations?: Record<string, unknown>;
  [key: string]: unknown;
}

export interface ZoteroItemMeta {
  creatorSummary?: string;
  parsedDate?: string;
  numChildren?: number;
}

export type ZoteroItem = ZoteroApiObject<ZoteroItemData, ZoteroItemMeta>;

export interface LibrarySnapshot {
  schemaVersion: 1;
  libraryVersion: number;
  savedAt: string;
  collections: ZoteroCollection[];
  items: ZoteroItem[];
  attachments: ZoteroItem[];
  attachmentPaths: Record<string, string>;
}

export type SortMode = "yearDesc" | "titleAsc" | "dateAddedDesc" | "dateModifiedDesc";

export interface FilterState {
  query: string;
  tags: string[];
}

export interface ResolvedAttachment {
  item: ZoteroItem;
  filePath?: string;
  externalUrl?: string;
  fileSize?: number;
  exists: boolean;
  error?: string;
}

export interface JournalMetricBadge {
  label: string;
  tone: "high" | "medium" | "low" | "neutral";
}

export interface ItemDetails {
  item: ZoteroItem;
  attachments: ResolvedAttachment[];
  notes: ZoteroItem[];
  annotations: ZoteroItem[];
  journalMetrics: JournalMetricBadge[];
  offline: boolean;
}

export interface LibraryState {
  libraryVersion: number;
  loadedAt?: string;
  connected: boolean;
  source: "none" | "cache" | "live";
  lastError?: string;
}
