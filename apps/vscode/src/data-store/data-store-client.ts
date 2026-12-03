import { SidecarClient, type SidecarClientOptions } from '@devx-micro/app-sidecar';

import { HostRequestError, HostUnavailableError, type HostEnvelope, type SidecarLike } from '../host/host-client.js';
import { MIN_NODE, probeNode, type NodeProbe } from '../host/probe-node.js';

export interface DataStoreClientOptions {
  /** The `data-store` binary: `out/data-store/main.mjs` in the installed extension, or what `typedblite.dataStore.path` names. Read at each start. */
  readonly binaryPath: () => string;
  /** The `node` the user chose (`typedblite.host.node`), or nothing for the one on PATH. Read at each start. */
  readonly configuredNode: () => string | undefined;
  readonly probe?: (command: string) => Promise<NodeProbe>;
  readonly createClient?: (options: SidecarClientOptions) => SidecarLike;
}

/**
 * The editor's way to the document and graph stores: it starts `data-store --sidecar --root <project>` as a process and sends it
 * operations, shaped like {@link HostClient} (lazy start, an unreachable process is the only throw from `request`).
 *
 * 🔴 **The extension never imports the data store.** It runs the binary with a `node` it found, so an operation is run by the
 * data store and nowhere else.
 *
 * One process per project root: a store belongs to one project, and the sidecar has no way to be told another root after it
 * starts. `--root` is how the root is named, because the sidecar client can pass arguments and cannot set a working directory.
 */
export class DataStoreClient {
  private readonly clients = new Map<string, SidecarLike>();
  private readonly starting = new Map<string, Promise<SidecarLike>>();

  constructor(private readonly options: DataStoreClientOptions) {}

  /** One operation against the project at `root`. The envelope is returned whether it succeeded or failed. */
  async request(root: string, operation: string, input: Record<string, unknown> = {}): Promise<HostEnvelope> {
    const client = await this.ensureStarted(root);
    try {
      return (await client.request({ operation, input })) as HostEnvelope;
    } catch (error) {
      await this.stopRoot(root);
      throw new HostUnavailableError(`The TypeDBLite data store stopped answering: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  /** One operation's data. A fault throws a {@link HostRequestError} carrying the data store's own code. */
  async call<T = unknown>(root: string, operation: string, input: Record<string, unknown> = {}): Promise<T> {
    const envelope = await this.request(root, operation, input);
    if (envelope.status !== 'success') {
      throw new HostRequestError(envelope.error?.code ?? 'HANDLER_FAILURE', envelope.error?.message ?? `${operation} did not succeed`, operation);
    }
    return envelope.data as T;
  }

  /** Ends every process. The next request starts another. */
  async stop(): Promise<void> {
    await Promise.all([...this.clients.keys()].map((root) => this.stopRoot(root)));
  }

  dispose(): void {
    void this.stop();
  }

  private async stopRoot(root: string): Promise<void> {
    const client = this.clients.get(root);
    this.clients.delete(root);
    this.starting.delete(root);
    await client?.stop().catch(() => undefined);
  }

  private ensureStarted(root: string): Promise<SidecarLike> {
    const running = this.clients.get(root);
    if (running) return Promise.resolve(running);
    // One start at a time per root: two requests arriving together must not spawn two processes over one store.
    let pending = this.starting.get(root);
    if (!pending) {
      pending = this.start(root).finally(() => this.starting.delete(root));
      this.starting.set(root, pending);
    }
    return pending;
  }

  private async start(root: string): Promise<SidecarLike> {
    const configured = this.options.configuredNode()?.trim();
    const command = configured || 'node';
    const probe = await (this.options.probe ?? probeNode)(command);
    if (!probe.ok) {
      throw new HostUnavailableError(
        `${probe.reason}. The TypeDBLite data store needs Node ${MIN_NODE.major}.${MIN_NODE.minor} or newer with node:sqlite. ` +
          (configured ? "Fix the 'typedblite.host.node' setting, or clear it to use the node on PATH." : "Put one on PATH, or set 'typedblite.host.node' to its path."),
      );
    }
    const client = (this.options.createClient ?? ((options) => new SidecarClient(options)))({
      command,
      args: [this.options.binaryPath(), '--sidecar', '--root', root],
    });
    client.start();
    this.clients.set(root, client);
    return client;
  }
}
