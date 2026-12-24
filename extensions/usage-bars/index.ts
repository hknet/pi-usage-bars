/** Quota, balance, and spend indicators for providers supported by current Pi releases. */

import {
  DynamicBorder,
  type ExtensionAPI,
  type ExtensionContext,
  type KeybindingsManager,
  type Theme,
} from "@earendil-works/pi-coding-agent";
import { createProvider, envApiKeyAuth } from "@earendil-works/pi-ai";
import {
  Container,
  Input,
  Loader,
  Spacer,
  Text,
  type Focusable,
  type TUI,
} from "@earendil-works/pi-tui";
import {
  clampPercent,
  colorForPercent,
  detectProviderRoute,
  fetchAllUsages,
  fetchBasetenUsage,
  fetchClaudeUsageWithFallback,
  fetchCodexUsage,
  fetchDeepSeekBalance,
  fetchFireworksUsage,
  fetchKimiUsage,
  fetchMiniMaxUsage,
  fetchMistralUsage,
  fetchMoonshotBalance,
  fetchOpenCodeGoUsage,
  fetchOpenRouterUsage,
  fetchRadiusUsage,
  fetchVercelCredits,
  fetchXaiUsage,
  fetchXiaomiBalance,
  fetchXiaomiTokenPlanUsage,
  fetchZaiUsage,
  formatFinancialAmount,
  formatPercent,
  formatQuota,
  isProviderRoute,
  providerToPiProviderId,
  resolveUsageEndpoints,
  DEFAULT_RADIUS_API_ENDPOINT,
  type AccountBalance,
  type AccountSpend,
  type FetchLike,
  type ProviderKey,
  type UsageByProvider,
  type UsageCredentialSource,
  type UsageData,
  type UsageTokens,
  XAI_MANAGEMENT_PROVIDER_ID,
} from "./core";

export { XAI_MANAGEMENT_PROVIDER_ID } from "./core";

const POLL_INTERVAL_MS = 2 * 60 * 1000;
const EXTENSION_ID = "@hk_net/pi-usage-bars";
const STATUS_KEY = EXTENSION_ID;
const USAGE_UPDATE_EVENT = `${EXTENSION_ID}:update`;
const XAI_MANAGEMENT_PROVIDER_NAME = "xAI Management (pi-usage-bars)";
const PROVIDERS: readonly ProviderKey[] = [
  "codex",
  "claude",
  "zai",
  "zai-cn",
  "kimi",
  "minimax",
  "minimax-cn",
  "openrouter",
  "deepseek",
  "moonshot",
  "moonshot-cn",
  "baseten",
  "vercel",
  "fireworks",
  "xai",
  "mistral",
  "opencode-go",
  "radius",
  "xiaomi",
  "xiaomi-token-plan-cn",
  "xiaomi-token-plan-ams",
  "xiaomi-token-plan-sgp",
];

const PROVIDER_LABELS: Record<ProviderKey, string> = {
  codex: "Codex",
  claude: "Claude",
  zai: "ZAI Coding Plan (Global)",
  "zai-cn": "ZAI Coding Plan (China)",
  kimi: "Kimi For Coding",
  minimax: "MiniMax Coding Plan (Global)",
  "minimax-cn": "MiniMax Coding Plan (China)",
  openrouter: "OpenRouter",
  deepseek: "DeepSeek",
  moonshot: "Moonshot/Kimi API (Global)",
  "moonshot-cn": "Moonshot/Kimi API (China)",
  baseten: "Baseten",
  vercel: "Vercel AI Gateway",
  fireworks: "Fireworks",
  xai: "xAI",
  mistral: "Mistral",
  "opencode-go": "OpenCode Go",
  radius: "Radius",
  xiaomi: "Xiaomi MiMo",
  "xiaomi-token-plan-cn": "Xiaomi Token Plan (China)",
  "xiaomi-token-plan-ams": "Xiaomi Token Plan (Europe)",
  "xiaomi-token-plan-sgp": "Xiaomi Token Plan (Singapore)",
};

function formatAccountBalance(balance: AccountBalance): string {
  return `${balance.label} · ${formatFinancialAmount(balance.amount, balance.unit)}`;
}

function formatAccountSpend(spend: AccountSpend): string {
  const values = [
    spend.daily === undefined ? undefined : `today ${formatFinancialAmount(spend.daily, spend.unit)}`,
    spend.weekly === undefined ? undefined : `week ${formatFinancialAmount(spend.weekly, spend.unit)}`,
    spend.monthly === undefined ? undefined : `month ${formatFinancialAmount(spend.monthly, spend.unit)}`,
  ].filter((value): value is string => Boolean(value));
  if (values.length === 0 && spend.lifetime !== undefined) {
    values.push(`lifetime ${formatFinancialAmount(spend.lifetime, spend.unit)}`);
  }
  return `Spent · ${values.join(" · ")}`;
}

interface SubscriptionItem {
  name: string;
  provider: ProviderKey;
  data: UsageData;
  isActive: boolean;
}

interface CredentialResolution {
  token?: string;
  error?: string;
}

type UsageRetryFn = (
  providers: ProviderKey[],
  signal: AbortSignal,
  onResult: (provider: ProviderKey, usage?: UsageData) => void,
) => Promise<void>;

class UsageSelectorComponent extends Container implements Focusable {
  private readonly searchInput: Input;
  private readonly listContainer: Container;
  private readonly hintText: Text;
  private readonly loadingIndicator: Loader;
  private readonly requestController = new AbortController();
  private readonly tui: TUI;
  private readonly theme: Theme;
  private readonly keybindings: KeybindingsManager;
  private readonly onCancelCallback: () => void;
  private readonly activeProvider: ProviderKey | null;
  private readonly fetchAllFn: (signal: AbortSignal) => Promise<UsageByProvider>;
  private readonly retryTimedOutFn: UsageRetryFn;
  private readonly retryingProviders = new Set<ProviderKey>();
  private allItems: SubscriptionItem[] = [];
  private filteredItems: SubscriptionItem[] = [];
  private selectedIndex = 0;
  private viewportStart = 0;
  private loading = true;
  private hint: "loading" | "ready" | "error" = "loading";
  private disposed = false;
  private _focused = false;

  get focused(): boolean {
    return this._focused;
  }

  set focused(value: boolean) {
    this._focused = value;
    this.searchInput.focused = value;
  }

  constructor(
    tui: TUI,
    theme: Theme,
    keybindings: KeybindingsManager,
    activeProvider: ProviderKey | null,
    fetchAll: (signal: AbortSignal) => Promise<UsageByProvider>,
    retryTimedOut: UsageRetryFn,
    onCancel: () => void,
  ) {
    super();
    this.tui = tui;
    this.theme = theme;
    this.keybindings = keybindings;
    this.activeProvider = activeProvider;
    this.fetchAllFn = fetchAll;
    this.retryTimedOutFn = retryTimedOut;
    this.onCancelCallback = onCancel;

    this.addChild(new DynamicBorder((text: string) => theme.fg("accent", text)));
    this.addChild(new Spacer(1));
    this.hintText = new Text("", 0, 0);
    this.loadingIndicator = new Loader(
      tui,
      (text) => theme.fg("accent", text),
      (text) => theme.fg("muted", text),
      "Loading…",
    );
    this.addChild(this.hintText);
    this.addChild(new Spacer(1));
    this.searchInput = new Input();
    this.addChild(this.searchInput);
    this.listContainer = new Container();
    this.addChild(this.listContainer);
    this.addChild(new Spacer(1));
    this.addChild(new DynamicBorder((text: string) => theme.fg("accent", text)));

    this.updateHint();
    this.updateList();
    void this.load();
  }

  private async load(): Promise<void> {
    try {
      const results = await this.fetchAllFn(this.requestController.signal);
      if (this.disposed || this.requestController.signal.aborted) return;
      this.loading = false;
      this.hint = "ready";
      this.buildItems(results);
    } catch {
      if (this.disposed || this.requestController.signal.aborted) return;
      this.loading = false;
      this.hint = "error";
    }
    this.loadingIndicator.stop();
    this.updateHint();
    this.updateList();
    this.tui.requestRender();
    const timedOutProviders = this.allItems
      .filter((item) => /\brequest timeout\b/i.test(item.data.error ?? ""))
      .map((item) => item.provider);
    if (timedOutProviders.length > 0) this.retryTimedOutProviders(timedOutProviders);
  }

  private retryTimedOutProviders(providers: ProviderKey[]): void {
    for (const provider of providers) this.retryingProviders.add(provider);
    this.updateList();
    this.tui.requestRender();

    void this.retryTimedOutFn(providers, this.requestController.signal, (provider, updated) => {
      if (this.disposed || this.requestController.signal.aborted) return;
      const item = this.allItems.find((candidate) => candidate.provider === provider);
      if (item && updated) item.data = updated;
      this.retryingProviders.delete(provider);
      this.updateList();
      this.tui.requestRender();
    })
      .catch(() => undefined)
      .finally(() => {
        if (this.disposed || this.requestController.signal.aborted) return;
        for (const provider of providers) this.retryingProviders.delete(provider);
        this.updateList();
        this.tui.requestRender();
      });
  }

  private updateHint(): void {
    if (this.hint === "loading") {
      this.hintText.setText(this.theme.fg("dim", "Fetching quota, balance, and spend from configured providers…"));
    } else if (this.hint === "error") {
      this.hintText.setText(this.theme.fg("error", "Failed to fetch usage data"));
    } else {
      this.hintText.setText(
        this.theme.fg("muted", "Only showing configured usage providers. ") +
          this.theme.fg("dim", "✓ = active provider"),
      );
    }
  }

  private buildItems(results: UsageByProvider): void {
    this.allItems = PROVIDERS.flatMap((provider) => {
      const data = results[provider];
      return data
        ? [{
            name: PROVIDER_LABELS[provider],
            provider,
            data,
            isActive: this.activeProvider === provider,
          }]
        : [];
    });
    this.filteredItems = this.allItems;
    this.selectedIndex = Math.min(this.selectedIndex, Math.max(0, this.filteredItems.length - 1));
    this.ensureSelectedVisible();
  }

  private filterItems(query: string): void {
    const normalized = query.trim().toLowerCase();
    this.filteredItems = normalized
      ? this.allItems.filter((item) =>
          item.name.toLowerCase().includes(normalized) || item.provider.includes(normalized))
      : this.allItems;
    this.selectedIndex = Math.min(this.selectedIndex, Math.max(0, this.filteredItems.length - 1));
    this.viewportStart = 0;
    this.ensureSelectedVisible();
  }

  private viewportSize(): number {
    // Leave room for the frame, search input, hints, and expanded details for
    // the selected provider. Keeping the provider list bounded avoids pushing
    // the custom UI beyond short terminal viewports.
    return Math.max(1, Math.min(8, this.tui.terminal.rows - 14));
  }

  private ensureSelectedVisible(): void {
    const size = this.viewportSize();
    if (this.selectedIndex < this.viewportStart) this.viewportStart = this.selectedIndex;
    if (this.selectedIndex >= this.viewportStart + size) {
      this.viewportStart = this.selectedIndex - size + 1;
    }
    this.viewportStart = Math.max(0, Math.min(
      this.viewportStart,
      Math.max(0, this.filteredItems.length - size),
    ));
  }

  private moveSelection(delta: number): void {
    if (this.filteredItems.length === 0) return;
    this.selectedIndex = Math.max(0, Math.min(this.filteredItems.length - 1, this.selectedIndex + delta));
    this.ensureSelectedVisible();
    this.refresh();
  }

  private renderBar(percent: number, width = 16): string {
    const value = clampPercent(percent);
    const filled = Math.round((value / 100) * width);
    return this.theme.fg(colorForPercent(value), "█".repeat(filled)) +
      this.theme.fg("dim", "░".repeat(width - filled));
  }

  private renderItem(item: SubscriptionItem, selected: boolean): void {
    const theme = this.theme;
    const pointer = selected ? theme.fg("accent", "→ ") : "  ";
    const activeBadge = item.isActive ? theme.fg("success", " ✓") : "";
    const name = selected ? theme.fg("accent", theme.bold(item.name)) : item.name;
    this.listContainer.addChild(new Text(`${pointer}${name}${activeBadge}`, 0, 0));
    if (!selected) return;

    const indent = "    ";
    if (item.data.error) {
      const retrying = this.retryingProviders.has(item.provider)
        ? theme.fg("dim", " · retrying in background…")
        : "";
      this.listContainer.addChild(new Text(indent + theme.fg("error", item.data.error) + retrying, 0, 0));
    } else {
      const session = clampPercent(item.data.session);
      const weekly = clampPercent(item.data.weekly);
      const sessionReset = item.data.sessionResetsIn
        ? theme.fg("dim", `  resets in ${item.data.sessionResetsIn}`)
        : "";
      const weeklyReset = item.data.weeklyResetsIn
        ? theme.fg("dim", `  resets in ${item.data.weeklyResetsIn}`)
        : "";
      const monthlyReset = item.data.monthlyResetsIn
        ? theme.fg("dim", `  resets in ${item.data.monthlyResetsIn}`)
        : "";
      const sessionLabel = (item.data.sessionLabel ?? "Session").slice(0, 9).padEnd(10);
      const weeklyLabel = (item.data.weeklyLabel ?? "Weekly").slice(0, 9).padEnd(10);
      const monthlyLabel = (item.data.monthlyLabel ?? "Monthly").slice(0, 9).padEnd(10);

      if (!item.data.quotaHidden) {
        if (!item.data.sessionHidden) {
          this.listContainer.addChild(new Text(
            indent + theme.fg("muted", sessionLabel) + this.renderBar(session) + " " +
              theme.fg(colorForPercent(session), formatPercent(item.data.session).padStart(4)) +
              (item.data.sessionQuota ? theme.fg("muted", `  ${formatQuota(item.data.sessionQuota)}`) : "") +
              sessionReset,
            0,
            0,
          ));
        }
        if (!item.data.weeklyHidden) {
          this.listContainer.addChild(new Text(
            indent + theme.fg("muted", weeklyLabel) + this.renderBar(weekly) + " " +
              theme.fg(colorForPercent(weekly), formatPercent(item.data.weekly).padStart(4)) +
              (item.data.weeklyQuota ? theme.fg("muted", `  ${formatQuota(item.data.weeklyQuota)}`) : "") +
              weeklyReset,
            0,
            0,
          ));
        }
        if (item.data.monthly !== undefined) {
          const monthly = clampPercent(item.data.monthly);
          this.listContainer.addChild(new Text(
            indent + theme.fg("muted", monthlyLabel) + this.renderBar(monthly) + " " +
              theme.fg(colorForPercent(monthly), formatPercent(item.data.monthly).padStart(4)) +
              (item.data.monthlyQuota ? theme.fg("muted", `  ${formatQuota(item.data.monthlyQuota)}`) : "") +
              monthlyReset,
            0,
            0,
          ));
        }
      }
      if (item.data.accountBalance) {
        this.listContainer.addChild(new Text(
          indent + theme.fg("muted", formatAccountBalance(item.data.accountBalance)),
          0,
          0,
        ));
      }
      for (const balance of item.data.accountBalanceDetails ?? []) {
        this.listContainer.addChild(new Text(
          indent + theme.fg("dim", formatAccountBalance(balance)),
          0,
          0,
        ));
      }
      if (item.data.accountUsage) {
        this.listContainer.addChild(new Text(
          indent + theme.fg("muted", formatAccountBalance(item.data.accountUsage)),
          0,
          0,
        ));
      }
      if (item.data.accountSpend) {
        this.listContainer.addChild(new Text(
          indent + theme.fg("muted", formatAccountSpend(item.data.accountSpend)),
          0,
          0,
        ));
      }
      if (item.data.notice) {
        this.listContainer.addChild(new Text(indent + theme.fg("muted", item.data.notice), 0, 0));
      }

      if (typeof item.data.extraSpend === "number" && typeof item.data.extraLimit === "number") {
        this.listContainer.addChild(new Text(
          indent + theme.fg("muted", "Extra    ") +
            theme.fg("dim", `$${item.data.extraSpend.toFixed(2)} / $${item.data.extraLimit}`),
          0,
          0,
        ));
      }
      if (item.data.warning) {
        this.listContainer.addChild(new Text(indent + theme.fg("warning", `⚠ ${item.data.warning}`), 0, 0));
      }
    }
    this.listContainer.addChild(new Spacer(1));
  }

  private updateList(): void {
    this.listContainer.clear();
    if (this.loading) {
      this.listContainer.addChild(this.loadingIndicator);
      return;
    }
    this.listContainer.addChild(new Spacer(1));
    if (this.filteredItems.length === 0) {
      this.listContainer.addChild(new Text(this.theme.fg("muted", "  No matching configured providers"), 0, 0));
      return;
    }
    this.ensureSelectedVisible();
    const size = this.viewportSize();
    const end = Math.min(this.filteredItems.length, this.viewportStart + size);
    if (this.viewportStart > 0) {
      this.listContainer.addChild(new Text(this.theme.fg("dim", `  ↑ ${this.viewportStart} more`), 0, 0));
    }
    for (let index = this.viewportStart; index < end; index += 1) {
      this.renderItem(this.filteredItems[index]!, index === this.selectedIndex);
    }
    if (end < this.filteredItems.length) {
      this.listContainer.addChild(new Text(
        this.theme.fg("dim", `  ↓ ${this.filteredItems.length - end} more`),
        0,
        0,
      ));
    }
  }

  private refresh(): void {
    this.updateList();
    this.tui.requestRender();
  }

  handleInput(keyData: string): void {
    if (this.keybindings.matches(keyData, "tui.select.up")) {
      if (this.filteredItems.length > 0) {
        this.selectedIndex = this.selectedIndex === 0
          ? this.filteredItems.length - 1
          : this.selectedIndex - 1;
        this.ensureSelectedVisible();
        this.refresh();
      }
      return;
    }
    if (this.keybindings.matches(keyData, "tui.select.down")) {
      if (this.filteredItems.length > 0) {
        this.selectedIndex = this.selectedIndex === this.filteredItems.length - 1
          ? 0
          : this.selectedIndex + 1;
        this.ensureSelectedVisible();
        this.refresh();
      }
      return;
    }
    if (this.keybindings.matches(keyData, "tui.select.pageUp")) {
      this.moveSelection(-this.viewportSize());
      return;
    }
    if (this.keybindings.matches(keyData, "tui.select.pageDown")) {
      this.moveSelection(this.viewportSize());
      return;
    }
    if (
      this.keybindings.matches(keyData, "tui.select.cancel") ||
      this.keybindings.matches(keyData, "tui.select.confirm")
    ) {
      this.onCancelCallback();
      return;
    }

    this.searchInput.handleInput(keyData);
    this.filterItems(this.searchInput.getValue());
    this.refresh();
  }

  override invalidate(): void {
    super.invalidate();
    this.updateHint();
    this.updateList();
  }

  dispose(): void {
    this.disposed = true;
    this.requestController.abort();
    this.loadingIndicator.stop();
  }
}

interface UsageState extends UsageByProvider {
  activeProvider: ProviderKey | null;
  activeCredential: UsageCredentialSource;
  activeModel: ExtensionContext["model"];
  available: Partial<Record<ProviderKey, boolean>>;
  // The credential that produced each provider's footer data, so data fetched
  // with one key is never shown for a route that uses another.
  dataCredential: Partial<Record<ProviderKey, string>>;
}

// Optional seams for tests and embedders. Pi calls the extension with the API
// only, so every dependency falls back to the real implementation.
export interface UsageBarsDependencies {
  fetchFn?: FetchLike;
  env?: NodeJS.ProcessEnv;
  cacheFile?: string;
}

export default function (pi: ExtensionAPI, dependencies: UsageBarsDependencies = {}): void {
  // xAI exposes billing only through a separate Management Key. Register a
  // model-less provider so Pi owns secret prompting, storage, and resolution;
  // the key can never be selected for or sent to inference.
  pi.registerProvider(createProvider({
    id: XAI_MANAGEMENT_PROVIDER_ID,
    name: XAI_MANAGEMENT_PROVIDER_NAME,
    auth: {
      apiKey: envApiKeyAuth("xAI read-only Management Key", ["XAI_MANAGEMENT_KEY"]),
    },
    models: [],
    api: {
      stream() { throw new Error("Credential-only provider does not support inference"); },
      streamSimple() { throw new Error("Credential-only provider does not support inference"); },
    },
  }));

  pi.registerFlag("usage", {
    description: "Print one-line usage for the active provider and exit",
    type: "boolean",
    default: false,
  });

  const endpoints = resolveUsageEndpoints(dependencies.env);
  const requestConfig = { endpoints, fetchFn: dependencies.fetchFn, cacheFile: dependencies.cacheFile };
  const state: UsageState = {
    codex: null,
    claude: null,
    zai: null,
    "zai-cn": null,
    kimi: null,
    minimax: null,
    "minimax-cn": null,
    openrouter: null,
    deepseek: null,
    moonshot: null,
    "moonshot-cn": null,
    baseten: null,
    vercel: null,
    fireworks: null,
    xai: null,
    mistral: null,
    "opencode-go": null,
    radius: null,
    xiaomi: null,
    "xiaomi-token-plan-cn": null,
    "xiaomi-token-plan-ams": null,
    "xiaomi-token-plan-sgp": null,
    activeProvider: null,
    activeCredential: "provider",
    activeModel: undefined,
    available: {},
    dataCredential: {},
  };

  let pollTimer: ReturnType<typeof setInterval> | undefined;
  let pollInFlight: Promise<void> | undefined;
  let pollQueued = false;
  let currentContext: ExtensionContext | undefined;
  let sessionController: AbortController | undefined;
  let providerPollController: AbortController | undefined;

  const renderPercent = (theme: Theme, value: number) => {
    return theme.fg(colorForPercent(clampPercent(value)), formatPercent(value));
  };

  const renderBar = (theme: Theme, value: number) => {
    const percent = clampPercent(value);
    const width = 8;
    const filled = Math.round((percent / 100) * width);
    return theme.fg(colorForPercent(percent), "█".repeat(filled)) +
      theme.fg("dim", "░".repeat(width - filled));
  };

  function updateStatus(): void {
    const ctx = currentContext;
    if (!ctx || ctx.mode !== "tui") return;
    const provider = state.activeProvider;
    const current = provider !== null &&
      state.dataCredential[provider] === credentialKey(state.activeCredential, state.activeModel);
    if (!provider || (current && state.available[provider] === false)) {
      ctx.ui.setStatus(STATUS_KEY, undefined);
      return;
    }

    const data = current ? state[provider] : null;
    const theme = ctx.ui.theme;
    const label = PROVIDER_LABELS[provider];
    if (!data) {
      ctx.ui.setStatus(STATUS_KEY, theme.fg("dim", `${label} usage: loading…`));
      return;
    }
    if (data.error) {
      ctx.ui.setStatus(STATUS_KEY, theme.fg("warning", `${label} usage unavailable (${data.error})`));
      return;
    }
    if (data.quotaHidden) {
      const financial = [
        data.accountBalance ? formatAccountBalance(data.accountBalance) : undefined,
        data.accountUsage ? formatAccountBalance(data.accountUsage) : undefined,
        data.accountSpend?.monthly === undefined
          ? undefined
          : `Month · ${formatFinancialAmount(data.accountSpend.monthly, data.accountSpend.unit)}`,
      ].filter((value): value is string => Boolean(value));
      const summary = financial.length > 0 ? financial.join(" · ") : data.notice;
      ctx.ui.setStatus(
        STATUS_KEY,
        summary ? theme.fg("dim", `${label} `) + theme.fg("muted", summary) : undefined,
      );
      return;
    }

    const session = clampPercent(data.session);
    const weekly = clampPercent(data.weekly);
    const sessionPrefix = data.sessionLabel === "5-hour"
      ? "5h "
      : data.sessionLabel === "Interval"
        ? "I "
        : data.sessionLabel === "Key limit" || data.sessionLabel === "Spend cap"
          ? "L "
          : data.sessionLabel === "Monthly" || data.sessionLabel === "API month"
            ? "M "
            : data.sessionLabel === "Period"
              ? "P "
              : "S ";
    const weeklyPrefix = data.weeklyLabel === "Spend cap" ? "L " : "W ";
    const quotaLanes: string[] = [];
    if (!data.sessionHidden) {
      quotaLanes.push(
        theme.fg("muted", sessionPrefix) + renderBar(theme, session) + " " + renderPercent(theme, data.session) +
          (data.sessionQuota ? theme.fg("muted", ` ${formatQuota(data.sessionQuota, true)}`) : "") +
          (data.sessionResetsIn ? theme.fg("dim", ` ⟳ ${data.sessionResetsIn}`) : ""),
      );
    }
    if (!data.weeklyHidden) {
      quotaLanes.push(
        theme.fg("muted", weeklyPrefix) + renderBar(theme, weekly) + " " + renderPercent(theme, data.weekly) +
          (data.weeklyQuota ? theme.fg("muted", ` ${formatQuota(data.weeklyQuota, true)}`) : "") +
          (data.weeklyResetsIn ? theme.fg("dim", ` ⟳ ${data.weeklyResetsIn}`) : ""),
      );
    }
    if (data.monthly !== undefined) {
      const monthly = clampPercent(data.monthly);
      quotaLanes.push(
        theme.fg("muted", "M ") + renderBar(theme, monthly) + " " + renderPercent(theme, data.monthly) +
          (data.monthlyQuota ? theme.fg("muted", ` ${formatQuota(data.monthlyQuota, true)}`) : "") +
          (data.monthlyResetsIn ? theme.fg("dim", ` ⟳ ${data.monthlyResetsIn}`) : ""),
      );
    }
    const status =
      theme.fg("dim", `${label} `) +
      quotaLanes.join(" ") +
      (data.accountBalance ? theme.fg("muted", ` · ${formatAccountBalance(data.accountBalance)}`) : "") +
      (data.accountSpend?.monthly === undefined
        ? ""
        : theme.fg("muted", ` · Month ${formatFinancialAmount(data.accountSpend.monthly, data.accountSpend.unit)}`)) +
      (data.stale ? theme.fg("warning", " stale") : "") +
      (data.warning && !data.stale ? theme.fg("warning", " ⚠") : "");
    ctx.ui.setStatus(STATUS_KEY, status);
  }

  function credentialKey(credential: UsageCredentialSource, model: ExtensionContext["model"]): string {
    return credential === "model" ? `model:${model?.provider ?? ""}/${model?.id ?? ""}` : "provider";
  }

  function updateProviderFrom(model: ExtensionContext["model"]): boolean {
    const previousProvider = state.activeProvider;
    const previousKey = credentialKey(state.activeCredential, state.activeModel);
    const route = detectProviderRoute(model);
    state.activeProvider = route?.provider ?? null;
    state.activeCredential = route?.credential ?? "provider";
    state.activeModel = model;
    if (previousProvider !== state.activeProvider || previousKey !== credentialKey(state.activeCredential, model)) {
      providerPollController?.abort();
      updateStatus();
      return true;
    }
    return false;
  }

  function isClaudeSubscriptionAuth(source: string | undefined): boolean {
    // Pi exposes AuthResult.source as a human-readable label rather than a
    // credential-type discriminator. Keep this source-label assumption in one
    // place until ModelRegistry exposes the resolved credential type directly.
    return source === "OAuth";
  }

  function isDefaultRadiusGateway(ctx: ExtensionContext): boolean {
    const env = dependencies.env ?? process.env;
    const configuredGateway = env.PI_RADIUS_GATEWAY?.trim();
    if (configuredGateway) {
      try {
        const normalized = /^https?:\/\//i.test(configuredGateway) ? configuredGateway : `https://${configuredGateway}`;
        if (new URL(normalized).origin !== new URL(DEFAULT_RADIUS_API_ENDPOINT).origin) return false;
      } catch {
        return false;
      }
    }
    const registered = ctx.modelRegistry.getProvider("radius") as {
      getModels?: () => readonly { baseUrl?: string }[];
    } | undefined;
    const models = typeof registered?.getModels === "function" ? registered.getModels() : [];
    return models.every((model) => isProviderRoute("radius", model.baseUrl));
  }

  async function resolveCredential(ctx: ExtensionContext, provider: ProviderKey): Promise<CredentialResolution> {
    const providerId = providerToPiProviderId(provider);
    if (!ctx.modelRegistry.getProvider(providerId)) return {};
    if (provider === "radius" && !isDefaultRadiusGateway(ctx)) return {};
    const status = ctx.modelRegistry.getProviderAuthStatus(providerId);
    if (!status.configured) return {};

    try {
      const resolved = await ctx.modelRegistry.getProviderAuth(providerId);
      if (provider === "claude" && !isClaudeSubscriptionAuth(resolved?.source)) return {};
      const token = resolved?.auth.apiKey;
      if (token) return { token };
      // Some OAuth flows (e.g. kimi-coding) expose the token only as a Bearer
      // Authorization header rather than as apiKey.
      const authorization = resolved?.auth.headers?.Authorization ?? resolved?.auth.headers?.authorization;
      if (typeof authorization === "string" && authorization.startsWith("Bearer ")) {
        return { token: authorization.slice("Bearer ".length) };
      }
      return { error: "configured authentication did not resolve a token" };
    } catch (error) {
      return { error: error instanceof Error ? error.message : String(error) };
    }
  }

  async function resolveModelCredential(
    ctx: ExtensionContext,
    model: ExtensionContext["model"],
  ): Promise<CredentialResolution> {
    if (!model) return {};
    try {
      const resolved = await ctx.modelRegistry.getApiKeyAndHeaders(model);
      if (!resolved.ok) return { error: resolved.error };
      if (resolved.apiKey) return { token: resolved.apiKey };
      const authorization = resolved.headers?.Authorization ?? resolved.headers?.authorization;
      if (typeof authorization === "string" && authorization.startsWith("Bearer ")) {
        return { token: authorization.slice("Bearer ".length) };
      }
      return {};
    } catch (error) {
      return { error: error instanceof Error ? error.message : String(error) };
    }
  }

  function fetchUsageWithToken(provider: ProviderKey, token: string, signal: AbortSignal): Promise<UsageData> {
    const config = { ...requestConfig, signal };
    switch (provider) {
      case "codex": return fetchCodexUsage(token, config);
      case "claude": return fetchClaudeUsageWithFallback(token, config);
      case "zai": return fetchZaiUsage(token, "zai", config);
      case "zai-cn": return fetchZaiUsage(token, "zai-cn", config);
      case "kimi": return fetchKimiUsage(token, config);
      case "minimax": return fetchMiniMaxUsage(token, "minimax", config);
      case "minimax-cn": return fetchMiniMaxUsage(token, "minimax-cn", config);
      case "openrouter": return fetchOpenRouterUsage(token, config);
      case "deepseek": return fetchDeepSeekBalance(token, config);
      case "moonshot": return fetchMoonshotBalance(token, "moonshot", config);
      case "moonshot-cn": return fetchMoonshotBalance(token, "moonshot-cn", config);
      case "baseten": return fetchBasetenUsage(token, config);
      case "vercel": return fetchVercelCredits(token, config);
      case "fireworks": return fetchFireworksUsage(token, config);
      case "xai": return fetchXaiUsage(token, config);
      case "mistral": return fetchMistralUsage(token, config);
      case "opencode-go": return fetchOpenCodeGoUsage(token, config);
      case "radius": return fetchRadiusUsage(token, config);
      case "xiaomi": return fetchXiaomiBalance(token, config);
      case "xiaomi-token-plan-cn": return fetchXiaomiTokenPlanUsage(token, "xiaomi-token-plan-cn", config);
      case "xiaomi-token-plan-ams": return fetchXiaomiTokenPlanUsage(token, "xiaomi-token-plan-ams", config);
      case "xiaomi-token-plan-sgp": return fetchXiaomiTokenPlanUsage(token, "xiaomi-token-plan-sgp", config);
    }
  }

  async function fetchProvider(
    ctx: ExtensionContext,
    provider: ProviderKey,
    signal: AbortSignal,
    credentialSource: UsageCredentialSource = "provider",
  ): Promise<void> {
    const model = state.activeModel;
    const credential = credentialSource === "model"
      ? await resolveModelCredential(ctx, model)
      : await resolveCredential(ctx, provider);
    if (signal.aborted) return;

    let data: UsageData | null = null;
    if (credential.error) {
      data = { session: 0, weekly: 0, error: `auth resolution failed (${credential.error})` };
    } else if (credential.token) {
      data = await fetchUsageWithToken(provider, credential.token, signal);
      if (signal.aborted) return;
    }
    // Commit the data together with the credential that produced it, so a
    // fetch for a previous route can never be shown for the current one.
    state[provider] = data;
    state.available[provider] = Boolean(credential.token || credential.error);
    state.dataCredential[provider] = credentialKey(credentialSource, model);
  }

  async function runPoll(): Promise<void> {
    const ctx = currentContext;
    const sessionSignal = sessionController?.signal;
    const provider = state.activeProvider;
    if (!ctx || !sessionSignal || sessionSignal.aborted || ctx.mode !== "tui" || !provider) {
      updateStatus();
      return;
    }

    const controller = new AbortController();
    providerPollController = controller;
    const signal = AbortSignal.any([sessionSignal, controller.signal]);
    try {
      await fetchProvider(ctx, provider, signal, state.activeCredential);
      if (signal.aborted) return;
      const data = state[provider];
      if (data && !data.error) pi.events.emit(USAGE_UPDATE_EVENT, { provider, ...data });
      updateStatus();
    } finally {
      if (providerPollController === controller) providerPollController = undefined;
    }
  }

  async function poll(): Promise<void> {
    if (pollInFlight) {
      pollQueued = true;
      return pollInFlight;
    }
    do {
      pollQueued = false;
      pollInFlight = runPoll().catch(() => undefined).finally(() => {
        pollInFlight = undefined;
      });
      await pollInFlight;
    } while (pollQueued && !sessionController?.signal.aborted);
  }

  async function retryTimedOutForContext(
    ctx: ExtensionContext,
    providers: ProviderKey[],
    signal: AbortSignal,
    onResult: (provider: ProviderKey, usage?: UsageData) => void,
  ): Promise<void> {
    await Promise.all(providers.map(async (provider) => {
      try {
        const credential = await resolveCredential(ctx, provider);
        if (signal.aborted) return;
        if (credential.error) {
          onResult(provider, { session: 0, weekly: 0, error: `auth resolution failed (${credential.error})` });
        } else if (credential.token) {
          const usage = await fetchUsageWithToken(provider, credential.token, signal);
          if (!signal.aborted) onResult(provider, usage);
        } else {
          onResult(provider);
        }
      } catch (error) {
        if (!signal.aborted) {
          onResult(provider, {
            session: 0,
            weekly: 0,
            error: error instanceof Error ? error.message : String(error),
          });
        }
      }
    }));
  }

  async function fetchAllForContext(ctx: ExtensionContext, signal: AbortSignal): Promise<UsageByProvider> {
    const resolutions = await Promise.all(PROVIDERS.map(async (provider) =>
      [provider, await resolveCredential(ctx, provider)] as const));
    if (signal.aborted) throw new DOMException("Aborted", "AbortError");

    const tokens: UsageTokens = {};
    const authErrors: Partial<Record<ProviderKey, string>> = {};
    for (const [provider, resolution] of resolutions) {
      if (resolution.token) tokens[provider] = resolution.token;
      if (resolution.error) authErrors[provider] = resolution.error;
    }

    const results = await fetchAllUsages(tokens, { ...requestConfig, signal });
    for (const provider of PROVIDERS) {
      const error = authErrors[provider];
      if (error) results[provider] = { session: 0, weekly: 0, error: `auth resolution failed (${error})` };
    }
    return results;
  }

  pi.on("session_start", async (_event, ctx) => {
    currentContext = ctx;
    sessionController?.abort();
    sessionController = new AbortController();
    updateProviderFrom(ctx.model);

    if (pollTimer) clearInterval(pollTimer);
    pollTimer = undefined;

    if (pi.getFlag("usage") === true) {
      const provider = state.activeProvider;
      if (!provider) {
        console.log(JSON.stringify({ extension: EXTENSION_ID, status: "unsupported", provider: ctx.model?.provider }));
      } else {
        await fetchProvider(ctx, provider, sessionController.signal, state.activeCredential);
        const data = state[provider];
        console.log(JSON.stringify({
          extension: EXTENSION_ID,
          provider,
          status: !data ? "unconfigured" : data.error ? "error" : "ok",
          ...(data ?? {}),
        }));
      }
      ctx.shutdown();
      return;
    }

    if (ctx.mode !== "tui") return;

    updateStatus();
    void poll();
    pollTimer = setInterval(() => void poll(), POLL_INTERVAL_MS);
  });

  pi.on("session_shutdown", (_event, ctx) => {
    providerPollController?.abort();
    providerPollController = undefined;
    sessionController?.abort();
    sessionController = undefined;
    pollQueued = false;
    if (pollTimer) clearInterval(pollTimer);
    pollTimer = undefined;
    if (ctx.mode === "tui") ctx.ui.setStatus(STATUS_KEY, undefined);
    currentContext = undefined;
  });

  pi.on("model_select", (event, ctx) => {
    currentContext = ctx;
    updateProviderFrom(event.model);
    void poll();
  });

  pi.registerCommand("usage", {
    description: "Show quota, balance, and spend for configured providers",
    handler: async (_args, ctx) => {
      currentContext = ctx;
      updateProviderFrom(ctx.model);
      if (ctx.mode !== "tui") {
        if (ctx.hasUI) ctx.ui.notify("/usage is available in interactive mode", "warning");
        return;
      }

      await ctx.ui.custom<void>((tui, theme, keybindings, done) =>
        new UsageSelectorComponent(
          tui,
          theme,
          keybindings,
          state.activeProvider,
          (signal) => fetchAllForContext(ctx, signal),
          (providers, signal, onResult) => retryTimedOutForContext(ctx, providers, signal, onResult),
          () => done(),
        ));
      void poll();
    },
  });
}
