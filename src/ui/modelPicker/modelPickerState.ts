import type { DiscoveredModel, ProviderOptionSelection } from "../../core/providers/types.js";
import {
  applySelectionsToDescriptors,
  reasoningEffortFromSelections,
  reconcileOptionSelections,
} from "../../core/providers/optionSelections.js";
import {
  BrowsedSection,
  CATALOG_STORAGE_KEY,
  FAVORITES_STORAGE_KEY,
  FavoriteEntry,
  getProviderMeta,
  modelPickerJumpCommandForIndex,
  modelPickerJumpIndexFromCommand,
} from "./modelPickerMeta.js";
import { buildModelPickerSearchText, providerModelKey, scoreModelPickerSearch } from "./modelPickerSearch.js";
import { shortModelName } from "./providerIcons.js";

export type ReasoningEffortLevel = "none" | "minimal" | "low" | "medium" | "high" | "xhigh" | "max" | "ultra";

export interface ModelPickerSelection {
  provider: string;
  model: string;
  options: ProviderOptionSelection[];
  reasoningEffort?: ReasoningEffortLevel;
}

export interface ModelPickerListItem {
  provider: string;
  model: DiscoveredModel;
}

export interface KeyValueStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export interface ModelPickerStateOptions {
  apiBaseUrl?: string;
  initialProvider?: string;
  initialModel?: string;
  initialOptions?: ProviderOptionSelection[];
  onChange?: (selection: ModelPickerSelection) => void;
  favoritesStorage?: KeyValueStorage;
  fetchImpl?: typeof fetch;
}

function defaultStorage(): KeyValueStorage {
  try {
    if (typeof localStorage !== "undefined") {
      return localStorage;
    }
  } catch {
    // Ignore unavailable storage (SSR / restricted iframe).
  }
  const memory = new Map<string, string>();
  return {
    getItem: (key) => memory.get(key) ?? null,
    setItem: (key, value) => {
      memory.set(key, value);
    },
  };
}

function loadCachedCatalog(storage: KeyValueStorage): Record<string, DiscoveredModel[]> | null {
  try {
    const raw = storage.getItem(CATALOG_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
    const catalog = parsed as Record<string, unknown>;
    const entries = Object.entries(catalog);
    if (entries.length === 0) return null;
    if (!entries.every(([, models]) => Array.isArray(models))) return null;
    return catalog as Record<string, DiscoveredModel[]>;
  } catch {
    return null;
  }
}

function loadFavorites(storage: KeyValueStorage): FavoriteEntry[] {
  try {
    const raw = storage.getItem(FAVORITES_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (entry): entry is FavoriteEntry =>
        Boolean(entry) &&
        typeof entry === "object" &&
        typeof (entry as FavoriteEntry).provider === "string" &&
        typeof (entry as FavoriteEntry).model === "string",
    );
  } catch {
    return [];
  }
}

export class ModelPickerState {
  private apiBaseUrl: string;
  private selectedProvider: string;
  private selectedModel: string;
  private options: ProviderOptionSelection[] = [];
  private searchQuery = "";
  private isOpen = false;
  private modelsByProvider: Record<string, DiscoveredModel[]> = {};
  private isLoading = false;
  private listeners: Set<() => void> = new Set();
  private onChangeCallback?: (selection: ModelPickerSelection) => void;
  private fetchImpl: typeof fetch;
  private storage: KeyValueStorage;
  private favorites: FavoriteEntry[];
  private browsedSection: BrowsedSection;
  private highlightedIndex = 0;
  private jumpHintsVisible = false;

  constructor(options: ModelPickerStateOptions = {}) {
    this.apiBaseUrl = options.apiBaseUrl || "";
    this.selectedProvider = options.initialProvider || "codex";
    this.selectedModel = options.initialModel || "gpt-5.6-luna";
    this.options = options.initialOptions ?? [];
    this.onChangeCallback = options.onChange;
    this.fetchImpl = options.fetchImpl ?? fetch.bind(globalThis);
    this.storage = options.favoritesStorage ?? defaultStorage();
    this.favorites = loadFavorites(this.storage);
    this.modelsByProvider = loadCachedCatalog(this.storage) ?? {};
    this.browsedSection = this.favorites.length > 0 ? "favorites" : this.selectedProvider;
    if (Object.keys(this.modelsByProvider).length > 0) {
      this.alignSelectionToAvailableCatalog();
      this.applyModelCapabilities(this.getSelectedModelMetadata());
    }
    void this.fetchModels();
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private notify(): void {
    for (const listener of this.listeners) {
      listener();
    }
  }

  private persistFavorites(): void {
    this.storage.setItem(FAVORITES_STORAGE_KEY, JSON.stringify(this.favorites));
  }

  private emitChange(): void {
    this.onChangeCallback?.(this.getSelection());
  }

  private applyModelCapabilities(meta: DiscoveredModel | undefined): void {
    this.options = reconcileOptionSelections(meta?.optionDescriptors, this.options);
  }

  private alignSelectionToAvailableCatalog(): void {
    const providerModels = this.modelsByProvider[this.selectedProvider];
    if (providerModels && providerModels.length > 0) {
      if (!providerModels.some((model) => model.id === this.selectedModel)) {
        const preferred = providerModels.find((model) => model.isDefault) ?? providerModels[0]!;
        this.selectedModel = preferred.id;
      }
      return;
    }
    const mockModels = this.modelsByProvider.mock;
    if (mockModels && mockModels.length > 0) {
      this.selectedProvider = "mock";
      this.selectedModel = mockModels.find((model) => model.isDefault)?.id ?? mockModels[0]!.id;
    }
  }

  async fetchModels(forceRefresh = false): Promise<void> {
    const hasCatalog = Object.keys(this.modelsByProvider).length > 0;
    const showLoading = forceRefresh || !hasCatalog;
    if (showLoading) {
      this.isLoading = true;
      this.notify();
    }

    try {
      const url = `${this.apiBaseUrl}/api/models${forceRefresh ? "?refresh=true" : ""}`;
      const res = await this.fetchImpl(url);
      if (res.ok) {
        const json = (await res.json()) as { success: boolean; data: Record<string, DiscoveredModel[]> };
        if (json.success && json.data) {
          this.modelsByProvider = json.data;
          this.storage.setItem(CATALOG_STORAGE_KEY, JSON.stringify(json.data));

          const before = `${this.selectedProvider}:${this.selectedModel}`;
          this.alignSelectionToAvailableCatalog();
          const selectionChanged = `${this.selectedProvider}:${this.selectedModel}` !== before;

          if (this.browsedSection !== "favorites" && !this.modelsByProvider[this.browsedSection]) {
            this.browsedSection = this.favorites.length > 0 ? "favorites" : this.selectedProvider;
          }
          this.clampHighlight();
          this.applyModelCapabilities(this.getSelectedModelMetadata());
          if (selectionChanged) this.emitChange();
        }
      }
    } catch {
      // Offline fallback: keep the last known catalog.
    } finally {
      this.isLoading = false;
      this.notify();
    }
  }

  getSelection(): ModelPickerSelection {
    const reasoningEffort = reasoningEffortFromSelections(this.options);
    return {
      provider: this.selectedProvider,
      model: this.selectedModel,
      options: [...this.options],
      ...(reasoningEffort ? { reasoningEffort: reasoningEffort as ReasoningEffortLevel } : {}),
    };
  }

  getSelectedProvider(): string {
    return this.selectedProvider;
  }

  getSelectedModel(): string {
    return this.selectedModel;
  }

  getOptions(): ProviderOptionSelection[] {
    return [...this.options];
  }

  getResolvedDescriptors() {
    return applySelectionsToDescriptors(this.getSelectedModelMetadata()?.optionDescriptors, this.options);
  }

  getReasoningEffort(): ReasoningEffortLevel | undefined {
    const value = reasoningEffortFromSelections(this.options);
    return value as ReasoningEffortLevel | undefined;
  }

  getSearchQuery(): string {
    return this.searchQuery;
  }

  isSearching(): boolean {
    return this.searchQuery.trim().length > 0;
  }

  isMenuOpen(): boolean {
    return this.isOpen;
  }

  getLoading(): boolean {
    return this.isLoading;
  }

  getBrowsedSection(): BrowsedSection {
    return this.browsedSection;
  }

  getHighlightedIndex(): number {
    return this.highlightedIndex;
  }

  getJumpHintsVisible(): boolean {
    return this.jumpHintsVisible;
  }

  getFavorites(): FavoriteEntry[] {
    return [...this.favorites];
  }

  getProviders(): string[] {
    return Object.keys(this.modelsByProvider);
  }

  showSidebar(): boolean {
    return !this.isSearching() && this.getProviders().length > 0;
  }

  getModelsForProvider(provider: string): DiscoveredModel[] {
    return this.modelsByProvider[provider] || [];
  }

  getFlatModels(): ModelPickerListItem[] {
    const out: ModelPickerListItem[] = [];
    for (const provider of this.getProviders()) {
      for (const model of this.modelsByProvider[provider] || []) {
        out.push({ provider, model });
      }
    }
    return out;
  }

  isFavorite(provider: string, modelId: string): boolean {
    return this.favorites.some((fav) => fav.provider === provider && fav.model === modelId);
  }

  getFilteredModels(): ModelPickerListItem[] {
    const query = this.searchQuery.trim();
    const favoritesSet = new Set(this.favorites.map((fav) => providerModelKey(fav.provider, fav.model)));
    const instanceOrder = this.getProviders();

    if (query) {
      const ranked = this.getFlatModels()
        .map((item) => {
          const isFavorite = favoritesSet.has(providerModelKey(item.provider, item.model.id));
          const searchable = {
            driverKind: item.provider,
            providerDisplayName: getProviderMeta(item.provider).name,
            name: item.model.name,
            shortName: item.model.id,
            isFavorite,
          };
          return {
            item,
            score: scoreModelPickerSearch(searchable, query),
            isFavorite,
            tieBreaker: buildModelPickerSearchText(searchable),
          };
        })
        .filter((rankedItem): rankedItem is typeof rankedItem & { score: number } => rankedItem.score !== null)
        .sort((a, b) => {
          const scoreDelta = a.score - b.score;
          if (scoreDelta !== 0) return scoreDelta;
          if (a.isFavorite !== b.isFavorite) return a.isFavorite ? -1 : 1;
          return a.tieBreaker.localeCompare(b.tieBreaker);
        })
        .map((rankedItem) => rankedItem.item);
      return ranked;
    }

    let result: ModelPickerListItem[];
    if (this.browsedSection === "favorites") {
      result = this.getFlatModels().filter((item) =>
        favoritesSet.has(providerModelKey(item.provider, item.model.id)),
      );
      result.sort((a, b) => {
        const aProvider = instanceOrder.indexOf(a.provider);
        const bProvider = instanceOrder.indexOf(b.provider);
        if (aProvider !== bProvider) return aProvider - bProvider;
        return 0;
      });
      return result;
    }

    result = (this.modelsByProvider[this.browsedSection] || []).map((model) => ({
      provider: this.browsedSection,
      model,
    }));
    result.sort((a, b) => {
      const aFav = favoritesSet.has(providerModelKey(a.provider, a.model.id));
      const bFav = favoritesSet.has(providerModelKey(b.provider, b.model.id));
      if (aFav !== bFav) return aFav ? -1 : 1;
      return 0;
    });
    return result;
  }

  getSelectedModelMetadata(): DiscoveredModel | undefined {
    const list = this.modelsByProvider[this.selectedProvider] || [];
    return list.find((m) => m.id === this.selectedModel);
  }

  getTriggerLabel(): string {
    const name = this.getSelectedModelMetadata()?.name ?? this.selectedModel;
    return shortModelName(name);
  }

  private clampHighlight(): void {
    const count = this.getFilteredModels().length;
    if (count === 0) {
      this.highlightedIndex = 0;
      return;
    }
    if (this.highlightedIndex >= count) {
      this.highlightedIndex = count - 1;
    }
    if (this.highlightedIndex < 0) {
      this.highlightedIndex = 0;
    }
  }

  private highlightSelectedIfVisible(): void {
    const items = this.getFilteredModels();
    const index = items.findIndex(
      (item) => item.provider === this.selectedProvider && item.model.id === this.selectedModel,
    );
    this.highlightedIndex = index >= 0 ? index : 0;
  }

  setBrowsedSection(section: BrowsedSection): void {
    if (this.browsedSection === section) return;
    this.browsedSection = section;
    this.searchQuery = "";
    this.highlightSelectedIfVisible();
    this.notify();
  }

  /** Commits a provider + first model. Prefer setBrowsedSection for rail clicks. */
  setProvider(provider: string): void {
    this.commitSelection(provider, (this.modelsByProvider[provider] || [])[0]?.id ?? this.selectedModel);
  }

  setModel(modelId: string, provider?: string): void {
    this.commitSelection(provider ?? this.selectedProvider, modelId);
  }

  selectListItem(item: ModelPickerListItem): void {
    this.commitSelection(item.provider, item.model.id);
    this.setOpen(false);
  }

  private commitSelection(provider: string, modelId: string): void {
    this.selectedProvider = provider;
    this.selectedModel = modelId;
    this.applyModelCapabilities(this.getSelectedModelMetadata());
    this.notify();
    this.emitChange();
  }

  setCustomModel(customModelSlug: string): void {
    const trimmed = customModelSlug.trim();
    if (!trimmed) return;
    this.selectedModel = trimmed;
    this.notify();
    this.emitChange();
  }

  setOption(id: string, value: string | boolean): void {
    const descriptors = this.getSelectedModelMetadata()?.optionDescriptors;
    const merged = this.options.filter((option) => option.id !== id);
    merged.push({ id, value });
    this.options = reconcileOptionSelections(descriptors, merged);
    this.notify();
    this.emitChange();
  }

  setOptions(options: ProviderOptionSelection[]): void {
    this.options = reconcileOptionSelections(this.getSelectedModelMetadata()?.optionDescriptors, options);
    this.notify();
    this.emitChange();
  }

  setSearchQuery(query: string): void {
    this.searchQuery = query;
    this.highlightedIndex = 0;
    this.clampHighlight();
    this.notify();
  }

  toggleFavorite(provider: string, modelId: string): void {
    const index = this.favorites.findIndex((fav) => fav.provider === provider && fav.model === modelId);
    if (index >= 0) {
      this.favorites.splice(index, 1);
    } else {
      this.favorites.push({ provider, model: modelId });
    }
    this.persistFavorites();
    if (this.browsedSection === "favorites" && this.favorites.length === 0) {
      this.browsedSection = this.selectedProvider;
    }
    this.clampHighlight();
    this.notify();
  }

  moveHighlight(delta: number): void {
    const count = this.getFilteredModels().length;
    if (count === 0) return;
    this.highlightedIndex = (this.highlightedIndex + delta + count) % count;
    this.notify();
  }

  setHighlightedIndex(index: number, options?: { silent?: boolean }): void {
    this.highlightedIndex = index;
    this.clampHighlight();
    if (!options?.silent) {
      this.notify();
    }
  }

  selectHighlighted(): boolean {
    const item = this.getFilteredModels()[this.highlightedIndex];
    if (!item) return false;
    this.selectListItem(item);
    return true;
  }

  jumpToVisibleIndex(index: number): boolean {
    const item = this.getFilteredModels()[index];
    if (!item) return false;
    this.selectListItem(item);
    return true;
  }

  handlePickerKeyDown(event: {
    key: string;
    metaKey: boolean;
    ctrlKey: boolean;
    altKey: boolean;
    shiftKey: boolean;
    repeat?: boolean;
    defaultPrevented?: boolean;
  }): "handled" | "ignored" {
    if (event.defaultPrevented || event.repeat) return "ignored";
    if (!this.isOpen) return "ignored";

    const isMac = typeof navigator !== "undefined" && /mac/i.test(navigator.platform);
    const mod = isMac ? event.metaKey : event.ctrlKey;

    if (event.key === "Escape") {
      this.setOpen(false);
      return "handled";
    }

    if (event.key === "ArrowDown") {
      this.moveHighlight(1);
      return "handled";
    }
    if (event.key === "ArrowUp") {
      this.moveHighlight(-1);
      return "handled";
    }
    if (event.key === "Enter") {
      this.selectHighlighted();
      return "handled";
    }

    if (mod && !event.altKey && !event.shiftKey && /^[1-9]$/.test(event.key)) {
      const command = `modelPicker.jump.${event.key}`;
      const jumpIndex = modelPickerJumpIndexFromCommand(command);
      if (jumpIndex !== null && this.jumpToVisibleIndex(jumpIndex)) {
        return "handled";
      }
    }

    return "ignored";
  }

  setJumpHintsVisible(visible: boolean): void {
    if (this.jumpHintsVisible === visible) return;
    this.jumpHintsVisible = visible;
    this.notify();
  }

  getJumpLabel(index: number, isMac: boolean): string | null {
    if (!this.jumpHintsVisible) return null;
    if (!modelPickerJumpCommandForIndex(index)) return null;
    return `${isMac ? "⌘" : "Ctrl+"}${index + 1}`;
  }

  setOpen(open: boolean): void {
    this.isOpen = open;
    if (open) {
      this.searchQuery = "";
      this.browsedSection = this.favorites.length > 0 ? "favorites" : this.selectedProvider;
      this.highlightSelectedIfVisible();
      this.jumpHintsVisible = false;
    }
    this.notify();
  }

  toggleOpen(): void {
    this.setOpen(!this.isOpen);
  }
}
