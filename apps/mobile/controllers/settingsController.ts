import {
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type Dispatch,
  type SetStateAction,
} from "react";

import type { HealthSafetyConsentSwitchModel } from "../agent/healthSafetyConsent";
import type { ProfilePurpose } from "../agent/profileDatum";
import type { ProfileSummariesState } from "./profileSummaryController";
import type { MemorySuggestionAction } from "../agent/memorySuggestionPresentation";
import type { EditablePersonalDataProperty, PersonalDataKind } from "../agent/personalData";
import {
  createMemoryEditor,
  type MemoryEditorState,
  type MemoryEditorStorage,
} from "./memorySettingsEditor";
import {
  createMemorySuggestionPanel,
  type MemorySuggestionPanelSource,
  type MemorySuggestionPanelState,
} from "./memorySuggestionPanel";
import type {
  OpenAIReasoningEffort,
  Provider,
  ProviderConfiguration,
  ProviderDraft,
} from "../agent/providerConfiguration";
import type {
  ProviderConnectionStatus,
  ProviderStatusSeverity,
} from "../agent/providerPresentation";
import {
  policyStatusPresentation,
  type PolicyStatusPresentation,
} from "../agent/policyStatusPresentation";
import type { PolicyRuntimeStatus } from "../agent/signedPolicySelection";
import type {
  ActivityLevel,
  DietGoal,
  DietSettings,
  GkgMacroKey,
} from "../diet/model";
import { parseNonNegativeNumberInput } from "../diet/model";
import { formatBodyMetricInput, resolveBodyMetricsDraft } from "../measurements/bodyMetricsDraft";
import { buildDietPlanningModel, type DietPlanningModel } from "../diet/planningModel";
import { calculateDailyCalories } from "../diet/dailyCaloriesCalculation";
import type { DietMacroMode, NutritionValidationIssue } from "../diet/nutritionContract";
import {
  formatMeasurementIssues,
  localDateKey,
  upsertMeasurementByDate,
  type Measurement,
} from "../measurements/measurementContract";
import { normalizePersonalFood } from "../catalogs/sources";
import type { CatalogSearchAvailability, FoodCatalogEntry } from "../catalogs/types";
import type { WorkoutTemplate } from "../training/workoutTemplateOperations";
import type { NotificationSoundKey } from "../notifications/notificationSounds";
import {
  createDefaultUserPreferences,
  normalizeUserPreferences,
  type NotificationSettings,
  type UserPreferences,
} from "../storage/userPreferences";
import type { LocalStoreRuntime } from "../persistence/localStoreRuntime";
import type { AppPlatformServices } from "../platform";
import type { ScreenController } from "./types";
import { clearTraces, formatTraces, getTraces, type TraceEntry } from "../trace";
import { formatStorageUsageReport, type StorageUsageReport } from "../storage/storageUsage";

export function useUserPreferencesRuntime(input: {
  isHydrated: boolean;
  storageKey: string;
  services: AppPlatformServices;
  isRuntimeBlocked(): boolean;
}): {
  preferences: UserPreferences;
  update: Dispatch<SetStateAction<UserPreferences>>;
  replace(preferences: UserPreferences): void;
} {
  const [preferences, update] = useState<UserPreferences>(() => createDefaultUserPreferences());
  const inputRef = useRef(input);
  inputRef.current = input;

  useEffect(() => {
    if (!input.isHydrated || input.isRuntimeBlocked()) return;
    const canonical = normalizeUserPreferences(preferences).preferences;
    input.services.storage.setItem(input.storageKey, JSON.stringify(canonical)).catch(() => {});
  }, [input.isHydrated, input.services.storage, input.storageKey, preferences]);

  return useMemo(() => ({
    preferences,
    update,
    replace: (nextPreferences: UserPreferences) => update(nextPreferences),
  }), [preferences]);
}

export type ProviderModelOption = {
  id: string;
  display_name?: string | null;
  owned_by?: string | null;
};
export type ProviderModelMessage = { text: string; severity: ProviderStatusSeverity } | null;

export type ProviderSettingsModel = {
  keys: ReadonlyArray<ProviderConfiguration>;
  chatProvider: Provider | null;
  foodProvider: Provider | null;
  photoUnsupportedIds: ReadonlyArray<string>;
  healthSafetyConsent: Readonly<HealthSafetyConsentSwitchModel>;
  secureStoreAvailable: boolean;
  isWeb: boolean;
  chatDropdownOpen: boolean;
  foodDropdownOpen: boolean;
  drafts: Readonly<Partial<Record<Provider, ProviderDraft>>>;
  keyVisibility: Readonly<Record<Provider, boolean>>;
  connectionStatus: Readonly<Record<Provider, ProviderConnectionStatus>>;
  saveLoading: Readonly<Record<Provider, boolean>>;
  anthropic: {
    dropdownOpen: boolean;
    filter: string;
    loading: boolean;
    message: ProviderModelMessage;
    options: ReadonlyArray<ProviderModelOption>;
  };
  openai: {
    dropdownOpen: boolean;
    filter: string;
    loading: boolean;
    message: ProviderModelMessage;
    options: ReadonlyArray<ProviderModelOption>;
    selectedEffort: OpenAIReasoningEffort | null;
    supportedEfforts: ReadonlyArray<OpenAIReasoningEffort>;
    normalizedModel: string;
  };
  google: {
    dropdownOpen: boolean;
    filter: string;
    loading: boolean;
    message: ProviderModelMessage;
    options: ReadonlyArray<ProviderModelOption>;
  };
  custom: {
    loading: boolean;
    testing: boolean;
    message: ProviderModelMessage;
    options: ReadonlyArray<ProviderModelOption>;
    photoUnsupported: boolean;
    focusModelRequest: number;
  };
};

export type ProviderSettingsActions = {
  updateHealthSafetyConsent(enabled: boolean): void;
  selectChatProvider(provider: Provider): void;
  selectFoodProvider(provider: Provider): void;
  setChatDropdownOpen(open: boolean): void;
  setFoodDropdownOpen(open: boolean): void;
  updateDraft(provider: Provider, patch: Partial<ProviderDraft>): void;
  toggleKeyVisibility(provider: Provider): void;
  save(provider: Provider): void;
  openDelete(provider: Provider): void;
  toggleAnthropicDropdown(): void;
  toggleOpenAIDropdown(): void;
  toggleGoogleDropdown(): void;
  setAnthropicFilter(value: string): void;
  setOpenAIFilter(value: string): void;
  setGoogleFilter(value: string): void;
  setAnthropicMessage(message: NonNullable<ProviderModelMessage>): void;
  setOpenAIMessage(message: NonNullable<ProviderModelMessage>): void;
  setGoogleMessage(message: NonNullable<ProviderModelMessage>): void;
  loadAnthropicModels(apiKey: string, workspaceId?: string): void;
  loadOpenAIModels(apiKey: string): void;
  loadGoogleModels(apiKey: string): void;
  selectAnthropicModel(id: string): void;
  selectOpenAIModel(id: string): void;
  selectGoogleModel(id: string): void;
  loadCustomModels(): void;
  testCustomModel(): void;
  selectCustomModel(id: string): void;
};

export type ProviderSettingsControllerInput = ProviderSettingsModel & ProviderSettingsActions;

export function useProviderSettingsController(
  input: ProviderSettingsControllerInput,
): ScreenController<
  ProviderSettingsModel,
  ProviderSettingsActions,
  "chat-provider-dropdown" | "food-provider-dropdown" | "anthropic-model-dropdown" | "openai-model-dropdown" | "google-model-dropdown"
> {
  const inputRef = useRef(input);
  inputRef.current = input;
  const model = useMemo<ProviderSettingsModel>(() => ({
    keys: input.keys,
    chatProvider: input.chatProvider,
    foodProvider: input.foodProvider,
    photoUnsupportedIds: input.photoUnsupportedIds,
    healthSafetyConsent: input.healthSafetyConsent,
    secureStoreAvailable: input.secureStoreAvailable,
    isWeb: input.isWeb,
    chatDropdownOpen: input.chatDropdownOpen,
    foodDropdownOpen: input.foodDropdownOpen,
    drafts: input.drafts,
    keyVisibility: input.keyVisibility,
    connectionStatus: input.connectionStatus,
    saveLoading: input.saveLoading,
    anthropic: {
      dropdownOpen: input.anthropic.dropdownOpen,
      filter: input.anthropic.filter,
      loading: input.anthropic.loading,
      message: input.anthropic.message,
      options: input.anthropic.options,
    },
    openai: {
      dropdownOpen: input.openai.dropdownOpen,
      filter: input.openai.filter,
      loading: input.openai.loading,
      message: input.openai.message,
      options: input.openai.options,
      selectedEffort: input.openai.selectedEffort,
      supportedEfforts: input.openai.supportedEfforts,
      normalizedModel: input.openai.normalizedModel,
    },
    google: {
      dropdownOpen: input.google.dropdownOpen,
      filter: input.google.filter,
      loading: input.google.loading,
      message: input.google.message,
      options: input.google.options,
    },
    custom: input.custom,
  }), [
    input.anthropic.dropdownOpen,
    input.anthropic.filter,
    input.anthropic.loading,
    input.anthropic.message,
    input.anthropic.options,
    input.chatDropdownOpen,
    input.chatProvider,
    input.connectionStatus,
    input.drafts,
    input.foodDropdownOpen,
    input.foodProvider,
    input.photoUnsupportedIds,
    input.google.dropdownOpen,
    input.google.filter,
    input.google.loading,
    input.google.message,
    input.google.options,
    input.custom,
    input.healthSafetyConsent,
    input.isWeb,
    input.keyVisibility,
    input.keys,
    input.openai.dropdownOpen,
    input.openai.filter,
    input.openai.loading,
    input.openai.message,
    input.openai.normalizedModel,
    input.openai.options,
    input.openai.selectedEffort,
    input.openai.supportedEfforts,
    input.saveLoading,
    input.secureStoreAvailable,
  ]);
  const actions = useMemo<ProviderSettingsActions>(() => ({
    updateHealthSafetyConsent: (enabled) => inputRef.current.updateHealthSafetyConsent(enabled),
    selectChatProvider: (provider) => inputRef.current.selectChatProvider(provider),
    selectFoodProvider: (provider) => inputRef.current.selectFoodProvider(provider),
    setChatDropdownOpen: (open) => inputRef.current.setChatDropdownOpen(open),
    setFoodDropdownOpen: (open) => inputRef.current.setFoodDropdownOpen(open),
    updateDraft: (provider, patch) => inputRef.current.updateDraft(provider, patch),
    toggleKeyVisibility: (provider) => inputRef.current.toggleKeyVisibility(provider),
    save: (provider) => inputRef.current.save(provider),
    openDelete: (provider) => inputRef.current.openDelete(provider),
    toggleAnthropicDropdown: () => inputRef.current.toggleAnthropicDropdown(),
    toggleOpenAIDropdown: () => inputRef.current.toggleOpenAIDropdown(),
    toggleGoogleDropdown: () => inputRef.current.toggleGoogleDropdown(),
    setAnthropicFilter: (value) => inputRef.current.setAnthropicFilter(value),
    setOpenAIFilter: (value) => inputRef.current.setOpenAIFilter(value),
    setGoogleFilter: (value) => inputRef.current.setGoogleFilter(value),
    setAnthropicMessage: (message) => inputRef.current.setAnthropicMessage(message),
    setOpenAIMessage: (message) => inputRef.current.setOpenAIMessage(message),
    setGoogleMessage: (message) => inputRef.current.setGoogleMessage(message),
    loadAnthropicModels: (apiKey, workspaceId) => inputRef.current.loadAnthropicModels(apiKey, workspaceId),
    loadOpenAIModels: (apiKey) => inputRef.current.loadOpenAIModels(apiKey),
    loadGoogleModels: (apiKey) => inputRef.current.loadGoogleModels(apiKey),
    selectAnthropicModel: (id) => inputRef.current.selectAnthropicModel(id),
    selectOpenAIModel: (id) => inputRef.current.selectOpenAIModel(id),
    selectGoogleModel: (id) => inputRef.current.selectGoogleModel(id),
    loadCustomModels: () => inputRef.current.loadCustomModels(),
    testCustomModel: () => inputRef.current.testCustomModel(),
    selectCustomModel: (id) => inputRef.current.selectCustomModel(id),
  }), []);
  const back = useMemo(() => ({
    layers: {
      "chat-provider-dropdown": input.chatDropdownOpen,
      "food-provider-dropdown": input.foodDropdownOpen,
      "anthropic-model-dropdown": input.anthropic.dropdownOpen,
      "openai-model-dropdown": input.openai.dropdownOpen,
      "google-model-dropdown": input.google.dropdownOpen,
    },
    handlers: {
      "chat-provider-dropdown": () => { inputRef.current.setChatDropdownOpen(false); return true; },
      "food-provider-dropdown": () => { inputRef.current.setFoodDropdownOpen(false); return true; },
      "anthropic-model-dropdown": () => { inputRef.current.toggleAnthropicDropdown(); return true; },
      "openai-model-dropdown": () => { inputRef.current.toggleOpenAIDropdown(); return true; },
      "google-model-dropdown": () => { inputRef.current.toggleGoogleDropdown(); return true; },
    },
  }), [
    input.anthropic.dropdownOpen,
    input.chatDropdownOpen,
    input.foodDropdownOpen,
    input.google.dropdownOpen,
    input.openai.dropdownOpen,
  ]);
  return useMemo(() => ({ model, actions, back }), [actions, back, model]);
}

export type SettingsTabKey =
  | "diet"
  | "provider"
  | "memory"
  | "training"
  | "foods"
  | "products"
  | "personalFoods"
  | "measures"
  | "preferences"
  | "notifications"
  | "data"
  | "traces";

export const SETTINGS_TAB_OPTIONS: ReadonlyArray<{
  key: SettingsTabKey;
  label: string;
}> = [
  { key: "diet", label: "Dieta" },
  { key: "provider", label: "Proveedor IA" },
  { key: "memory", label: "Memoria" },
  { key: "training", label: "Entreno" },
  { key: "foods", label: "Alimentos" },
  { key: "products", label: "Productos comerciales" },
  { key: "personalFoods", label: "Alimentos personales" },
  { key: "measures", label: "Medidas" },
  { key: "preferences", label: "Preferencias" },
  { key: "notifications", label: "Notificaciones" },
  { key: "data", label: "Datos" },
  { key: "traces", label: "Trazas" },
];

export type SettingsTabsModel = {
  activeTab: SettingsTabKey;
};

export type SettingsTabsActions = {
  selectTab(tab: SettingsTabKey): void;
};

export type SettingsTabsControllerInput = {
  activeTab: SettingsTabKey;
  selectTab(tab: SettingsTabKey): void;
};

export function useSettingsTabsController(
  input: SettingsTabsControllerInput,
): ScreenController<SettingsTabsModel, SettingsTabsActions> {
  const inputRef = useRef(input);
  inputRef.current = input;

  const model = useMemo<SettingsTabsModel>(
    () => ({ activeTab: input.activeTab }),
    [input.activeTab],
  );
  const actions = useMemo<SettingsTabsActions>(
    () => ({ selectTab: (tab) => inputRef.current.selectTab(tab) }),
    [],
  );
  const back = useMemo(() => ({ layers: {}, handlers: {} }), []);

  return useMemo(() => ({ model, actions, back }), [actions, back, model]);
}

export type PersonalFoodsSettingsModel = {
  foods: ReadonlyArray<FoodCatalogEntry>;
  filteredFoods: ReadonlyArray<FoodCatalogEntry>;
  search: string;
  formVisible: boolean;
  draft: Readonly<Partial<FoodCatalogEntry>>;
  editingFoodId: string | null;
  assistantVisible: boolean;
  selectedFood: Readonly<FoodCatalogEntry> | null;
};

export type PersonalFoodsSettingsActions = {
  openForm(): void;
  openAssistant(): void;
  closeAssistant(): void;
  addFromAssistant(result: Record<string, unknown>): void;
  closeForm(): void;
  updateDraft(field: keyof FoodCatalogEntry, value: string): void;
  saveDraft(): void;
  setSearch(value: string): void;
  selectFood(food: FoodCatalogEntry): void;
  closeDetail(): void;
  editSelectedFood(): void;
  deleteSelectedFood(): void;
  closeAll(): void;
};

export type PersonalFoodsSettingsControllerInput = {
  foods: ReadonlyArray<FoodCatalogEntry>;
  updateFoods(updater: (previous: FoodCatalogEntry[]) => FoodCatalogEntry[]): void;
  createFoodId(): string;
};

export function usePersonalFoodsSettingsController(
  input: PersonalFoodsSettingsControllerInput,
): ScreenController<
  PersonalFoodsSettingsModel,
  PersonalFoodsSettingsActions,
  "personal-food-ai-chat" | "personal-food-form" | "settings-personal-food-detail"
> {
  const inputRef = useRef(input);
  inputRef.current = input;
  const [search, setSearch] = useState("");
  const [formVisible, setFormVisible] = useState(false);
  const [draft, setDraft] = useState<Partial<FoodCatalogEntry>>({});
  const [editingFoodId, setEditingFoodId] = useState<string | null>(null);
  const [assistantVisible, setAssistantVisible] = useState(false);
  const [selectedFood, setSelectedFood] = useState<FoodCatalogEntry | null>(null);
  const selectedFoodRef = useRef(selectedFood);
  selectedFoodRef.current = selectedFood;
  const draftRef = useRef(draft);
  draftRef.current = draft;
  const editingFoodIdRef = useRef(editingFoodId);
  editingFoodIdRef.current = editingFoodId;

  const filteredFoods = useMemo(() => {
    if (!search) return input.foods;
    const normalizedSearch = search.toLowerCase();
    return input.foods.filter((food) => (
      food.name.toLowerCase().includes(normalizedSearch)
      || food.category.toLowerCase().includes(normalizedSearch)
    ));
  }, [input.foods, search]);

  const actions = useMemo<PersonalFoodsSettingsActions>(() => ({
    openForm: () => {
      setDraft({});
      setEditingFoodId(null);
      setFormVisible(true);
      setSelectedFood(null);
      setAssistantVisible(false);
    },
    openAssistant: () => {
      setAssistantVisible(true);
      setFormVisible(false);
      setSelectedFood(null);
    },
    closeAssistant: () => setAssistantVisible(false),
    addFromAssistant: (result) => {
      const entry = normalizePersonalFood({
        id: inputRef.current.createFoodId(),
        name: String(result.name ?? ""),
        category: String(result.category ?? "otro"),
        calories_per_100g: Number(result.calories_per_100g) || 0,
        protein_per_100g: Number(result.protein_per_100g) || 0,
        carbs_per_100g: Number(result.carbs_per_100g) || 0,
        fat_per_100g: Number(result.fat_per_100g) || 0,
        fiber_per_100g: Number(result.fiber_per_100g) || 0,
        serving_size_g: Number(result.serving_size_g) || 100,
        serving_description: String(result.serving_description ?? ""),
      });
      inputRef.current.updateFoods((previous) => [...previous, entry]);
      setAssistantVisible(false);
    },
    closeForm: () => setFormVisible(false),
    updateDraft: (field, value) => setDraft((previous) => ({ ...previous, [field]: value })),
    saveDraft: () => {
      const currentDraft = draftRef.current;
      if (!currentDraft.name?.trim()) return;
      const currentEditingId = editingFoodIdRef.current;
      const entry = normalizePersonalFood({
        id: currentEditingId ?? inputRef.current.createFoodId(),
        name: currentDraft.name.trim(),
        category: currentDraft.category?.trim() ?? "otro",
        calories_per_100g: Number(currentDraft.calories_per_100g) || 0,
        protein_per_100g: Number(currentDraft.protein_per_100g) || 0,
        carbs_per_100g: Number(currentDraft.carbs_per_100g) || 0,
        fat_per_100g: Number(currentDraft.fat_per_100g) || 0,
        fiber_per_100g: Number(currentDraft.fiber_per_100g) || 0,
        serving_size_g: Number(currentDraft.serving_size_g) || 100,
        serving_description: currentDraft.serving_description?.trim() ?? "",
      });
      inputRef.current.updateFoods((previous) => currentEditingId
        ? previous.map((food) => (food.id === currentEditingId ? entry : food))
        : [...previous, entry]);
      setFormVisible(false);
      setDraft({});
      setEditingFoodId(null);
    },
    setSearch,
    selectFood: (food) => {
      setSelectedFood(food);
      setFormVisible(false);
    },
    closeDetail: () => setSelectedFood(null),
    editSelectedFood: () => {
      const food = selectedFoodRef.current;
      if (!food) return;
      setDraft({
        name: food.name,
        category: food.category,
        calories_per_100g: food.calories_per_100g,
        protein_per_100g: food.protein_per_100g,
        carbs_per_100g: food.carbs_per_100g,
        fat_per_100g: food.fat_per_100g,
        fiber_per_100g: food.fiber_per_100g,
        serving_size_g: food.serving_size_g,
        serving_description: food.serving_description,
      });
      setEditingFoodId(food.id);
      setFormVisible(true);
      setSelectedFood(null);
    },
    deleteSelectedFood: () => {
      const food = selectedFoodRef.current;
      if (!food) return;
      inputRef.current.updateFoods((previous) => previous.filter((entry) => entry.id !== food.id));
      setSelectedFood(null);
    },
    closeAll: () => {
      setSelectedFood(null);
      setFormVisible(false);
      setAssistantVisible(false);
    },
  }), []);
  const model = useMemo<PersonalFoodsSettingsModel>(() => ({
    foods: input.foods,
    filteredFoods,
    search,
    formVisible,
    draft,
    editingFoodId,
    assistantVisible,
    selectedFood,
  }), [
    assistantVisible,
    draft,
    editingFoodId,
    filteredFoods,
    formVisible,
    input.foods,
    search,
    selectedFood,
  ]);
  const back = useMemo(() => ({
    layers: {
      "personal-food-ai-chat": assistantVisible,
      "personal-food-form": formVisible,
      "settings-personal-food-detail": selectedFood !== null,
    },
    handlers: {
      "personal-food-ai-chat": () => { setAssistantVisible(false); return true; },
      "personal-food-form": () => { setFormVisible(false); return true; },
      "settings-personal-food-detail": () => { setSelectedFood(null); return true; },
    },
  }), [assistantVisible, formVisible, selectedFood]);
  return useMemo(() => ({ model, actions, back }), [actions, back, model]);
}

export type TraceSettingsModel = {
  storageReport: StorageUsageReport | null;
  storageLoading: boolean;
  storageError: string | null;
  storageCopied: boolean;
  traces: ReadonlyArray<TraceEntry>;
  displayText: string;
  loading: boolean;
  copied: boolean;
  policyBusy: boolean;
  policyResult: string | null;
  policyStatus: PolicyRuntimeStatus | null;
  policyPresentation: PolicyStatusPresentation | null;
  defaultPolicyCandidate: string;
  monospaceFontFamily: string;
};

export type TraceSettingsActions = {
  measureStorage(): void;
  copyStorageReport(): void;
  copy(): void;
  clear(): void;
  reload(): void;
  refreshPolicy(): void;
};

export type TraceSettingsControllerInput = {
  measureStorage(): Promise<StorageUsageReport>;
  active: boolean;
  policyBusy: boolean;
  policyResult: string | null;
  policyStatus: PolicyRuntimeStatus | null;
  defaultPolicyCandidate: string;
  monospaceFontFamily: string;
  copyText(value: string): Promise<void>;
  refreshPolicy(): void;
};

export function useTraceSettingsController(
  input: TraceSettingsControllerInput,
): ScreenController<TraceSettingsModel, TraceSettingsActions> {
  const inputRef = useRef(input);
  inputRef.current = input;
  const [traces, setTraces] = useState<TraceEntry[]>([]);
  const tracesRef = useRef(traces);
  tracesRef.current = traces;
  const [loading, setLoading] = useState(true);
  const [copied, setCopied] = useState(false);
  const [storageReport, setStorageReport] = useState<StorageUsageReport | null>(null);
  const storageReportRef = useRef(storageReport);
  storageReportRef.current = storageReport;
  const storageBusyRef = useRef(false);
  const [storageLoading, setStorageLoading] = useState(false);
  const [storageError, setStorageError] = useState<string | null>(null);
  const [storageCopied, setStorageCopied] = useState(false);
  const actions = useMemo<TraceSettingsActions>(() => ({
    measureStorage: () => {
      if (storageBusyRef.current) return;
      storageBusyRef.current = true;
      setStorageLoading(true);
      setStorageError(null);
      setStorageReport(null);
      setStorageCopied(false);
      void inputRef.current.measureStorage().then(setStorageReport).catch(() => {
        setStorageError("No se pudo medir el almacenamiento. Puedes volver a intentarlo.");
      }).finally(() => {
        storageBusyRef.current = false;
        setStorageLoading(false);
      });
    },
    copyStorageReport: () => {
      const report = storageReportRef.current;
      if (!report || storageBusyRef.current) return;
      void inputRef.current.copyText(formatStorageUsageReport(report)).then(() => {
        setStorageCopied(true);
      }).catch(() => setStorageError("No se pudo copiar el informe."));
    },
    copy: () => {
      void (async () => {
        try {
          await inputRef.current.copyText(formatTraces(tracesRef.current));
          setCopied(true);
          setTimeout(() => setCopied(false), 2000);
        } catch {
          // Las trazas son diagnósticas; un fallo al copiar no afecta a la app.
        }
      })();
    },
    clear: () => {
      void (async () => {
        await clearTraces();
        setTraces([]);
      })();
    },
    reload: () => {
      void (async () => {
        setLoading(true);
        try {
          setTraces(await getTraces());
        } catch {
          // Las trazas son diagnósticas; un fallo de lectura se degrada en silencio.
        } finally {
          setLoading(false);
        }
      })();
    },
    refreshPolicy: () => inputRef.current.refreshPolicy(),
  }), []);
  useEffect(() => {
    if (input.active) actions.reload();
  }, [actions, input.active]);
  const model = useMemo<TraceSettingsModel>(() => ({
    storageReport,
    storageLoading,
    storageError,
    storageCopied,
    traces,
    displayText: input.active ? formatTraces(traces) : "",
    loading,
    copied,
    policyBusy: input.policyBusy,
    policyResult: input.policyResult,
    policyStatus: input.policyStatus,
    policyPresentation: input.policyStatus ? policyStatusPresentation(input.policyStatus) : null,
    defaultPolicyCandidate: input.defaultPolicyCandidate,
    monospaceFontFamily: input.monospaceFontFamily,
  }), [
    copied,
    input.active,
    input.defaultPolicyCandidate,
    input.monospaceFontFamily,
    input.policyBusy,
    input.policyResult,
    input.policyStatus,
    loading,
    traces,
    storageReport,
    storageLoading,
    storageError,
    storageCopied,
  ]);
  const back = useMemo(() => ({ layers: {}, handlers: {} }), []);
  return useMemo(() => ({ model, actions, back }), [actions, back, model]);
}

export type AlarmPunctuality = {
  status: "unknown" | "ontime" | "late";
  badge: string;
  detail: string;
};

export type NotificationSettingsModel = {
  isAndroid: boolean;
  alarmPunctuality: AlarmPunctuality;
  showBatteryGuidance: boolean;
  batteryGuidance: { brand: string; path: string } | null;
  permissionGranted: boolean | null;
  restChannelImportance: number | null;
  settings: NotificationSettings;
  soundOptions: ReadonlyArray<{ key: NotificationSoundKey; label: string }>;
};

export type NotificationSettingsActions = {
  openExactAlarmSettings(): void;
  openApplicationSettings(): void;
  toggleEnabled(): void;
  toggleSound(): void;
  toggleVibration(): void;
  selectSound(sound: NotificationSoundKey): void;
};

export type NotificationSettingsControllerInput = NotificationSettingsModel & NotificationSettingsActions;

export function useNotificationSettingsController(
  input: NotificationSettingsControllerInput,
): ScreenController<NotificationSettingsModel, NotificationSettingsActions> {
  const inputRef = useRef(input);
  inputRef.current = input;
  const model = useMemo<NotificationSettingsModel>(() => ({
    isAndroid: input.isAndroid,
    alarmPunctuality: input.alarmPunctuality,
    showBatteryGuidance: input.showBatteryGuidance,
    batteryGuidance: input.batteryGuidance,
    permissionGranted: input.permissionGranted,
    restChannelImportance: input.restChannelImportance,
    settings: input.settings,
    soundOptions: input.soundOptions,
  }), [
    input.alarmPunctuality,
    input.batteryGuidance,
    input.isAndroid,
    input.permissionGranted,
    input.restChannelImportance,
    input.settings,
    input.showBatteryGuidance,
    input.soundOptions,
  ]);
  const actions = useMemo<NotificationSettingsActions>(() => ({
    openExactAlarmSettings: () => inputRef.current.openExactAlarmSettings(),
    openApplicationSettings: () => inputRef.current.openApplicationSettings(),
    toggleEnabled: () => inputRef.current.toggleEnabled(),
    toggleSound: () => inputRef.current.toggleSound(),
    toggleVibration: () => inputRef.current.toggleVibration(),
    selectSound: (sound) => inputRef.current.selectSound(sound),
  }), []);
  const back = useMemo(() => ({ layers: {}, handlers: {} }), []);
  return useMemo(() => ({ model, actions, back }), [actions, back, model]);
}

export type DataDeletionScope = "activity" | "all-personal";

export type DataSettingsModel = {
  lastBackupLabel: string;
  backupBusy: "export" | "import" | null;
  backupResult: {
    status: "ok" | "warning" | "error";
    message: string;
    details: ReadonlyArray<string>;
    remainingDetailCount: number;
  } | null;
  deletionReport: {
    status: "complete" | "incomplete";
    scope: DataDeletionScope;
    failures: ReadonlyArray<{ id: string; label: string; message: string }>;
  } | null;
  deletionBusy: boolean;
  deletionBlocked: boolean;
};

export type DataSettingsActions = {
  exportBackup(): void;
  importBackup(): void;
  openBackupPolicy(): void;
  retryDeletion(scope: DataDeletionScope): void;
  openDeletion(scope: DataDeletionScope): void;
  openDeletionPolicy(): void;
};

export type DataSettingsControllerInput = DataSettingsModel & DataSettingsActions;

export function useDataSettingsController(
  input: DataSettingsControllerInput,
): ScreenController<DataSettingsModel, DataSettingsActions> {
  const inputRef = useRef(input);
  inputRef.current = input;
  const model = useMemo<DataSettingsModel>(() => ({
    lastBackupLabel: input.lastBackupLabel,
    backupBusy: input.backupBusy,
    backupResult: input.backupResult,
    deletionReport: input.deletionReport,
    deletionBusy: input.deletionBusy,
    deletionBlocked: input.deletionBlocked,
  }), [
    input.backupBusy,
    input.backupResult,
    input.deletionBlocked,
    input.deletionBusy,
    input.deletionReport,
    input.lastBackupLabel,
  ]);
  const actions = useMemo<DataSettingsActions>(() => ({
    exportBackup: () => inputRef.current.exportBackup(),
    importBackup: () => inputRef.current.importBackup(),
    openBackupPolicy: () => inputRef.current.openBackupPolicy(),
    retryDeletion: (scope) => inputRef.current.retryDeletion(scope),
    openDeletion: (scope) => inputRef.current.openDeletion(scope),
    openDeletionPolicy: () => inputRef.current.openDeletionPolicy(),
  }), []);
  const back = useMemo(() => ({ layers: {}, handlers: {} }), []);
  return useMemo(() => ({ model, actions, back }), [actions, back, model]);
}

export type { MemorySuggestionPanelSource } from "./memorySuggestionPanel";

export {
  MEMORY_KIND_OPTIONS,
  civilDateFromLocalDate,
  formatMemoryCivilDate,
  memoryKindHint,
  memoryPastValueText,
  memoryProvenanceText,
  memorySourceText,
} from "./memoryFieldPresentation";

export type MemorySettingsModel = MemoryEditorState & {
  suggestions: MemorySuggestionPanelState;
  memoryReviewEnabled: boolean;
  profile: ProfileSummariesState;
};

export type MemorySettingsActions = {
  editField(id: string, property: EditablePersonalDataProperty, value: string): void;
  commitField(id: string): void;
  keepDraft(id: string): void;
  discardDraft(id: string): void;
  deleteField(id: string): void;
  setKind(id: string, kind: PersonalDataKind): void;
  /** AAAA-MM-DD; vacía la quita. */
  setOccurredOn(id: string, occurredOn: string): void;
  forgetPastValue(id: string, index: number): void;
  changeNewField(property: EditablePersonalDataProperty, value: string): void;
  addField(): void;
  clearAll(): void;
  retryRead(): void;
  resolveDamage(action: "recover" | "discard"): void;
  /** Pide la contraseña con la que cifrar el archivo. */
  exportOriginal(): void;
  deleteOriginal(): void;
  setMemoryReviewEnabled(enabled: boolean): void;
  resolveSuggestion(id: string, action: MemorySuggestionAction): void;
  undoSuggestion(entryId: string): void;
  dismissSuggestionNotice(): void;
  confirmProfile(purpose: ProfilePurpose): void;
  /** Abre el chat con el mensaje escrito, sin enviarlo. */
  reviewProfile(purpose: ProfilePurpose): void;
  forgetProfile(purpose: ProfilePurpose): void;
};

export function useMemorySettingsRuntime(input: {
  active: boolean;
  storage: MemoryEditorStorage & { subscribe(listener: () => void): () => void };
  /** Tiene que ser siempre el mismo objeto. */
  suggestions: MemorySuggestionPanelSource;
  memoryReviewEnabled: boolean;
  setMemoryReviewEnabled(enabled: boolean): void;
  profile: ProfileSummariesState;
  confirmProfile(purpose: ProfilePurpose): void;
  reviewProfile(purpose: ProfilePurpose): void;
  forgetProfile(purpose: ProfilePurpose): void;
  confirmClear(onConfirm: () => void): void;
  exportOriginal(): void;
}): {
  controller: ScreenController<MemorySettingsModel, MemorySettingsActions>;
  invalidate(): void;
} {
  const { active, storage, suggestions, memoryReviewEnabled, profile } = input;
  const profileActionsRef = useRef(input);
  profileActionsRef.current = input;
  const exportOriginalRef = useRef(input.exportOriginal);
  exportOriginalRef.current = input.exportOriginal;
  const confirmClearRef = useRef(input.confirmClear);
  confirmClearRef.current = input.confirmClear;
  const setMemoryReviewEnabledRef = useRef(input.setMemoryReviewEnabled);
  setMemoryReviewEnabledRef.current = input.setMemoryReviewEnabled;
  const editor = useMemo(() => createMemoryEditor(storage), [storage]);
  const editorModel = useSyncExternalStore(editor.subscribe, editor.getState, editor.getState);
  const panel = useMemo(() => createMemorySuggestionPanel(suggestions), [suggestions]);
  const panelModel = useSyncExternalStore(panel.subscribe, panel.getState, panel.getState);
  const model = useMemo<MemorySettingsModel>(
    () => ({ ...editorModel, suggestions: panelModel, memoryReviewEnabled, profile }),
    [editorModel, memoryReviewEnabled, panelModel, profile],
  );

  useEffect(() => storage.subscribe(() => { void editor.refresh(); }), [editor, storage]);

  useEffect(() => {
    if (!active) return;
    void editor.refresh();
    // Al salir de la pestaña el campo con foco puede no llegar a perderlo.
    return () => { void editor.commitAll(); };
  }, [active, editor]);

  // Solo con la pestaña abierta: leerlas caduca las que ya no valen.
  useEffect(() => {
    if (!active) return;
    void panel.refresh();
    const stop = suggestions.subscribe(() => { void panel.refresh(); });
    return () => {
      stop();
      panel.clearNotice();
    };
  }, [active, panel, suggestions]);

  const actions = useMemo<MemorySettingsActions>(() => ({
    editField: editor.editField,
    commitField: (id) => { void editor.commitField(id); },
    keepDraft: (id) => { void editor.keepDraft(id); },
    discardDraft: editor.discardDraft,
    deleteField: (id) => { void editor.deleteField(id); },
    setKind: (id, kind) => { void editor.setKind(id, kind); },
    setOccurredOn: (id, occurredOn) => { void editor.setOccurredOn(id, occurredOn); },
    forgetPastValue: (id, index) => { void editor.forgetPastValue(id, index); },
    changeNewField: editor.changeNewField,
    addField: () => { void editor.addField(); },
    clearAll: () => confirmClearRef.current(() => { void editor.clearAll(); }),
    retryRead: () => { void editor.retry(); },
    resolveDamage: (action) => { void editor.resolveDamage(action); },
    exportOriginal: () => exportOriginalRef.current(),
    deleteOriginal: () => { void editor.deleteOriginal(); },
    setMemoryReviewEnabled: (enabled) => setMemoryReviewEnabledRef.current(enabled),
    resolveSuggestion: (id, action) => { void panel.resolve(id, action); },
    undoSuggestion: (entryId) => { void panel.undo(entryId); },
    dismissSuggestionNotice: panel.clearNotice,
    confirmProfile: (purpose) => profileActionsRef.current.confirmProfile(purpose),
    reviewProfile: (purpose) => profileActionsRef.current.reviewProfile(purpose),
    forgetProfile: (purpose) => profileActionsRef.current.forgetProfile(purpose),
  }), [editor, panel]);
  const back = useMemo(() => ({ layers: {}, handlers: {} }), []);
  const controller = useMemo(() => ({ model, actions, back }), [actions, back, model]);

  return useMemo(() => ({
    controller,
    invalidate: () => {
      editor.reset();
      void editor.refresh();
    },
  }), [controller, editor]);
}

export type DietSettingsModel = {
  draft: DietSettings;
  issues: ReadonlyMap<string, NutritionValidationIssue>;
  weightInput: string;
  heightInput: string;
  weightIssue: string | null;
  heightIssue: string | null;
  birthDatePickerVisible: boolean;
  isWeb: boolean;
  isIos: boolean;
  proteinMaxGramsPerKgHint: number | null;
  carbsMaxGramsPerKgHint: number | null;
  fatMaxGramsPerKgHint: number | null;
  configuredMacroCaloriesTotal: number;
  configuredMacroCaloriesExcess: number;
  configuredMacroCaloriesRemaining: number;
  draftProteinTargetGrams: number;
  draftCarbsTargetGrams: number;
  draftFatTargetGrams: number;
  dirty: boolean;
  saveResult: string | null;
  // Aviso del botón Calcular. Vive en la pestaña Dieta: nunca en el banner
  // global de la app, que sobrevivía al cambio de pestaña.
  calculationIssue: string | null;
};

export type DietSettingsActions = {
  changeSex(value: "male" | "female"): void;
  changeWeight(value: string): void;
  changeHeight(value: string): void;
  changeBirthDate(value: string): void;
  showBirthDatePicker(): void;
  closeBirthDatePicker(): void;
  selectBirthDate(value: Date): void;
  changeGoal(value: DietGoal): void;
  changeActivityLevel(value: ActivityLevel): void;
  changeDailyCalories(value: string): void;
  calculateDailyCalories(): void;
  changeMacroMode(value: DietMacroMode): void;
  changeManualMacroCalories(macro: GkgMacroKey, value: string): void;
  changeMacroGramsPerKg(macro: GkgMacroKey, value: string): void;
  save(): void;
};

export type DietSettingsControllerInput = DietSettingsModel & DietSettingsActions;

export function useDietSettingsController(
  input: DietSettingsControllerInput,
): ScreenController<DietSettingsModel, DietSettingsActions, "birth-date-picker"> {
  const inputRef = useRef(input);
  inputRef.current = input;
  const model = useMemo<DietSettingsModel>(() => ({
    draft: input.draft,
    issues: input.issues,
    weightInput: input.weightInput,
    heightInput: input.heightInput,
    weightIssue: input.weightIssue,
    heightIssue: input.heightIssue,
    birthDatePickerVisible: input.birthDatePickerVisible,
    isWeb: input.isWeb,
    isIos: input.isIos,
    proteinMaxGramsPerKgHint: input.proteinMaxGramsPerKgHint,
    carbsMaxGramsPerKgHint: input.carbsMaxGramsPerKgHint,
    fatMaxGramsPerKgHint: input.fatMaxGramsPerKgHint,
    configuredMacroCaloriesTotal: input.configuredMacroCaloriesTotal,
    configuredMacroCaloriesExcess: input.configuredMacroCaloriesExcess,
    configuredMacroCaloriesRemaining: input.configuredMacroCaloriesRemaining,
    draftProteinTargetGrams: input.draftProteinTargetGrams,
    draftCarbsTargetGrams: input.draftCarbsTargetGrams,
    draftFatTargetGrams: input.draftFatTargetGrams,
    dirty: input.dirty,
    saveResult: input.saveResult,
    calculationIssue: input.calculationIssue,
  }), [
    input.birthDatePickerVisible,
    input.calculationIssue,
    input.carbsMaxGramsPerKgHint,
    input.configuredMacroCaloriesExcess,
    input.configuredMacroCaloriesRemaining,
    input.configuredMacroCaloriesTotal,
    input.dirty,
    input.draft,
    input.draftCarbsTargetGrams,
    input.draftFatTargetGrams,
    input.draftProteinTargetGrams,
    input.fatMaxGramsPerKgHint,
    input.heightInput,
    input.heightIssue,
    input.isWeb,
    input.isIos,
    input.issues,
    input.proteinMaxGramsPerKgHint,
    input.saveResult,
    input.weightInput,
    input.weightIssue,
  ]);
  const actions = useMemo<DietSettingsActions>(() => ({
    changeSex: (value) => inputRef.current.changeSex(value),
    changeWeight: (value) => inputRef.current.changeWeight(value),
    changeHeight: (value) => inputRef.current.changeHeight(value),
    changeBirthDate: (value) => inputRef.current.changeBirthDate(value),
    showBirthDatePicker: () => inputRef.current.showBirthDatePicker(),
    closeBirthDatePicker: () => inputRef.current.closeBirthDatePicker(),
    selectBirthDate: (value) => inputRef.current.selectBirthDate(value),
    changeGoal: (value) => inputRef.current.changeGoal(value),
    changeActivityLevel: (value) => inputRef.current.changeActivityLevel(value),
    changeDailyCalories: (value) => inputRef.current.changeDailyCalories(value),
    calculateDailyCalories: () => inputRef.current.calculateDailyCalories(),
    changeMacroMode: (value) => inputRef.current.changeMacroMode(value),
    changeManualMacroCalories: (macro, value) => inputRef.current.changeManualMacroCalories(macro, value),
    changeMacroGramsPerKg: (macro, value) => inputRef.current.changeMacroGramsPerKg(macro, value),
    save: () => inputRef.current.save(),
  }), []);
  const back = useMemo(() => ({
    layers: { "birth-date-picker": input.birthDatePickerVisible },
    handlers: {
      "birth-date-picker": () => {
        if (!inputRef.current.birthDatePickerVisible) return false;
        inputRef.current.closeBirthDatePicker();
        return true;
      },
    },
  }), [input.birthDatePickerVisible]);
  return useMemo(() => ({ model, actions, back }), [actions, back, model]);
}

export function useDietSettingsRuntime(input: {
  // Si la pestaña Dieta de Ajustes está a la vista. Al ocultarse se descarta
  // el aviso de Calcular para que no reaparezca al volver.
  active: boolean;
  localStore: LocalStoreRuntime;
  latestHeightCm: number | null;
  latestWeightKg: number | null;
  isWeb: boolean;
  isIos: boolean;
  createId(prefix: string): string;
}): {
  controller: ReturnType<typeof useDietSettingsController>;
  planning: DietPlanningModel;
} {
  const savedSettings = input.localStore.store.dietSettings;
  const [draft, setDraft] = useState<DietSettings>(() => ({
    ...savedSettings,
    manual_macro_calories: { ...savedSettings.manual_macro_calories },
  }));
  const [dirty, setDirty] = useState(false);
  const [saveResult, setSaveResult] = useState<string | null>(null);
  const [calculationIssue, setCalculationIssue] = useState<string | null>(null);
  const [birthDatePickerVisible, setBirthDatePickerVisible] = useState(false);
  // Peso y altura no forman parte de dietSettings: viven en Medidas. El plan
  // los edita como borrador y los escribe como medición de hoy al guardar.
  const [weightInput, setWeightInput] = useState(() => formatBodyMetricInput(input.latestWeightKg));
  const [heightInput, setHeightInput] = useState(() => formatBodyMetricInput(input.latestHeightCm));
  const inputRef = useRef(input);
  inputRef.current = input;

  useEffect(() => {
    if (dirty) return;
    setDraft({
      ...savedSettings,
      manual_macro_calories: { ...savedSettings.manual_macro_calories },
    });
  }, [dirty, savedSettings]);

  useEffect(() => {
    if (dirty) return;
    setWeightInput(formatBodyMetricInput(input.latestWeightKg));
    setHeightInput(formatBodyMetricInput(input.latestHeightCm));
  }, [dirty, input.latestHeightCm, input.latestWeightKg]);

  const bodyMetrics = useMemo(
    () => resolveBodyMetricsDraft(
      { weightInput, heightInput },
      { latestWeightKg: input.latestWeightKg, latestHeightCm: input.latestHeightCm },
    ),
    [heightInput, input.latestHeightCm, input.latestWeightKg, weightInput],
  );
  const bodyMetricsRef = useRef(bodyMetrics);
  bodyMetricsRef.current = bodyMetrics;

  useEffect(() => {
    if (!input.active) setCalculationIssue(null);
  }, [input.active]);

  const planning = useMemo(
    () => buildDietPlanningModel(savedSettings, draft, bodyMetrics.weightKg),
    [bodyMetrics.weightKg, draft, savedSettings],
  );

  function update(updater: (previous: DietSettings) => DietSettings): void {
    setDraft((previous) => updater(previous));
    setDirty(true);
    setSaveResult(null);
    setCalculationIssue(null);
  }

  function changeGramsPerKg(macro: GkgMacroKey, value: string): void {
    const weight = bodyMetricsRef.current.weightKg;
    const caloriesPerGram = macro === "fat" ? 9 : 4;
    const settingKey = macro === "protein"
      ? "protein_grams_per_kg"
      : macro === "carbs"
        ? "carbs_grams_per_kg"
        : "fat_grams_per_kg";
    update((previous) => {
      const gramsPerKg = parseNonNegativeNumberInput(value) ?? 0;
      const calories = weight ? Math.round(gramsPerKg * weight * caloriesPerGram) : 0;
      return {
        ...previous,
        [settingKey]: value,
        manual_macro_calories: {
          ...previous.manual_macro_calories,
          [macro]: gramsPerKg > 0 && weight
            ? String(calories)
            : previous.manual_macro_calories[macro],
        },
      };
    });
  }

  const controller = useDietSettingsController({
    draft,
    issues: planning.issueByField,
    weightInput,
    heightInput,
    weightIssue: bodyMetrics.weightIssue,
    heightIssue: bodyMetrics.heightIssue,
    birthDatePickerVisible,
    isWeb: input.isWeb,
    isIos: input.isIos,
    proteinMaxGramsPerKgHint: planning.proteinMaxGramsPerKgHint,
    carbsMaxGramsPerKgHint: planning.carbsMaxGramsPerKgHint,
    fatMaxGramsPerKgHint: planning.fatMaxGramsPerKgHint,
    configuredMacroCaloriesTotal: planning.configuredMacroCaloriesTotal,
    configuredMacroCaloriesExcess: planning.configuredMacroCaloriesExcess,
    configuredMacroCaloriesRemaining: planning.configuredMacroCaloriesRemaining,
    draftProteinTargetGrams: planning.draftProteinTargetGrams,
    draftCarbsTargetGrams: planning.draftCarbsTargetGrams,
    draftFatTargetGrams: planning.draftFatTargetGrams,
    dirty,
    saveResult,
    calculationIssue,
    changeSex: (sex) => update((previous) => ({ ...previous, sex })),
    changeWeight: (weightKg) => {
      setWeightInput(weightKg);
      setDirty(true);
      setSaveResult(null);
      setCalculationIssue(null);
    },
    changeHeight: (heightCm) => {
      setHeightInput(heightCm);
      setDirty(true);
      setSaveResult(null);
      setCalculationIssue(null);
    },
    changeBirthDate: (birthDate) => update((previous) => ({ ...previous, birth_date: birthDate })),
    showBirthDatePicker: () => setBirthDatePickerVisible(true),
    closeBirthDatePicker: () => setBirthDatePickerVisible(false),
    selectBirthDate: (birthDate) => update((previous) => ({
      ...previous,
      birth_date: birthDate.toISOString().slice(0, 10),
    })),
    changeGoal: (goal) => update((previous) => ({ ...previous, goal })),
    changeActivityLevel: (activityLevel) => update((previous) => ({
      ...previous,
      activity_level: activityLevel,
    })),
    changeDailyCalories: (dailyCalories) => update((previous) => ({
      ...previous,
      daily_calories: dailyCalories,
    })),
    calculateDailyCalories: () => {
      const result = calculateDailyCalories({
        weightKg: bodyMetricsRef.current.weightKg,
        heightCm: bodyMetricsRef.current.heightCm,
        birthDate: draft.birth_date,
        sex: draft.sex,
        activityLevel: draft.activity_level,
        goal: draft.goal,
      });
      if (!result.ok) {
        setCalculationIssue(result.message);
        return;
      }
      update((previous) => ({
        ...previous,
        daily_calories: String(result.dailyCalories),
      }));
    },
    changeMacroMode: (mode) => update((previous) => {
      if (previous.macro_mode === mode) return previous;
      if (mode !== "manual_calories" || previous.macro_mode !== "protein_by_weight") {
        return { ...previous, macro_mode: mode };
      }
      const weight = bodyMetricsRef.current.weightKg;
      if (weight === null || !Number.isFinite(weight) || weight <= 0) {
        return { ...previous, macro_mode: mode };
      }
      const protein = parseNonNegativeNumberInput(previous.protein_grams_per_kg) ?? 0;
      const carbs = parseNonNegativeNumberInput(previous.carbs_grams_per_kg) ?? 0;
      const fat = parseNonNegativeNumberInput(previous.fat_grams_per_kg) ?? 0;
      if (protein <= 0 && carbs <= 0 && fat <= 0) return { ...previous, macro_mode: mode };
      return {
        ...previous,
        macro_mode: mode,
        manual_macro_calories: {
          protein: `${Math.max(0, Math.round(weight * protein * 4))}`,
          carbs: `${Math.max(0, Math.round(weight * carbs * 4))}`,
          fat: `${Math.max(0, Math.round(weight * fat * 9))}`,
        },
      };
    }),
    changeManualMacroCalories: (macro, value) => {
      const weight = bodyMetricsRef.current.weightKg;
      const caloriesPerGram = macro === "fat" ? 9 : 4;
      const settingKey = macro === "protein"
        ? "protein_grams_per_kg"
        : macro === "carbs"
          ? "carbs_grams_per_kg"
          : "fat_grams_per_kg";
      update((previous) => {
        const calories = parseNonNegativeNumberInput(value) ?? 0;
        const gramsPerKg = weight ? (calories / caloriesPerGram / weight).toFixed(2) : "";
        return {
          ...previous,
          manual_macro_calories: { ...previous.manual_macro_calories, [macro]: value },
          [settingKey]: calories > 0 && weight ? gramsPerKg : previous[settingKey],
        };
      });
    },
    changeMacroGramsPerKg: changeGramsPerKg,
    save: () => {
      if (planning.draftEvaluation.issues.length > 0 || bodyMetrics.hasIssues) {
        setSaveResult("Revisa los campos marcados antes de guardar el plan.");
        return;
      }
      const nextSettings = {
        ...draft,
        manual_macro_calories: { ...draft.manual_macro_calories },
      };
      // El peso y la altura van a la medición de hoy para que Home, Medidas y
      // el agente lean el mismo valor. Se valida contra el store actual antes
      // de tocar nada; el mutador repite la operación sobre el store real.
      const patch = bodyMetrics.patch;
      const hasBodyMetricsPatch = Object.keys(patch).length > 0;
      const measurementId = inputRef.current.createId("measurement");
      const today = localDateKey(new Date());
      const upsertToday = (measurements: readonly Measurement[]) =>
        upsertMeasurementByDate(measurements, { date: today, patch, createId: () => measurementId });
      if (hasBodyMetricsPatch) {
        const preview = upsertToday(inputRef.current.localStore.store.measurements);
        if (!preview.ok) {
          setSaveResult(formatMeasurementIssues(preview.issues));
          return;
        }
      }
      inputRef.current.localStore.update((previous) => {
        const result = hasBodyMetricsPatch ? upsertToday(previous.measurements) : null;
        return {
          ...previous,
          dietSettings: nextSettings,
          measurements: result?.ok ? result.measurements : previous.measurements,
        };
      });
      setDirty(false);
      setSaveResult(planning.draftEvaluation.budgetStatus === "exceeded"
        ? `Plan guardado con un exceso de ${planning.draftEvaluation.excessCalories.toFixed(0)} kcal.`
        : "Plan guardado.");
    },
  });

  return useMemo(() => ({ controller, planning }), [controller, planning]);
}

export type MeasurementsSettingsModel = {
  measurements: ReadonlyArray<Measurement>;
  duplicateDateCount: number;
};

export type MeasurementsSettingsActions = {
  addMeasurement(): void;
  editMeasurement(measurement: Measurement): void;
  deleteMeasurement(id: string): void;
};

export type MeasurementsSettingsControllerInput = MeasurementsSettingsModel & MeasurementsSettingsActions;

export function useMeasurementsSettingsController(
  input: MeasurementsSettingsControllerInput,
): ScreenController<MeasurementsSettingsModel, MeasurementsSettingsActions> {
  const inputRef = useRef(input);
  inputRef.current = input;
  const model = useMemo<MeasurementsSettingsModel>(() => ({
    measurements: input.measurements,
    duplicateDateCount: input.duplicateDateCount,
  }), [input.duplicateDateCount, input.measurements]);
  const actions = useMemo<MeasurementsSettingsActions>(() => ({
    addMeasurement: () => inputRef.current.addMeasurement(),
    editMeasurement: (measurement) => inputRef.current.editMeasurement(measurement),
    deleteMeasurement: (id) => inputRef.current.deleteMeasurement(id),
  }), []);
  const back = useMemo(() => ({ layers: {}, handlers: {} }), []);
  return useMemo(() => ({ model, actions, back }), [actions, back, model]);
}

export type TrainingSettingsModel = {
  templates: ReadonlyArray<WorkoutTemplate>;
  catalogAvailability: CatalogSearchAvailability;
  catalogSummary: string;
  localOnlyExercises: ReadonlyArray<{ name: string; muscle: string }>;
};

export type TrainingSettingsActions = {
  retryCatalog(): void;
  openCatalog(): void;
};

export type TrainingSettingsControllerInput = TrainingSettingsModel & TrainingSettingsActions;

export function useTrainingSettingsController(
  input: TrainingSettingsControllerInput,
): ScreenController<TrainingSettingsModel, TrainingSettingsActions> {
  const inputRef = useRef(input);
  inputRef.current = input;
  const model = useMemo<TrainingSettingsModel>(() => ({
    templates: input.templates,
    catalogAvailability: input.catalogAvailability,
    catalogSummary: input.catalogSummary,
    localOnlyExercises: input.localOnlyExercises,
  }), [input.catalogAvailability, input.catalogSummary, input.localOnlyExercises, input.templates]);
  const actions = useMemo<TrainingSettingsActions>(() => ({
    retryCatalog: () => inputRef.current.retryCatalog(),
    openCatalog: () => inputRef.current.openCatalog(),
  }), []);
  const back = useMemo(() => ({ layers: {}, handlers: {} }), []);
  return useMemo(() => ({ model, actions, back }), [actions, back, model]);
}

export type FoodCatalogSettingsModel = {
  foods: ReadonlyArray<FoodCatalogEntry>;
  availability: CatalogSearchAvailability;
  foodSearch: string;
  foodCategory: string;
  selectedFood: FoodCatalogEntry | null;
  productSearch: string;
  selectedProduct: FoodCatalogEntry | null;
};

export type FoodCatalogSettingsActions = {
  retry(): void;
  changeFoodSearch(value: string): void;
  changeFoodCategory(value: string): void;
  selectFood(food: FoodCatalogEntry | null): void;
  changeProductSearch(value: string): void;
  selectProduct(food: FoodCatalogEntry | null): void;
};

export type FoodCatalogSettingsControllerInput = FoodCatalogSettingsModel & FoodCatalogSettingsActions;

export function useFoodCatalogSettingsController(
  input: FoodCatalogSettingsControllerInput,
): ScreenController<
  FoodCatalogSettingsModel,
  FoodCatalogSettingsActions,
  "settings-food-detail" | "settings-product-detail"
> {
  const inputRef = useRef(input);
  inputRef.current = input;
  const model = useMemo<FoodCatalogSettingsModel>(() => ({
    foods: input.foods,
    availability: input.availability,
    foodSearch: input.foodSearch,
    foodCategory: input.foodCategory,
    selectedFood: input.selectedFood,
    productSearch: input.productSearch,
    selectedProduct: input.selectedProduct,
  }), [input.availability, input.foodCategory, input.foodSearch, input.foods, input.productSearch, input.selectedFood, input.selectedProduct]);
  const actions = useMemo<FoodCatalogSettingsActions>(() => ({
    retry: () => inputRef.current.retry(),
    changeFoodSearch: (value) => inputRef.current.changeFoodSearch(value),
    changeFoodCategory: (value) => inputRef.current.changeFoodCategory(value),
    selectFood: (food) => inputRef.current.selectFood(food),
    changeProductSearch: (value) => inputRef.current.changeProductSearch(value),
    selectProduct: (food) => inputRef.current.selectProduct(food),
  }), []);
  const back = useMemo(() => ({
    layers: {
      "settings-food-detail": input.selectedFood !== null,
      "settings-product-detail": input.selectedProduct !== null,
    },
    handlers: {
      "settings-food-detail": () => {
        if (!inputRef.current.selectedFood) return false;
        inputRef.current.selectFood(null);
        return true;
      },
      "settings-product-detail": () => {
        if (!inputRef.current.selectedProduct) return false;
        inputRef.current.selectProduct(null);
        return true;
      },
    },
  }), [input.selectedFood, input.selectedProduct]);
  return useMemo(() => ({ model, actions, back }), [actions, back, model]);
}
