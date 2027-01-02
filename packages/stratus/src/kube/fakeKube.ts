/**
 * @file A fake cluster answering the Kubernetes API calls `verify` makes, a
 * healthy one unless told otherwise, and the fake world's DNS and HTTPS
 * around it. What `stratus --fake` verifies against, and the tests.
 *
 * @module
 */
import { TEST_PASSWORD_FILE, type ChrisCall, type ChrisWork, type HostResult } from './chris.js';
import type { KubeApi } from './kube.js';
import { KubeError } from './kube.js';
import { pause_wait } from './objects.js';
import { parts_derive } from './parts.js';
import { PLUGIN_SYNC_LINE } from '../chris/plugins.js';
import { deployTasks_derive } from '../chris/tasks.js';
import { CUBE_PYTHON_LINE } from '../chris/users.js';
import type { FakeBuildWorld } from '../cloud/fake/builder.js';
import { FakeChrisVm } from '../cloud/fake/chris.js';
import { OCI_FILES_DRIVER } from '../cluster/files.js';
import { FILES_STORAGE_CLASS } from '../cluster/verify.js';
import type { VerifyReach } from '../commands/verify.js';
import type { VmRemote } from '../vm/remote.js';

/** Where a cluster's certificate signing requests are listed. */
const CSR_PATH: string = '/apis/certificates.k8s.io/v1/certificatesigningrequests';

/** One fake node. */
export interface FakeNode {
  /** Its name. */
  readonly name: string;
  /** The availability domain it runs in. */
  readonly zone: string;
  /** Its shape. */
  readonly shape: string;
}

/**
 * The certificate signing requests a fake cluster holds, and their approval.
 *
 * @example
 * const signing: FakeSigning = { csrs_list: () => world.dayTwo.csrs_list('solo'), csr_approve: (name) => { world.dayTwo.csr_approve('solo', name); } };
 */
export interface FakeSigning {
  /** The requests, as the Kubernetes API lists them. */
  readonly csrs_list: () => unknown[];
  /** Approves one by name. */
  readonly csr_approve: (name: string) => void;
}

/** How the fake cluster answers. */
export interface FakeClusterOptions {
  /** Its nodes. */
  readonly nodes: ReadonlyArray<FakeNode>;
  /** The nodes as they are now, read on each ask; `nodes` when absent. */
  readonly nodes_read?: () => ReadonlyArray<FakeNode>;
  /** Its certificate signing requests; none when absent. */
  readonly signing?: FakeSigning;
  /** Nodes that do not say how full their disks are. */
  readonly silent?: ReadonlyArray<string>;
  /** Operators that are not settled. */
  readonly degraded?: ReadonlyArray<string>;
  /** Whether the volume probe's pod succeeds. */
  readonly probeSucceeds?: boolean;
}

/** A fake cluster, keeping what the volume probe makes. */
export class FakeKube implements KubeApi {
  readonly made: string[] = [];
  readonly deleted: string[] = [];
  private readonly namespaces: Set<string> = new Set();

  constructor(private readonly options: FakeClusterOptions) {}

  async json_get(path: string): Promise<unknown> {
    if (path === '/apis/config.openshift.io/v1/clusterversions/version') {
      return { status: { desired: { version: '4.22.3' }, conditions: [{ type: 'Available', status: 'True' }, { type: 'Failing', status: 'False' }] } };
    }
    if (path === '/api/v1/nodes') {
      return {
        items: this.nodes_list().map((node: FakeNode) => ({
          metadata: { name: node.name, labels: { 'node.kubernetes.io/instance-type': node.shape, 'topology.kubernetes.io/zone': node.zone } },
          spec: { providerID: `oci://ocid1.instance.${node.name}` },
          status: { conditions: [{ type: 'Ready', status: 'True' }], allocatable: { cpu: '7500m' } },
        })),
      };
    }
    if (path === '/apis/config.openshift.io/v1/clusteroperators') {
      const names: string[] = ['console', 'dns', 'ingress', 'storage', ...(this.options.degraded ?? [])];
      return {
        items: names.map((name: string) => ({
          metadata: { name },
          status: { conditions: (this.options.degraded ?? []).includes(name)
            ? [{ type: 'Available', status: 'True' }, { type: 'Progressing', status: 'False' }, { type: 'Degraded', status: 'True' }]
            : [{ type: 'Available', status: 'True' }, { type: 'Progressing', status: 'False' }, { type: 'Degraded', status: 'False' }] },
        })),
      };
    }
    if (path === '/apis/storage.k8s.io/v1/storageclasses') {
      return { items: [{ metadata: { name: 'oci-bv', annotations: { 'storageclass.kubernetes.io/is-default-class': 'true' } } }, { metadata: { name: 'oci-bv-encrypted' } }, { metadata: { name: FILES_STORAGE_CLASS }, provisioner: OCI_FILES_DRIVER }] };
    }
    // The fake cluster's volumes: ChRIS's files and its berths' folder of them; none made by its block driver, so a teardown has none to remove.
    if (path === '/api/v1/persistentvolumes') {
      const filesVolume_make = (namespace: string, name: string, folder: string): unknown => ({ spec: { claimRef: { namespace, name }, csi: { driver: OCI_FILES_DRIVER, volumeHandle: `ocid1.filesystem.oc1..fake:10.0.16.20:/files${folder}` } } });
      return { items: [filesVolume_make('chris-berths', 'berths', '/berths'), filesVolume_make('chris', 'chris-storebase', ''), { spec: {} }] };
    }
    const disks: unknown = this.disks_find(path);
    if (disks !== null) return disks;
    if (path === '/api/v1/pods') {
      return { items: this.nodes_list().map((node: FakeNode) => ({ spec: { nodeName: node.name, containers: [{ resources: { requests: { cpu: '3' } } }] }, status: { phase: 'Running' } })) };
    }
    if (path === '/api/v1/namespaces/openshift-ingress-operator/secrets/router-ca') {
      return { data: { 'tls.crt': Buffer.from('-----BEGIN CERTIFICATE-----\nfake\n-----END CERTIFICATE-----\n').toString('base64') } };
    }
    const pod: RegExpMatchArray | null = /^\/api\/v1\/namespaces\/([^/]+)\/pods\/probe$/.exec(path);
    if (pod !== null && this.namespaces.has(pod[1] as string)) return { status: { phase: this.options.probeSucceeds === false ? 'Failed' : 'Succeeded' } };
    const files: unknown = this.filesObject_find(path);
    if (files !== null) return files;
    throw new KubeError(404, `GET ${path}: HTTP 404 not found`);
  }

  /**
   * What the cluster answers of its disks: ChRIS's claims, and each node's kubelet, the first having the claims mounted.
   * The files' claims are on file storage, which no node counts.
   *
   * @param path - The path asked.
   * @returns The answer, or null when the path is neither.
   */
  private disks_find(path: string): unknown {
    const claim_make = (name: string, phase: string, namespace: string = 'chris'): unknown => ({ metadata: { name, namespace }, status: { phase } });
    if (path === '/api/v1/persistentvolumeclaims') return { items: [claim_make('berths', 'Bound', 'chris-berths'), claim_make('chris-storebase', 'Bound'), claim_make('data-chris-postgresql-0', 'Bound'), claim_make('spare', 'Bound'), claim_make('asked', 'Pending')] };
    const asked: string | undefined = /^\/api\/v1\/nodes\/([^/]+)\/proxy\/stats\/summary$/.exec(path)?.[1];
    const index: number = this.nodes_list().findIndex((node: FakeNode): boolean => node.name === asked);
    if (index < 0 || this.options.silent?.includes(asked ?? '') === true) return null;
    const database = { capacityBytes: 50 * 2 ** 30, usedBytes: 45 * 2 ** 30, availableBytes: 5 * 2 ** 30, pvcRef: { name: 'data-chris-postgresql-0', namespace: 'chris' } };
    return { node: { fs: { capacityBytes: 120 * 2 ** 30, usedBytes: 48 * 2 ** 30, availableBytes: 72 * 2 ** 30 } }, pods: index === 0 ? [{ volume: [{ usedBytes: 1 }, database] }, {}] : [] };
  }

  /**
   * What the file store answers: its class, as the build's postinstall made it, and the file-store probe's claim, bound;
   * and the day-2 workers' certificate signing requests.
   *
   * @param path - The path asked.
   * @returns The object, or null when the path is neither the file store's nor the signing requests'.
   */
  private filesObject_find(path: string): unknown {
    if (path === CSR_PATH) return { items: this.options.signing?.csrs_list() ?? [] };
    if (path === `/apis/storage.k8s.io/v1/storageclasses/${FILES_STORAGE_CLASS}`) return { metadata: { name: FILES_STORAGE_CLASS }, provisioner: OCI_FILES_DRIVER };
    const claim: RegExpMatchArray | null = /^\/api\/v1\/namespaces\/([^/]+)\/persistentvolumeclaims\/probe$/.exec(path);
    if (claim === null || !this.namespaces.has(claim[1])) return null;
    return { status: { phase: this.options.probeSucceeds === false ? 'Pending' : 'Bound' } };
  }

  /**
   * The cluster's nodes, as they are now.
   *
   * @returns The nodes.
   */
  private nodes_list(): ReadonlyArray<FakeNode> {
    return this.options.nodes_read?.() ?? this.options.nodes;
  }

  json_put(path: string, body: unknown): Promise<unknown> {
    const approval: RegExpMatchArray | null = new RegExp(`^${CSR_PATH}/([^/]+)/approval$`).exec(path);
    if (approval === null || this.options.signing === undefined) throw new KubeError(404, `PUT ${path}: HTTP 404 not found`);
    this.options.signing.csr_approve(approval[1]);
    this.made.push(path);
    return Promise.resolve(body);
  }

  async text_get(path: string): Promise<string> {
    if (path === '/readyz') return 'ok';
    if (/\/pods\/probe\/log$/.test(path)) return 'stratus\n';
    throw new KubeError(404, `GET ${path}: HTTP 404 not found`);
  }

  async json_post(path: string, body: unknown): Promise<unknown> {
    this.made.push(path);
    if (path === '/api/v1/namespaces') this.namespaces.add((body as { metadata: { name: string } }).metadata.name);
    return body;
  }

  async delete(path: string): Promise<void> {
    const ns: RegExpMatchArray | null = /^\/api\/v1\/namespaces\/([^/]+)$/.exec(path);
    if (ns === null || !this.namespaces.has(ns[1] as string)) throw new KubeError(404, `DELETE ${path}: HTTP 404 not found`);
    this.namespaces.delete(ns[1] as string);
    this.deleted.push(path);
  }
}

/**
 * The fake world's reach for `verify`: a healthy cluster of the given nodes,
 * the fake build's load-balancer addresses in DNS, a console that answers.
 *
 * @param nodesOf - The nodes of a cluster, from its kubeconfig's text, read again on each ask.
 * @param signingOf - Its certificate signing requests, when it holds any (the fake world's day-2 workers).
 * @returns The reach.
 *
 * @example
 * ```ts
 * const reach: VerifyReach = verifyReach_fake(() => [{ name: 'solo-cp-0', zone: 'AD-1', shape: 'VM.Standard.E5.Flex' }]);
 * ```
 */
export function verifyReach_fake(nodesOf: (kubeconfig: string) => FakeNode[], signingOf?: (kubeconfig: string) => FakeSigning): VerifyReach {
  return {
    kube_make: (kubeconfig: string): KubeApi => new FakeKube({
      nodes: nodesOf(kubeconfig), nodes_read: (): FakeNode[] => nodesOf(kubeconfig),
      ...(signingOf !== undefined ? { signing: signingOf(kubeconfig) } : {}),
    }),
    resolve: async (name: string): Promise<string[]> => [name.startsWith('api-int.') ? '10.0.0.11' : name.startsWith('api.') ? '10.0.0.10' : '10.0.0.12'],
    https_status: async (): Promise<number> => 200,
    probeTimeoutMs: 1000,
    pollMs: 0,
  };
}

/**
 * The fake world's reach: each cluster its kubeconfig names answers with the
 * hosts the fake build made as its nodes, day-2 workers among them once their
 * certificates are approved, and holds its day-2 workers' signing requests.
 *
 * @param world - The fake world.
 * @returns The reach.
 *
 * @example
 * ```ts
 * const reach: VerifyReach = worldReach_make(world);
 * ```
 */
export function worldReach_make(world: FakeBuildWorld): VerifyReach {
  const clusterName_read = (kubeconfig: string): string => /cluster-([a-z0-9-]+)/.exec(kubeconfig)?.[1] ?? '';
  return verifyReach_fake(
    (kubeconfig: string): FakeNode[] => world.hosts_now(clusterName_read(kubeconfig)).map((host): FakeNode => ({ name: host.name, zone: host.zone, shape: 'VM.Standard.E5.Flex' })),
    (kubeconfig: string): FakeSigning => ({
      csrs_list: (): unknown[] => world.dayTwo.csrs_list(clusterName_read(kubeconfig)),
      csr_approve: (name: string): void => { world.dayTwo.csr_approve(clusterName_read(kubeconfig), name); },
    }),
  );
}

/**
 * ChRIS in the fake world: each step says what the real one would have done
 * and keeps what the next reads, so a fake deploy runs through its smoke; a
 * program for CUBE's server pod is answered by a fake CUBE, as a fake VM's
 * container answers it.
 *
 * @param cube - The fake CUBE that answers programs.
 * @param jobMs - How long each of a deploy's jobs takes, so a surface can be seen drawing them.
 * @returns The work.
 *
 * @example
 * ```ts
 * const work: ChrisWork = fakeChrisWork_make(new FakeChrisVm());
 * ```
 */
export function fakeChrisWork_make(cube: VmRemote, jobMs: number = 0): ChrisWork {
  return {
    async deploy(call: ChrisCall): Promise<string> {
      const jobs = deployTasks_derive(call);
      call.tasks?.plan_take(jobs);
      for (const job of jobs) {
        call.tasks?.task_start(job.name);
        call.log(`${job.name}: ${job.what} (fake)`);
        if (jobMs > 0) await pause_wait(jobMs, call.signal);
      }
      call.log(`release ${call.release.release}: fnndsc/chris ${call.release.chartVersion} (fake)`);
      call.parts_keep?.(parts_derive(call.profile, (): boolean => true, call.berths ? true : null));
      call.porter_keep?.({ url: `https://${call.porterHost}/`, version: '0.0.0' });
      return `fnndsc/chris ${call.release.chartVersion} at https://${call.cubeHost}/api/v1/ (fake)`;
    },
    seed(call: ChrisCall): Promise<string> {
      if (call.secret_read(TEST_PASSWORD_FILE) === null) call.secret_write(TEST_PASSWORD_FILE, 'fake\n');
      return Promise.resolve(`test user ${call.release.testUser} (fake)`);
    },
    smoke(call: ChrisCall): Promise<string> {
      if (call.secret_read(TEST_PASSWORD_FILE) === null) return Promise.reject(new Error('no test user yet: the seed phase has not run'));
      return Promise.resolve(`the smoke journey passes as ${call.release.testUser} (fake)`);
    },
    adminPassword_read(): Promise<string> {
      return Promise.resolve('fake-admin-password');
    },
    cubePython_run(_call: ChrisCall, program: string): Promise<HostResult> {
      return cube.run(CUBE_PYTHON_LINE, program);
    },
    porterShell_run(_call: ChrisCall, script: string, watch?: (chunk: string) => void): Promise<HostResult> {
      return cube.run(PLUGIN_SYNC_LINE, script, watch);
    },
  };
}

/** ChRIS in the fake world, over a fake CUBE of its own. */
export const fakeChrisWork: ChrisWork = fakeChrisWork_make(new FakeChrisVm());
