// ===========================================================================
// MediMatch Upstash Redis 持久化存储层（TS 版）
// ===========================================================================
//
// 忠实对齐后端 api/main.py 的 `_UpstashClient` + `_JsonStore` 语义，让 Vercel
// serverless 多实例无状态环境下数据不丢：
//
//   - Upstash REST：POST {url}，body 为命令数组 ["SET", key, val]，header
//     `Authorization: Bearer {token}`，返回 `{"result": ...}`。
//   - pipeline：POST {url}/pipeline，body 为 [["CMD1",...], ["CMD2",...]]，
//     返回结果数组。
//   - key 格式：`{prefix}:{table}:{key}`，prefix 默认 `smed:v1`。
//   - 启动水合：`KEYS {prefix}:{table}:*` → `MGET` 批量读入内存。
//   - 写镜像：`SET`/`DEL` 镜像到 Upstash，失败仅 console.warn（不 throw）。
//   - read_through：内存未命中时从 Upstash `GET` 单条。
//   - refresh_from_remote：多实例下用 `KEYS`+`MGET` 把其他实例写入的记录补进
//     内存（不覆盖已有 key）。
//   - set_durable：安全关键值必须持久化成功，失败回滚内存并抛 PersistenceError
//     （上层转 503）。
//   - sync_to_remote：对进程内 Map 的原地改动做差异刷盘（任务进度等字段原地
//     修改后由 `__setitem__` 无法感知，用序列化快照 diff 补齐）。
//
// 凭证从环境变量 UPSTASH_REDIS_REST_URL / UPSTASH_REDIS_REST_TOKEN 读取（对齐
// 后端 .env.example 变量名），凭证值不落盘、不进代码。未配置时回退到进程内
// Map，不报错（本地开发可用）。
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// 异常 / env（本模块唯一 process 引用点）
// ---------------------------------------------------------------------------
export class PersistenceError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PersistenceError";
  }
}

function env(name: string, fallback = ""): string {
  const value = process.env[name];
  return value === undefined || value === null ? fallback : value;
}

export interface UpstashConfig {
  url: string;
  token: string;
  prefix: string;
}

export function upstashConfig(): UpstashConfig | null {
  const url = env("UPSTASH_REDIS_REST_URL").trim();
  const token = env("UPSTASH_REDIS_REST_TOKEN").trim();
  if (!url || !token) return null;
  const prefix = env("UPSTASH_REDIS_KEY_PREFIX", "smed:v1").trim() || "smed:v1";
  return { url, token, prefix };
}

// ---------------------------------------------------------------------------
// Upstash REST 客户端（Node 18+ 全局 fetch）
// ---------------------------------------------------------------------------
export class UpstashClient {
  private readonly url: string;
  private readonly token: string;

  constructor(url: string, token: string) {
    this.url = url.replace(/\/+$/, "");
    this.token = token;
  }

  async command(...args: string[]): Promise<unknown> {
    const resp = await fetch(this.url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${this.token}`,
      },
      body: JSON.stringify(args),
      signal: AbortSignal.timeout(10_000),
    });
    if (!resp.ok) {
      throw new PersistenceError(`Upstash HTTP ${resp.status}`);
    }
    const payload: unknown = await resp.json();
    if (payload && typeof payload === "object" && (payload as { error?: unknown }).error) {
      throw new PersistenceError(String((payload as { error: unknown }).error));
    }
    return payload && typeof payload === "object" && "result" in (payload as object)
      ? (payload as { result: unknown }).result
      : payload;
  }

  async pipeline(commands: string[][]): Promise<unknown[]> {
    const resp = await fetch(`${this.url}/pipeline`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${this.token}`,
      },
      body: JSON.stringify(commands),
      signal: AbortSignal.timeout(15_000),
    });
    if (!resp.ok) {
      throw new PersistenceError(`Upstash pipeline HTTP ${resp.status}`);
    }
    const payload: unknown = await resp.json();
    if (!Array.isArray(payload) || payload.length !== commands.length) {
      throw new PersistenceError("Upstash pipeline returned an invalid response");
    }
    for (const item of payload) {
      if (!item || typeof item !== "object" || (item as { error?: unknown }).error) {
        throw new PersistenceError("Upstash pipeline command failed");
      }
    }
    return payload as unknown[];
  }
}

// ---------------------------------------------------------------------------
// JSON 编解码（对齐后端 to_json/from_json；JSON.stringify 默认不转义非 ASCII，
// 等价 Python ensure_ascii=False）
// ---------------------------------------------------------------------------
export interface JsonCodec<T> {
  toJson(item: T): unknown;
  fromJson(data: unknown): T;
}

export function identityCodec<T>(): JsonCodec<T> {
  return {
    toJson: (item) => item,
    fromJson: (data) => data as T,
  };
}

// ---------------------------------------------------------------------------
// 共享客户端解析（getStore 的 8 张表共享同一连接与 prefix）
// ---------------------------------------------------------------------------
let clientCache:
  | { client: UpstashClient | null; prefix: string }
  | null = null;

export function resolveStoreConfig(): { client: UpstashClient | null; prefix: string } {
  if (clientCache) return clientCache;
  const cfg = upstashConfig();
  clientCache = {
    client: cfg ? new UpstashClient(cfg.url, cfg.token) : null,
    prefix: cfg ? cfg.prefix : "smed:v1",
  };
  return clientCache;
}

/** 仅供自测/热载隔离：清空共享客户端缓存与配置，重新解析。 */
export function resetStoreConfigForTest(): void {
  clientCache = null;
}

// ---------------------------------------------------------------------------
// PersistentMap：内存 Map + Upstash 双写
// ---------------------------------------------------------------------------
export class PersistentMap<T> {
  private readonly data = new Map<string, T>();
  private readonly lastSynced = new Map<string, string>();
  readonly table: string;
  readonly prefix: string;
  readonly client: UpstashClient | null;
  private readonly codec: JsonCodec<T>;

  /** 内存中已加载的条目数（诊断用） */
  get size(): number {
    return this.data.size;
  }

  constructor(
    table: string,
    codec: JsonCodec<T>,
    client: UpstashClient | null,
    prefix: string,
  ) {
    this.table = table;
    this.codec = codec;
    this.client = client;
    this.prefix = prefix;
  }

  redisKey(key: string): string {
    return `${this.prefix}:${this.table}:${key}`;
  }

  encode(item: T): string {
    return JSON.stringify(this.codec.toJson(item));
  }

  private decode(raw: string): T {
    return this.codec.fromJson(JSON.parse(raw));
  }

  /** 把一条已持久化的记录应用到内存（不触发二次落库），供 commitDurable 使用。 */
  applyLocal(action: "set" | "delete", key: string, item?: T): void {
    if (action === "set") {
      this.data.set(key, item as T);
      this.lastSynced.set(key, this.encode(item as T));
    } else {
      this.data.delete(key);
      this.lastSynced.delete(key);
    }
  }

  // ---- 同步读（内存，Map 语义不变）----
  get(key: string): T | undefined {
    return this.data.get(key);
  }

  has(key: string): boolean {
    return this.data.has(key);
  }

  get size(): number {
    return this.data.size;
  }

  values(): IterableIterator<T> {
    return this.data.values();
  }

  keys(): IterableIterator<string> {
    return this.data.keys();
  }

  entries(): IterableIterator<[string, T]> {
    return this.data.entries();
  }

  forEach(cb: (value: T, key: string, map: PersistentMap<T>) => void): void {
    this.data.forEach((value, key) => cb(value, key, this));
  }

  [Symbol.iterator](): IterableIterator<[string, T]> {
    return this.data[Symbol.iterator]();
  }

  // ---- 同步写（内存 + fire-and-forget 镜像，失败仅告警）----
  set(key: string, item: T): void {
    this.data.set(key, item);
    if (!this.client) return;
    let payload: string;
    try {
      payload = this.encode(item);
    } catch (err) {
      console.warn(`Upstash serialize failed for ${this.table}/${key}:`, err);
      return;
    }
    void this.client
      .command("SET", this.redisKey(key), payload)
      .then(() => {
        this.lastSynced.set(key, payload);
      })
      .catch((err) => {
        console.warn(`Upstash persist failed for ${this.table}/${key}:`, err);
      });
  }

  delete(key: string): boolean {
    const existed = this.data.delete(key);
    if (!existed) return false;
    if (!this.client) {
      this.lastSynced.delete(key);
      return true;
    }
    void this.client
      .command("DEL", this.redisKey(key))
      .then(() => {
        this.lastSynced.delete(key);
      })
      .catch((err) => {
        console.warn(`Upstash delete failed for ${this.table}/${key}:`, err);
      });
    return true;
  }

  // ---- 安全关键写（await 持久化，失败回滚 + 抛 PersistenceError）----
  async setDurable(key: string, item: T): Promise<void> {
    const payload = this.encode(item);
    const hadPrevious = this.data.has(key);
    const previous = this.data.get(key);
    const previousSnapshot = this.lastSynced.get(key);
    this.data.set(key, item);

    if (!this.client) {
      // 未配置 Upstash：内存即持久，durable 平凡成功（回退语义不报错）。
      this.lastSynced.set(key, payload);
      return;
    }

    try {
      await this.client.command("SET", this.redisKey(key), payload);
      this.lastSynced.set(key, payload);
    } catch (err) {
      if (previousSnapshot !== undefined) {
        this.data.set(key, this.decode(previousSnapshot));
      } else if (hadPrevious) {
        this.data.set(key, previous as T);
      } else {
        this.data.delete(key);
      }
      throw new PersistenceError(
        `Could not durably persist ${this.table}/${key}: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }

  async deleteDurable(key: string): Promise<void> {
    const hadPrevious = this.data.has(key);
    const previous = this.data.get(key);
    const previousSnapshot = this.lastSynced.get(key);
    this.data.delete(key);

    if (!this.client) {
      this.lastSynced.delete(key);
      return;
    }

    try {
      await this.client.command("DEL", this.redisKey(key));
      this.lastSynced.delete(key);
    } catch (err) {
      if (hadPrevious) this.data.set(key, previous as T);
      if (previousSnapshot !== undefined) this.lastSynced.set(key, previousSnapshot);
      throw new PersistenceError(
        `Could not durably delete ${this.table}/${key}: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }

  // ---- 启动水合：KEYS + MGET 批量读入内存 ----
  async hydrate(): Promise<void> {
    if (!this.client) return;
    try {
      const keys = (await this.client.command("KEYS", `${this.prefix}:${this.table}:*`)) as
        | string[]
        | null;
      if (!keys || !keys.length) return;
      const values = (await this.client.command("MGET", ...keys)) as unknown[];
      keys.forEach((fullKey, i) => {
        const raw = values[i];
        if (raw === null || raw === undefined) return;
        const localKey = fullKey.split(":").pop() || fullKey;
        const str = typeof raw === "string" ? raw : String(raw);
        try {
          this.data.set(localKey, this.decode(str));
          this.lastSynced.set(localKey, str);
        } catch (err) {
          console.warn(`Skipping unreadable ${this.table} record ${localKey}:`, err);
        }
      });
    } catch (err) {
      throw new PersistenceError(
        `Upstash initial load failed for ${this.table}: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }

  // ---- read_through：内存未命中时 GET 单条 ----
  async readThrough(key: string): Promise<T | undefined> {
    if (this.data.has(key)) return this.data.get(key);
    if (!this.client) return undefined;
    try {
      const raw = await this.client.command("GET", this.redisKey(key));
      if (raw === null || raw === undefined) return undefined;
      const str = typeof raw === "string" ? raw : String(raw);
      const item = this.decode(str);
      this.data.set(key, item);
      this.lastSynced.set(key, str);
      return item;
    } catch (err) {
      console.warn(`Upstash read-through failed for ${this.table}/${key}:`, err);
      return undefined;
    }
  }

  // ---- refresh_from_remote：多实例补齐，不覆盖已有 key ----
  async refreshFromRemote(): Promise<void> {
    if (!this.client) return;
    try {
      const keys = (await this.client.command("KEYS", `${this.prefix}:${this.table}:*`)) as
        | string[]
        | null;
      if (!keys || !keys.length) return;
      const values = (await this.client.command("MGET", ...keys)) as unknown[];
      keys.forEach((fullKey, i) => {
        const raw = values[i];
        if (raw === null || raw === undefined) return;
        const localKey = fullKey.split(":").pop() || fullKey;
        if (this.data.has(localKey)) return; // 不覆盖本实例进行中的最新状态
        const str = typeof raw === "string" ? raw : String(raw);
        try {
          this.data.set(localKey, this.decode(str));
          this.lastSynced.set(localKey, str);
        } catch (err) {
          console.warn(`Skipping unreadable ${this.table} record ${localKey}:`, err);
        }
      });
    } catch (err) {
      console.warn(`Store refresh failed for ${this.table}:`, err);
    }
  }

  // ---- sync_to_remote：原地改动差异刷盘 ----
  async syncToRemote(): Promise<number> {
    if (!this.client) return 0;
    const changed: Array<[string, string]> = [];
    for (const [key, item] of this.data) {
      const payload = this.encode(item);
      if (this.lastSynced.get(key) !== payload) changed.push([key, payload]);
    }
    const removed: string[] = [];
    for (const key of this.lastSynced.keys()) {
      if (!this.data.has(key)) removed.push(key);
    }
    if (!changed.length && !removed.length) return 0;

    if (changed.length) {
      await this.client.pipeline(changed.map(([key, payload]) => ["SET", this.redisKey(key), payload]));
    }
    if (removed.length) {
      await this.client.pipeline(removed.map((key) => ["DEL", this.redisKey(key)]));
    }
    for (const [key, payload] of changed) this.lastSynced.set(key, payload);
    for (const key of removed) this.lastSynced.delete(key);
    return changed.length + removed.length;
  }
}

// ---------------------------------------------------------------------------
// 跨表安全事务提交（对齐后端 _commit_durable：Upstash 单次 Lua EVAL 原子提交）
// ---------------------------------------------------------------------------
export type DurableAction = "set" | "delete";

export interface DurableOperation<T = unknown> {
  store: PersistentMap<T>;
  action: DurableAction;
  key: string;
  item?: T;
}

/**
 * 原子提交跨表安全转移（领取报告 / OTP 校验等）。关键语义：**任何记录在持久化
 * 成功之前都不会暴露到内存**（commit-before-visible），失败抛 PersistenceError，
 * 上层转 503 且不回传未持久化的新会话 cookie。
 */
export async function commitDurable(operations: DurableOperation[]): Promise<void> {
  if (!operations.length) return;

  const first = operations[0].store;
  const client = first.client;
  const mixed = operations.some((op) => (op.store.client !== null) !== (client !== null));
  if (mixed) {
    throw new PersistenceError("Cannot mix persistence backends in one transaction");
  }

  if (client === null) {
    // 未配置 Upstash：单实例内存回退，直接应用（无原子性需求）。
    for (const op of operations) op.store.applyLocal(op.action, op.key, op.item);
    return;
  }

  // 空 ARGV 是删除哨兵；序列化 JSON 永不为空串。
  const script =
    "for i, key in ipairs(KEYS) do " +
    "if ARGV[i] == '' then redis.call('DEL', key) " +
    "else redis.call('SET', key, ARGV[i]) end " +
    "end return 1";
  const keys: string[] = operations.map((op) => op.store.redisKey(op.key));
  const values: string[] = operations.map((op) =>
    op.action === "set" ? op.store.encode(op.item as unknown) : "",
  );

  try {
    await client.command("EVAL", script, String(keys.length), ...keys, ...values);
  } catch (err) {
    throw new PersistenceError(
      `Could not commit the Upstash security transaction: ${err instanceof Error ? err.message : String(err)}`,
    );
  }

  // 持久化成功后才应用到内存。
  for (const op of operations) op.store.applyLocal(op.action, op.key, op.item);
}
