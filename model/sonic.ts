// Sonic search bridge for OI33.
//
// The official @hydrooj/sonic addon does not pass `lang`, which makes Chinese
// queries fail because Sonic's auto-detection is not reliable. OI33 talks to the
// same sonic-channel client directly and passes LANG(cmn) for Chinese text.

import { Ingest, Search } from 'sonic-channel';
import type { PushOptions, QueryOptions } from 'sonic-channel';
import { SystemModel } from 'hydrooj';

export const SONIC_INDEX_LANG = 'cmn';

const CJK_RE = /[\u3400-\u9fff]/;

export interface SonicConfig {
    enabled: boolean;
    host: string;
    port: number;
    auth: string;
}

export function sonicLanguage(text: string): string | undefined {
    return CJK_RE.test(text) ? 'cmn' : undefined;
}

export function sonicQueryVariants(text: string): string[] {
    const raw = String(text || '').trim();
    const compact = raw.replace(/\s+/g, '');
    return compact && compact !== raw ? [raw, compact] : [raw];
}

function parseBoolean(value: unknown, fallback: boolean): boolean {
    if (value === undefined || value === null || value === '') return fallback;
    if (typeof value === 'boolean') return value;
    if (typeof value === 'number') return value !== 0;
    const normalized = String(value).trim().toLowerCase();
    return !['0', 'false', 'off', 'no'].includes(normalized);
}

function parsePort(value: unknown): number {
    const port = Number(value);
    if (!Number.isFinite(port) || port < 1 || port > 65535) return 1491;
    return Math.floor(port);
}

export function getSonicConfig(): SonicConfig {
    return {
        enabled: parseBoolean(SystemModel.get('oi33.sonic_enabled'), true),
        host: String(SystemModel.get('oi33.sonic_host') ?? '127.0.0.1').trim() || '127.0.0.1',
        port: parsePort(SystemModel.get('oi33.sonic_port') ?? 1491),
        auth: String(SystemModel.get('oi33.sonic_auth') ?? ''),
    };
}

class SonicBridge {
    private search: Search;
    private ingest: Ingest;
    private connected = { search: false, ingest: false };
    private waiters: { search: Array<() => void>; ingest: Array<() => void> } = { search: [], ingest: [] };
    private lastErrorAt = 0;
    private closed = false;

    constructor(private config: SonicConfig) {
        const options = {
            host: config.host,
            port: config.port,
            auth: config.auth || undefined,
        };
        this.search = new Search(options);
        this.ingest = new Ingest(options);
        this.connect(this.search, 'search');
        this.connect(this.ingest, 'ingest');
    }

    private connect(client: Search | Ingest, kind: 'search' | 'ingest') {
        try {
            client.connect({
                connected: () => {
                    if (this.closed) return;
                    this.connected[kind] = true;
                    this.resolve(kind);
                },
                disconnected: () => {
                    this.connected[kind] = false;
                },
                timeout: () => {
                    this.connected[kind] = false;
                    this.logError(kind, 'timeout');
                },
                retrying: () => {},
                error: (error) => {
                    this.connected[kind] = false;
                    this.logError(kind, error);
                },
            });
        } catch (e) {
            this.logError(kind, e);
        }
    }

    private logError(kind: string, error: any) {
        const now = Date.now();
        if (now - this.lastErrorAt < 60000) return;
        this.lastErrorAt = now;
        const message = error?.message || String(error);
        console.warn(`[oi33] Sonic ${kind} connection unavailable: ${message}`);
    }

    private resolve(kind: 'search' | 'ingest') {
        const waiters = this.waiters[kind];
        this.waiters[kind] = [];
        for (const resolve of waiters) resolve();
    }

    private waitFor(kind: 'search' | 'ingest', timeoutMs: number): Promise<void> {
        if (this.closed) return Promise.reject(new Error('Sonic client is closed'));
        if (this.connected[kind]) return Promise.resolve();
        return new Promise((resolve, reject) => {
            let settled = false;
            const waiter: { ready: () => void } = { ready: () => {} };
            const timer = setTimeout(() => {
                if (settled) return;
                settled = true;
                this.waiters[kind] = this.waiters[kind].filter((fn) => fn !== waiter.ready);
                reject(new Error('Sonic is not connected'));
            }, timeoutMs);
            waiter.ready = () => {
                if (settled) return;
                settled = true;
                clearTimeout(timer);
                resolve();
            };
            this.waiters[kind].push(waiter.ready);
        });
    }

    async query(collection: string, bucket: string, terms: string, options?: QueryOptions): Promise<string[]> {
        await this.waitFor('search', 1200);
        return await this.search.query(collection, bucket, terms, options);
    }

    async push(collection: string, bucket: string, object: string, text: string, options?: PushOptions): Promise<void> {
        await this.waitFor('ingest', 1200);
        await this.ingest.push(collection, bucket, object, text, options);
    }

    async flushObject(collection: string, bucket: string, object: string): Promise<void> {
        await this.waitFor('ingest', 1200);
        await this.ingest.flusho(collection, bucket, object);
    }

    async flushBucket(collection: string, bucket: string): Promise<void> {
        await this.waitFor('ingest', 1200);
        await this.ingest.flushb(collection, bucket);
    }

    async flushCollection(collection: string): Promise<void> {
        await this.waitFor('ingest', 1200);
        await this.ingest.flushc(collection);
    }

    async close(): Promise<void> {
        this.closed = true;
        this.waiters.search = [];
        this.waiters.ingest = [];
        await Promise.allSettled([this.search.close(), this.ingest.close()]);
    }
}

let bridge: SonicBridge | null = null;
let bridgeKey = '';

function configKey(config: SonicConfig): string {
    return `${config.host}\n${config.port}\n${config.auth}`;
}

function currentBridge(): SonicBridge | null {
    const config = getSonicConfig();
    if (!config.enabled) {
        if (bridge) {
            const old = bridge;
            bridge = null;
            bridgeKey = '';
            void old.close().catch(() => {});
        }
        return null;
    }
    const key = configKey(config);
    if (bridge && bridgeKey === key) return bridge;
    if (bridge) {
        const old = bridge;
        bridge = null;
        void old.close().catch(() => {});
    }
    bridge = new SonicBridge(config);
    bridgeKey = key;
    return bridge;
}

export function sonicEnabled(): boolean {
    return getSonicConfig().enabled;
}

export async function sonicQuery(collection: string, bucket: string, terms: string, options?: QueryOptions): Promise<string[]> {
    const client = currentBridge();
    if (!client) throw new Error('Sonic is disabled');
    return await client.query(collection, bucket, terms, options);
}

export async function sonicPush(collection: string, bucket: string, object: string, text: string, options?: PushOptions): Promise<void> {
    const client = currentBridge();
    if (!client) throw new Error('Sonic is disabled');
    await client.push(collection, bucket, object, text, options);
}

export async function sonicFlushObject(collection: string, bucket: string, object: string): Promise<void> {
    const client = currentBridge();
    if (!client) throw new Error('Sonic is disabled');
    await client.flushObject(collection, bucket, object);
}

export async function sonicFlushBucket(collection: string, bucket: string): Promise<void> {
    const client = currentBridge();
    if (!client) throw new Error('Sonic is disabled');
    await client.flushBucket(collection, bucket);
}

export async function sonicFlushCollection(collection: string): Promise<void> {
    const client = currentBridge();
    if (!client) throw new Error('Sonic is disabled');
    await client.flushCollection(collection);
}

export async function closeSonicBridge(): Promise<void> {
    if (!bridge) return;
    const old = bridge;
    bridge = null;
    bridgeKey = '';
    await old.close();
}
