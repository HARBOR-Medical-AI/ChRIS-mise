/**
 * @file The OCI wire, call by call: every method of the four wire factories
 * (`ociApi_make` with the resource calls it carries, `ociBuildApi_make`,
 * `rmApi_make`) asked once, against SDK stand-ins that record each
 * credential read, each client made (its class, the credential it signs
 * with, its region and endpoint) and each call (its client, name and
 * request), and answer canned records. The exact sequence is asserted, with
 * the records each call maps its answer to: what goes to the cloud and what
 * comes back are pinned.
 */
import { describe, it, expect, beforeAll, jest } from '@jest/globals';
import { Readable } from 'node:stream';

type Row = Record<string, unknown>;

/** How the stand-in answers one call, given the request. */
type Answer = (request: Row) => unknown;

/** What the stand-in cloud saw, in order, and what it answers. */
const world: { log: Row[]; clients: Array<{ name: string; target: Row }>; providers: number; answers: Record<string, Answer> } = {
  log: [],
  clients: [],
  providers: 0,
  answers: {},
};

/**
 * Records a call and answers it from the table.
 *
 * @param client - The index of the client asked.
 * @param call - The call's name.
 * @param request - What was asked.
 * @returns The canned answer.
 */
function call_answer(client: number, call: string, request: Row): unknown {
  world.log.push({ client, call, request });
  const answer: Answer | undefined = world.answers[call];
  if (answer === undefined) throw new Error(`the stand-in has no answer for ${call}`);
  return answer(request);
}

/**
 * A client class whose every method records and answers.
 *
 * @param name - The SDK class it stands in for.
 * @returns The class.
 */
function standIn_make(name: string): unknown {
  return class {
    constructor(options: { authenticationDetailsProvider?: { index?: number } }) {
      const target: Row = {};
      const index: number = world.clients.length;
      world.clients.push({ name, target });
      world.log.push({ made: name, client: index, provider: options.authenticationDetailsProvider?.index });
      return new Proxy(target, {
        get: (held: Row, key: string | symbol): unknown => {
          if (typeof key !== 'string') return undefined;
          if (key in held) return held[key];
          return (request: Row): unknown => call_answer(index, key, request);
        },
      });
    }
  };
}

/** A credential that records its reads. */
class ProviderStandIn {
  readonly index: number;

  constructor(configFile?: string, profile?: string) {
    this.index = world.providers;
    world.providers += 1;
    world.log.push({ provider: this.index, configFile, profile });
  }

  getTenantId(): string {
    world.log.push({ provider: this.index, read: 'getTenantId' });
    return 'tenancy';
  }

  getUser(): string {
    world.log.push({ provider: this.index, read: 'getUser' });
    return 'user';
  }

  getRegion(): { regionId: string } {
    world.log.push({ provider: this.index, read: 'getRegion' });
    return { regionId: 'home-1' };
  }
}

/** The SDK package with its client classes replaced; its models stay real. */
function sdk_standIn(name: string, clients: string[]): Row {
  return { ...(jest.requireActual(name) as Row), ...Object.fromEntries(clients.map((client: string): [string, unknown] => [client, standIn_make(client)])) };
}

jest.unstable_mockModule('oci-common', () => ({ ...(jest.requireActual('oci-common') as Row), ConfigFileAuthenticationDetailsProvider: ProviderStandIn }));
jest.unstable_mockModule('oci-identity', () => sdk_standIn('oci-identity', ['IdentityClient']));
jest.unstable_mockModule('oci-limits', () => sdk_standIn('oci-limits', ['LimitsClient']));
jest.unstable_mockModule('oci-core', () => sdk_standIn('oci-core', ['ComputeClient', 'VirtualNetworkClient', 'BlockstorageClient']));
jest.unstable_mockModule('oci-dns', () => sdk_standIn('oci-dns', ['DnsClient']));
jest.unstable_mockModule('oci-filestorage', () => sdk_standIn('oci-filestorage', ['FileStorageClient']));
jest.unstable_mockModule('oci-loadbalancer', () => sdk_standIn('oci-loadbalancer', ['LoadBalancerClient']));
jest.unstable_mockModule('oci-objectstorage', () => sdk_standIn('oci-objectstorage', ['ObjectStorageClient']));
jest.unstable_mockModule('oci-resourcesearch', () => sdk_standIn('oci-resourcesearch', ['ResourceSearchClient']));
jest.unstable_mockModule('oci-bastion', () => sdk_standIn('oci-bastion', ['BastionClient']));
jest.unstable_mockModule('oci-resourcemanager', () => sdk_standIn('oci-resourcemanager', ['ResourceManagerClient']));
jest.unstable_mockModule('oci-keymanagement', () => sdk_standIn('oci-keymanagement', ['KmsVaultClient', 'KmsManagementClient']));
jest.unstable_mockModule('oci-vault', () => sdk_standIn('oci-vault', ['VaultsClient']));
jest.unstable_mockModule('oci-secrets', () => sdk_standIn('oci-secrets', ['SecretsClient']));

const { ociApi_make } = await import('../src/cloud/oci/api.js');
const { ociKeepApi_make } = await import('../src/cloud/oci/keepApi.js');
type OciKeepApi = import('../src/cloud/oci/keepApi.js').OciKeepApi;
const { ociBuildApi_make } = await import('../src/cloud/oci/buildApi.js');
const { rmApi_make, RM_TERRAFORM_VERSION } = await import('../src/cloud/oci/rmApi.js');
type OciApi = import('../src/cloud/oci/api.js').OciApi;
type OciBuildApi = import('../src/cloud/oci/buildApi.js').OciBuildApi;
type RmApi = import('../src/cloud/oci/rmApi.js').RmApi;

/** Everything seen since the last take, and the log emptied. */
const seen_take = (): Row[] => world.log.splice(0, world.log.length);

/** Sets the stand-in's answers. */
const answers_set = (answers: Record<string, Answer>): void => { world.answers = answers; };

/** An answer, as the SDK's promise. */
const resolved = (value: unknown): Answer => async (): Promise<unknown> => value;

/** An answer that fails with a status. */
const failing = (statusCode: number): Answer => async (): Promise<never> => { throw Object.assign(new Error(`HTTP ${statusCode}`), { statusCode }); };

/**
 * A list call answering in pages: page `n` is asked with token `String(n)`.
 *
 * @param pages - Each page's items.
 * @param field - The field the list goes in.
 * @returns The answer.
 */
function paged(pages: Row[][], field: string = 'items'): Answer {
  return async (request: Row): Promise<Row> => {
    const index: number = request.page === undefined ? 0 : Number(request.page);
    return { [field]: pages[index], ...(index < pages.length - 1 ? { opcNextPage: String(index + 1) } : {}) };
  };
}

/** One call as the log holds it. */
const asked = (client: number, call: string, request: Row): Row => ({ client, call, request });

/** The clients made, by class, region and endpoint. */
const clients_list = (): Row[] => world.clients.map((client: { name: string; target: Row }): Row => ({ name: client.name, region: client.target.regionId, endpoint: client.target.endpoint }));

describe('ociApi_make: the tenancy\'s facts', () => {
  let api: OciApi;
  let base: number;

  beforeAll(() => {
    seen_take();
    base = world.clients.length;
    api = ociApi_make({ configFile: '/cfg', profile: 'P' });
  });

  it('reads the profile and its home region when made, and makes no client', () => {
    const provider: number = world.providers - 1;
    expect(seen_take()).toStrictEqual([{ provider, configFile: '/cfg', profile: 'P' }, { provider, read: 'getRegion' }]);
    expect(world.clients.length).toBe(base);
  });

  it('credential_get reads the tenancy and the user, and the region made with', () => {
    const provider: number = world.providers - 1;
    expect(api.credential_get()).toStrictEqual({ tenancyId: 'tenancy', userId: 'user', region: 'home-1' });
    expect(seen_take()).toStrictEqual([{ provider, read: 'getTenantId' }, { provider, read: 'getUser' }]);
  });

  it('tenancy_get', async () => {
    answers_set({ getTenancy: resolved({ tenancy: { name: 'T', homeRegionKey: 'IAD', freeformTags: { a: 'b' } } }) });
    expect(await api.tenancy_get('t1')).toStrictEqual({ id: 't1', name: 'T', description: '', homeRegionKey: 'IAD', freeformTags: { a: 'b' }, definedTags: {} });
    expect(seen_take()).toStrictEqual([{ made: 'IdentityClient', client: base, provider: world.providers - 1 }, asked(base, 'getTenancy', { tenancyId: 't1' })]);
  });

  it('userName_get, on the same client', async () => {
    answers_set({ getUser: resolved({ user: { name: 'someone' } }) });
    expect(await api.userName_get('u1')).toBe('someone');
    expect(seen_take()).toStrictEqual([asked(base, 'getUser', { userId: 'u1' })]);
  });

  it('compartments_list pages, sorted by name, accessible ones', async () => {
    answers_set({
      listCompartments: paged([
        [{ id: 'c1', compartmentId: 'p', name: 'one', description: 'd1', lifecycleState: 'ACTIVE', timeCreated: '2026-01-02T03:04:05Z' }],
        [{ id: 'c2', compartmentId: 'p', name: 'two', description: 'd2', lifecycleState: 'DELETED', timeCreated: '2026-02-02T00:00:00Z', freeformTags: { k: 'v' }, definedTags: { ns: { t: 1 } } }],
      ]),
    });
    expect(await api.compartments_list('p')).toStrictEqual([
      { id: 'c1', compartmentId: 'p', name: 'one', description: 'd1', lifecycleState: 'ACTIVE', timeCreated: '2026-01-02T03:04:05.000Z', freeformTags: {}, definedTags: {} },
      { id: 'c2', compartmentId: 'p', name: 'two', description: 'd2', lifecycleState: 'DELETED', timeCreated: '2026-02-02T00:00:00.000Z', freeformTags: { k: 'v' }, definedTags: { ns: { t: 1 } } },
    ]);
    const request: Row = { compartmentId: 'p', accessLevel: 'ACCESSIBLE', sortBy: 'NAME', sortOrder: 'ASC' };
    expect(seen_take()).toStrictEqual([asked(base, 'listCompartments', request), asked(base, 'listCompartments', { ...request, page: '1' })]);
  });

  it('regionSubscriptions_list keeps the ready ones, sorted', async () => {
    answers_set({ listRegionSubscriptions: resolved({ items: [{ regionName: 'b', status: 'READY' }, { regionName: 'c', status: 'IN_PROGRESS' }, { regionName: 'a', status: 'READY' }] }) });
    expect(await api.regionSubscriptions_list('t')).toStrictEqual(['a', 'b']);
    expect(seen_take()).toStrictEqual([asked(base, 'listRegionSubscriptions', { tenancyId: 't' })]);
  });

  it('availabilityDomains_list makes a client for the region asked', async () => {
    answers_set({ listAvailabilityDomains: resolved({ items: [{ name: 'AD-2' }, {}, { name: 'AD-1' }] }) });
    expect(await api.availabilityDomains_list('other-1', 't')).toStrictEqual(['AD-1', 'AD-2']);
    expect(seen_take()).toStrictEqual([{ made: 'IdentityClient', client: base + 1, provider: world.providers - 1 }, asked(base + 1, 'listAvailabilityDomains', { compartmentId: 't' })]);
  });

  it('limitServices_list pages', async () => {
    answers_set({ listServices: paged([[{ name: 'compute' }, {}], [{ name: 'block-storage' }]]) });
    expect(await api.limitServices_list('other-1', 't')).toStrictEqual(['block-storage', 'compute']);
    expect(seen_take()).toStrictEqual([
      { made: 'LimitsClient', client: base + 2, provider: world.providers - 1 },
      asked(base + 2, 'listServices', { compartmentId: 't' }),
      asked(base + 2, 'listServices', { compartmentId: 't', page: '1' }),
    ]);
  });

  it('limitValues_list pages, on the same client', async () => {
    answers_set({ listLimitValues: paged([[{ name: 'cores', scopeType: 'AD', availabilityDomain: 'AD-1', value: 8 }], [{}]]) });
    expect(await api.limitValues_list('other-1', 't', 'compute')).toStrictEqual([
      { name: 'cores', scopeType: 'AD', availabilityDomain: 'AD-1', value: 8 },
      { name: '', scopeType: '', availabilityDomain: null, value: 0 },
    ]);
    expect(seen_take()).toStrictEqual([
      asked(base + 2, 'listLimitValues', { compartmentId: 't', serviceName: 'compute' }),
      asked(base + 2, 'listLimitValues', { compartmentId: 't', serviceName: 'compute', page: '1' }),
    ]);
  });

  it('resourceAvailability_get, with and without a domain, and null when the cloud leaves a count out', async () => {
    answers_set({ getResourceAvailability: resolved({ resourceAvailability: { used: 3, available: 5 } }) });
    expect(await api.resourceAvailability_get('other-1', 't', 'compute', 'cores', 'AD-1')).toStrictEqual({ used: 3, available: 5 });
    answers_set({ getResourceAvailability: resolved({ resourceAvailability: { used: 3 } }) });
    expect(await api.resourceAvailability_get('other-1', 't', 'compute', 'cores')).toBeNull();
    expect(seen_take()).toStrictEqual([
      asked(base + 2, 'getResourceAvailability', { serviceName: 'compute', limitName: 'cores', compartmentId: 't', availabilityDomain: 'AD-1' }),
      asked(base + 2, 'getResourceAvailability', { serviceName: 'compute', limitName: 'cores', compartmentId: 't' }),
    ]);
  });

  it('shapes_list pages, and maps a flexible and a fixed shape', async () => {
    const flexible: Row = { shape: 'VM.Flex', processorDescription: 'x86', isFlexible: true, ocpuOptions: { min: 1, max: 64 }, memoryOptions: { minInGBs: 1, maxInGBs: 1024, minPerOcpuInGBs: 1, maxPerOcpuInGBs: 64 }, quotaNames: ['q'] };
    const fixed: Row = { shape: 'VM.Fixed', ocpus: 2, memoryInGBs: 16, gpus: 1, ocpuOptions: {}, memoryOptions: {} };
    answers_set({ listShapes: paged([[flexible], [fixed]]) });
    expect(await api.shapes_list('other-1', 't')).toStrictEqual([
      { shape: 'VM.Flex', processorDescription: 'x86', ocpus: null, memoryInGBs: null, gpus: 0, isFlexible: true, ocpuOptions: { min: 1, max: 64 }, memoryOptions: { minInGBs: 1, maxInGBs: 1024, minPerOcpuInGBs: 1, maxPerOcpuInGBs: 64 }, quotaNames: ['q'], raw: flexible },
      { shape: 'VM.Fixed', processorDescription: '', ocpus: 2, memoryInGBs: 16, gpus: 1, isFlexible: false, ocpuOptions: { min: 0, max: 0 }, memoryOptions: { minInGBs: 0, maxInGBs: 0 }, quotaNames: [], raw: fixed },
    ]);
    expect(seen_take()).toStrictEqual([
      { made: 'ComputeClient', client: base + 3, provider: world.providers - 1 },
      asked(base + 3, 'listShapes', { compartmentId: 't' }),
      asked(base + 3, 'listShapes', { compartmentId: 't', page: '1' }),
    ]);
  });

  it('the resource calls keep clients of their own: a second compute client for the same region', async () => {
    answers_set({ listInstances: paged([[]]) });
    expect(await api.instances_list('other-1', 'c')).toStrictEqual([]);
    expect(seen_take()).toStrictEqual([{ made: 'ComputeClient', client: base + 4, provider: world.providers - 1 }, asked(base + 4, 'listInstances', { compartmentId: 'c' })]);
  });

  it('made one client per service and region, each in its region', () => {
    expect(clients_list().slice(base)).toStrictEqual([
      { name: 'IdentityClient', region: 'home-1', endpoint: undefined },
      { name: 'IdentityClient', region: 'other-1', endpoint: undefined },
      { name: 'LimitsClient', region: 'other-1', endpoint: undefined },
      { name: 'ComputeClient', region: 'other-1', endpoint: undefined },
      { name: 'ComputeClient', region: 'other-1', endpoint: undefined },
    ]);
  });
});

describe('ociApi_make: the resource calls', () => {
  let api: OciApi;
  let base: number;
  let provider: number;
  /** The client of a class made for the resource calls, by its order of making. */
  const made = (name: string, client: number): Row => ({ made: name, client, provider });
  const stamp: Date = new Date('2026-03-04T05:06:07Z');
  const common: Row = { displayName: 'n', lifecycleState: 'AVAILABLE', timeCreated: stamp, freeformTags: { f: '1' }, definedTags: { d: { t: 'v' } } };
  const commonRecord = (model: Row, id: string): Row => ({ id, displayName: 'n', lifecycleState: 'AVAILABLE', timeCreated: '2026-03-04T05:06:07.000Z', freeformTags: { f: '1' }, definedTags: { d: { t: 'v' } }, raw: model });

  beforeAll(() => {
    api = ociApi_make();
    provider = world.providers - 1;
    seen_take();
    base = world.clients.length;
  });

  it('instances_list pages and maps the shape\'s choice and the image when given', async () => {
    const full: Row = { ...common, id: 'i1', shape: 'VM.Flex', availabilityDomain: 'AD-1', shapeConfig: { ocpus: 2, memoryInGBs: 16 }, imageId: 'img' };
    const bare: Row = { id: 'i2', shape: 'VM.Fixed', availabilityDomain: 'AD-2' };
    answers_set({ listInstances: paged([[full], [bare]]) });
    expect(await api.instances_list('r1', 'c')).toStrictEqual([
      { ...commonRecord(full, 'i1'), shape: 'VM.Flex', availabilityDomain: 'AD-1', ocpus: 2, memoryInGBs: 16, imageId: 'img' },
      { id: 'i2', displayName: '', lifecycleState: '', timeCreated: '', freeformTags: {}, definedTags: {}, raw: bare, shape: 'VM.Fixed', availabilityDomain: 'AD-2' },
    ]);
    expect(seen_take()).toStrictEqual([made('ComputeClient', base), asked(base, 'listInstances', { compartmentId: 'c' }), asked(base, 'listInstances', { compartmentId: 'c', page: '1' })]);
  });

  it('vnicAttachments_list', async () => {
    answers_set({ listVnicAttachments: paged([[{ instanceId: 'i1', vnicId: 'v1', lifecycleState: 'ATTACHED' }, { instanceId: 'i2', lifecycleState: 'ATTACHING' }]]) });
    expect(await api.vnicAttachments_list('r1', 'c')).toStrictEqual([{ instanceId: 'i1', vnicId: 'v1', lifecycleState: 'ATTACHED' }, { instanceId: 'i2', vnicId: '', lifecycleState: 'ATTACHING' }]);
    expect(seen_take()).toStrictEqual([asked(base, 'listVnicAttachments', { compartmentId: 'c' })]);
  });

  it('vnic_get', async () => {
    answers_set({ getVnic: resolved({ vnic: { privateIp: '10.0.0.2', nsgIds: ['g'] } }) });
    expect(await api.vnic_get('r1', 'v1')).toStrictEqual({ privateIp: '10.0.0.2', publicIp: null, nsgIds: ['g'] });
    answers_set({ getVnic: resolved({ vnic: { publicIp: '1.2.3.4' } }) });
    expect(await api.vnic_get('r1', 'v2')).toStrictEqual({ privateIp: null, publicIp: '1.2.3.4', nsgIds: [] });
    expect(seen_take()).toStrictEqual([made('VirtualNetworkClient', base + 1), asked(base + 1, 'getVnic', { vnicId: 'v1' }), asked(base + 1, 'getVnic', { vnicId: 'v2' })]);
  });

  it('image_get', async () => {
    answers_set({ getImage: resolved({ image: { operatingSystem: 'Canonical Ubuntu', operatingSystemVersion: '26.04' } }) });
    expect(await api.image_get('r1', 'img')).toStrictEqual({ operatingSystem: 'Canonical Ubuntu', operatingSystemVersion: '26.04' });
    expect(seen_take()).toStrictEqual([asked(base, 'getImage', { imageId: 'img' })]);
  });

  it('nsgIngress_list asks for ingress rules and reads TCP\'s ports', async () => {
    answers_set({ listNetworkSecurityGroupSecurityRules: paged([[{ source: '0.0.0.0/0', protocol: '6', tcpOptions: { destinationPortRange: { min: 22, max: 22 } } }], [{ protocol: 'all' }]]) });
    expect(await api.nsgIngress_list('r1', 'g')).toStrictEqual([{ source: '0.0.0.0/0', protocol: '6', ports: { min: 22, max: 22 } }, { source: '', protocol: 'all', ports: null }]);
    expect(seen_take()).toStrictEqual([
      asked(base + 1, 'listNetworkSecurityGroupSecurityRules', { networkSecurityGroupId: 'g', direction: 'INGRESS' }),
      asked(base + 1, 'listNetworkSecurityGroupSecurityRules', { networkSecurityGroupId: 'g', direction: 'INGRESS', page: '1' }),
    ]);
  });

  it('backupPolicy_read: none assigned, then one with its periods', async () => {
    answers_set({ getVolumeBackupPolicyAssetAssignment: resolved({ items: [] }) });
    expect(await api.backupPolicy_read('r1', 'vol')).toBeNull();
    answers_set({
      getVolumeBackupPolicyAssetAssignment: resolved({ items: [{ policyId: 'pol' }] }),
      getVolumeBackupPolicy: resolved({ volumeBackupPolicy: { displayName: 'gold', schedules: [{ period: 'ONE_DAY' }, { period: 'ONE_WEEK' }] } }),
    });
    expect(await api.backupPolicy_read('r1', 'vol')).toStrictEqual({ name: 'gold', periods: ['ONE_DAY', 'ONE_WEEK'] });
    expect(seen_take()).toStrictEqual([
      made('BlockstorageClient', base + 2),
      asked(base + 2, 'getVolumeBackupPolicyAssetAssignment', { assetId: 'vol' }),
      asked(base + 2, 'getVolumeBackupPolicyAssetAssignment', { assetId: 'vol' }),
      asked(base + 2, 'getVolumeBackupPolicy', { policyId: 'pol' }),
    ]);
  });

  it('vcns_list: its blocks, its one block, or none', async () => {
    const many: Row = { ...common, id: 'n1', cidrBlocks: ['10.0.0.0/16', '10.1.0.0/16'] };
    const one: Row = { ...common, id: 'n2', cidrBlock: '10.2.0.0/16' };
    const none: Row = { ...common, id: 'n3' };
    answers_set({ listVcns: paged([[many, one], [none]]) });
    expect(await api.vcns_list('r1', 'c')).toStrictEqual([
      { ...commonRecord(many, 'n1'), cidrBlocks: ['10.0.0.0/16', '10.1.0.0/16'] },
      { ...commonRecord(one, 'n2'), cidrBlocks: ['10.2.0.0/16'] },
      { ...commonRecord(none, 'n3'), cidrBlocks: [] },
    ]);
    expect(seen_take()).toStrictEqual([asked(base + 1, 'listVcns', { compartmentId: 'c' }), asked(base + 1, 'listVcns', { compartmentId: 'c', page: '1' })]);
  });

  it('subnets_list and nsgs_list carry their VCN', async () => {
    const subnet: Row = { ...common, id: 's1', vcnId: 'n1' };
    const group: Row = { ...common, id: 'g1', vcnId: 'n1' };
    answers_set({ listSubnets: paged([[subnet]]), listNetworkSecurityGroups: paged([[group]]) });
    expect(await api.subnets_list('r1', 'c')).toStrictEqual([{ ...commonRecord(subnet, 's1'), vcnId: 'n1' }]);
    expect(await api.nsgs_list('r1', 'c')).toStrictEqual([{ ...commonRecord(group, 'g1'), vcnId: 'n1' }]);
    expect(seen_take()).toStrictEqual([asked(base + 1, 'listSubnets', { compartmentId: 'c' }), asked(base + 1, 'listNetworkSecurityGroups', { compartmentId: 'c' })]);
  });

  it('loadBalancers_list: its addresses, shape and bandwidth when flexible', async () => {
    const flexible: Row = { ...common, id: 'lb1', ipAddresses: [{ ipAddress: '1.1.1.1' }], shapeName: 'flexible', shapeDetails: { minimumBandwidthInMbps: 10 } };
    const fixed: Row = { ...common, id: 'lb2', shapeName: '100Mbps' };
    answers_set({ listLoadBalancers: paged([[flexible], [fixed]]) });
    expect(await api.loadBalancers_list('r1', 'c')).toStrictEqual([
      { ...commonRecord(flexible, 'lb1'), ipAddresses: ['1.1.1.1'], shapeName: 'flexible', minimumMbps: 10 },
      { ...commonRecord(fixed, 'lb2'), ipAddresses: [], shapeName: '100Mbps' },
    ]);
    expect(seen_take()).toStrictEqual([
      made('LoadBalancerClient', base + 3),
      asked(base + 3, 'listLoadBalancers', { compartmentId: 'c' }),
      asked(base + 3, 'listLoadBalancers', { compartmentId: 'c', page: '1' }),
    ]);
  });

  it('volumes_list and bootVolumes_list', async () => {
    const volume: Row = { ...common, id: 'v1', sizeInGBs: 50, availabilityDomain: 'AD-1', vpusPerGB: 10 };
    const boot: Row = { ...common, id: 'b1' };
    answers_set({ listVolumes: paged([[volume]]), listBootVolumes: paged([[], [boot]]) });
    expect(await api.volumes_list('r1', 'c')).toStrictEqual([{ ...commonRecord(volume, 'v1'), sizeInGBs: 50, availabilityDomain: 'AD-1', vpusPerGB: 10 }]);
    expect(await api.bootVolumes_list('r1', 'c', 'AD-1')).toStrictEqual([{ ...commonRecord(boot, 'b1'), sizeInGBs: 0, availabilityDomain: '' }]);
    expect(seen_take()).toStrictEqual([
      asked(base + 2, 'listVolumes', { compartmentId: 'c' }),
      asked(base + 2, 'listBootVolumes', { compartmentId: 'c', availabilityDomain: 'AD-1' }),
      asked(base + 2, 'listBootVolumes', { compartmentId: 'c', availabilityDomain: 'AD-1', page: '1' }),
    ]);
  });

  it('volumeAttachments_list and bootVolumeAttachments_list', async () => {
    answers_set({
      listVolumeAttachments: paged([[{ volumeId: 'v1', instanceId: 'i1', lifecycleState: 'ATTACHED' }]]),
      listBootVolumeAttachments: paged([[{ bootVolumeId: 'b1', instanceId: 'i1', lifecycleState: 'ATTACHED' }]]),
    });
    expect(await api.volumeAttachments_list('r1', 'c')).toStrictEqual([{ volumeId: 'v1', instanceId: 'i1', lifecycleState: 'ATTACHED' }]);
    expect(await api.bootVolumeAttachments_list('r1', 'c', 'AD-1')).toStrictEqual([{ volumeId: 'b1', instanceId: 'i1', lifecycleState: 'ATTACHED' }]);
    expect(seen_take()).toStrictEqual([
      asked(base, 'listVolumeAttachments', { compartmentId: 'c' }),
      asked(base, 'listBootVolumeAttachments', { compartmentId: 'c', availabilityDomain: 'AD-1' }),
    ]);
  });

  it('namespace_get asks every time', async () => {
    answers_set({ getNamespace: resolved({ value: 'ns' }) });
    expect(await api.namespace_get('r1')).toBe('ns');
    expect(await api.namespace_get('r1')).toBe('ns');
    expect(seen_take()).toStrictEqual([made('ObjectStorageClient', base + 4), asked(base + 4, 'getNamespace', {}), asked(base + 4, 'getNamespace', {})]);
  });

  it('buckets_list asks each bucket for its id', async () => {
    const withId: Row = { name: 'b1', id: 'bucket-1', timeCreated: stamp, freeformTags: { f: '1' } };
    const withoutId: Row = { name: 'b2' };
    answers_set({
      listBuckets: paged([[{ name: 'b1' }], [{ name: 'b2' }]]),
      getBucket: async (request: Row): Promise<Row> => ({ bucket: request.bucketName === 'b1' ? withId : withoutId }),
    });
    expect(await api.buckets_list('r1', 'ns', 'c')).toStrictEqual([
      { id: 'bucket-1', displayName: 'b1', lifecycleState: 'ACTIVE', timeCreated: '2026-03-04T05:06:07.000Z', freeformTags: { f: '1' }, definedTags: {}, raw: withId },
      { id: 'ns/b2', displayName: 'b2', lifecycleState: 'ACTIVE', timeCreated: '', freeformTags: {}, definedTags: {}, raw: withoutId },
    ]);
    expect(seen_take()).toStrictEqual([
      asked(base + 4, 'listBuckets', { namespaceName: 'ns', compartmentId: 'c', fields: ['tags'] }),
      asked(base + 4, 'listBuckets', { namespaceName: 'ns', compartmentId: 'c', fields: ['tags'], page: '1' }),
      asked(base + 4, 'getBucket', { namespaceName: 'ns', bucketName: 'b1' }),
      asked(base + 4, 'getBucket', { namespaceName: 'ns', bucketName: 'b2' }),
    ]);
  });

  it('objects_list pages by the next start', async () => {
    answers_set({
      listObjects: async (request: Row): Promise<Row> => (request.start === undefined
        ? { listObjects: { objects: [{ name: 'a', size: 3, timeModified: stamp }], nextStartWith: 'b' } }
        : { listObjects: { objects: [{ name: 'b' }] } }),
    });
    expect(await api.objects_list('r1', 'ns', 'bk')).toStrictEqual([{ name: 'a', size: 3, timeModified: '2026-03-04T05:06:07.000Z' }, { name: 'b', size: 0, timeModified: '' }]);
    expect(seen_take()).toStrictEqual([
      asked(base + 4, 'listObjects', { namespaceName: 'ns', bucketName: 'bk', fields: 'name,size,timeModified' }),
      asked(base + 4, 'listObjects', { namespaceName: 'ns', bucketName: 'bk', fields: 'name,size,timeModified', start: 'b' }),
    ]);
  });

  it('pars_list', async () => {
    answers_set({ listPreauthenticatedRequests: paged([[{ name: 'l1', objectName: 'o', accessType: 'ObjectRead', timeExpires: stamp }, { name: 'l2', accessType: 'AnyObjectRead', timeExpires: stamp }]]) });
    expect(await api.pars_list('r1', 'ns', 'bk')).toStrictEqual([
      { name: 'l1', objectName: 'o', accessType: 'ObjectRead', timeExpires: '2026-03-04T05:06:07.000Z' },
      { name: 'l2', objectName: null, accessType: 'AnyObjectRead', timeExpires: '2026-03-04T05:06:07.000Z' },
    ]);
    expect(seen_take()).toStrictEqual([asked(base + 4, 'listPreauthenticatedRequests', { namespaceName: 'ns', bucketName: 'bk' })]);
  });

  it('object_get reads a node stream and a web stream', async () => {
    answers_set({ getObject: resolved({ value: Readable.from([Buffer.from('he'), 'llo']) }) });
    expect((await api.object_get('r1', 'ns', 'bk', 'o')).toString()).toBe('hello');
    answers_set({ getObject: resolved({ value: new ReadableStream({ start(controller): void { controller.enqueue(new TextEncoder().encode('web')); controller.close(); } }) }) });
    expect((await api.object_get('r1', 'ns', 'bk', 'o')).toString()).toBe('web');
    const request: Row = { namespaceName: 'ns', bucketName: 'bk', objectName: 'o' };
    expect(seen_take()).toStrictEqual([asked(base + 4, 'getObject', request), asked(base + 4, 'getObject', request)]);
  });

  it('zones_list asks the global zones, then the private ones', async () => {
    const zone: Row = { ...common, id: 'z1', name: 'a.example.org' };
    answers_set({ listZones: async (request: Row): Promise<Row> => (request.scope === 'GLOBAL' ? { items: [zone] } : { items: [] }) });
    expect(await api.zones_list('r1', 'c')).toStrictEqual([{ ...commonRecord({ ...zone, displayName: 'a.example.org' }, 'z1'), displayName: 'a.example.org' }]);
    expect(seen_take()).toStrictEqual([
      made('DnsClient', base + 5),
      asked(base + 5, 'listZones', { compartmentId: 'c', scope: 'GLOBAL' }),
      asked(base + 5, 'listZones', { compartmentId: 'c', scope: 'PRIVATE' }),
    ]);
  });

  it('zoneRecords_list pages', async () => {
    answers_set({
      getZoneRecords: async (request: Row): Promise<Row> => (request.page === undefined
        ? { recordCollection: { items: [{ domain: 'a', rtype: 'A', ttl: 300, rdata: '1.1.1.1' }] }, opcNextPage: '1' }
        : { recordCollection: { items: [{}] }, opcNextPage: '' }),
    });
    expect(await api.zoneRecords_list('r1', 'z1')).toStrictEqual([{ domain: 'a', rtype: 'A', ttl: 300, rdata: '1.1.1.1' }, { domain: '', rtype: '', ttl: 0, rdata: '' }]);
    expect(seen_take()).toStrictEqual([asked(base + 5, 'getZoneRecords', { zoneNameOrId: 'z1' }), asked(base + 5, 'getZoneRecords', { zoneNameOrId: 'z1', page: '1' })]);
  });

  it('search_list asks a structured search, a thousand at a time', async () => {
    answers_set({
      searchResources: async (request: Row): Promise<Row> => (request.page === undefined
        ? { resourceSummaryCollection: { items: [{ resourceType: 'Instance', lifecycleState: 'RUNNING', identifier: 'i1', displayName: 'vm', compartmentId: 'c', freeformTags: { a: 'b' } }] }, opcNextPage: '1' }
        : { resourceSummaryCollection: {} }),
    });
    expect(await api.search_list('r1', 'query all resources')).toStrictEqual([{ resourceType: 'Instance', lifecycleState: 'RUNNING', identifier: 'i1', displayName: 'vm', compartmentId: 'c', freeformTags: { a: 'b' } }]);
    const request: Row = { searchDetails: { type: 'Structured', query: 'query all resources' }, limit: 1000 };
    expect(seen_take()).toStrictEqual([made('ResourceSearchClient', base + 6), asked(base + 6, 'searchResources', request), asked(base + 6, 'searchResources', { ...request, page: '1' })]);
  });

  it('a second region makes clients of its own', async () => {
    answers_set({ getNamespace: resolved({ value: 'ns' }) });
    await api.namespace_get('r2');
    expect(seen_take()).toStrictEqual([made('ObjectStorageClient', base + 7), asked(base + 7, 'getNamespace', {})]);
    expect(clients_list().slice(base)).toStrictEqual([
      { name: 'ComputeClient', region: 'r1', endpoint: undefined },
      { name: 'VirtualNetworkClient', region: 'r1', endpoint: undefined },
      { name: 'BlockstorageClient', region: 'r1', endpoint: undefined },
      { name: 'LoadBalancerClient', region: 'r1', endpoint: undefined },
      { name: 'ObjectStorageClient', region: 'r1', endpoint: undefined },
      { name: 'DnsClient', region: 'r1', endpoint: undefined },
      { name: 'ResourceSearchClient', region: 'r1', endpoint: undefined },
      { name: 'ObjectStorageClient', region: 'r2', endpoint: undefined },
    ]);
  });

  it('fileSystemBytes_read: what File Storage last counted', async () => {
    answers_set({ getFileSystem: resolved({ fileSystem: { meteredBytes: 24_576 } }) });
    expect(await api.fileSystemBytes_read('r1', 'fs')).toBe(24_576);
    expect(seen_take()).toStrictEqual([made('FileStorageClient', base + 8), asked(base + 8, 'getFileSystem', { fileSystemId: 'fs' })]);
  });
});

describe('ociBuildApi_make', () => {
  let build: OciBuildApi;
  let base: number;
  let provider: number;
  /** The clients, in the order the build makes them. */
  const IDENT: number = 0;
  const LIMIT: number = 1;
  const DNS: number = 2;
  const STORE: number = 3;
  const BLOCKS: number = 4;
  const NETWORK: number = 5;
  const BASTIONS: number = 6;
  const COMPUTE: number = 7;
  const on = (client: number, call: string, request: Row): Row => asked(base + client, call, request);
  const ACTIVE_ALL: Row = { compartmentId: 'tenancy', compartmentIdInSubtree: true, lifecycleState: 'ACTIVE', page: undefined };

  beforeAll(() => {
    seen_take();
    base = world.clients.length;
    build = ociBuildApi_make({ configFile: '/cfg', profile: 'P', region: 'r1' });
    provider = world.providers - 1;
  });

  it('makes its clients in order, each in the region, then reads the tenancy', () => {
    const made = (name: string, client: number): Row => ({ made: name, client: base + client, provider });
    expect(seen_take()).toStrictEqual([
      { provider, configFile: '/cfg', profile: 'P' },
      made('IdentityClient', IDENT), made('LimitsClient', LIMIT), made('DnsClient', DNS), made('ObjectStorageClient', STORE),
      made('BlockstorageClient', BLOCKS), made('VirtualNetworkClient', NETWORK), made('BastionClient', BASTIONS), made('ComputeClient', COMPUTE),
      { provider, read: 'getTenantId' },
    ]);
    expect(clients_list().slice(base).map((client: Row): unknown => client.region)).toStrictEqual(Array(8).fill('r1'));
  });

  it('tenancy_get and compartmentState_get', async () => {
    answers_set({ getTenancy: resolved({ tenancy: { name: 'T' } }), getCompartment: resolved({ compartment: { lifecycleState: 'ACTIVE' } }) });
    expect(await build.tenancy_get()).toStrictEqual({ id: 'tenancy', name: 'T' });
    expect(await build.compartmentState_get('c')).toBe('ACTIVE');
    expect(seen_take()).toStrictEqual([on(IDENT, 'getTenancy', { tenancyId: 'tenancy' }), on(IDENT, 'getCompartment', { compartmentId: 'c' })]);
  });

  it('zoneCompartment_find walks the root, then each active compartment, until a zone of the name is there', async () => {
    answers_set({
      listCompartments: resolved({ items: [{ id: 'c1' }, { name: 'no id' }, { id: 'c2' }] }),
      listZones: async (request: Row): Promise<Row> => ({ items: request.compartmentId === 'c1' ? [{ name: 'z' }] : [] }),
    });
    expect(await build.zoneCompartment_find('z')).toBe('c1');
    answers_set({ listCompartments: resolved({ items: [] }), listZones: resolved({ items: [] }) });
    expect(await build.zoneCompartment_find('z')).toBeNull();
    expect(seen_take()).toStrictEqual([
      on(IDENT, 'listCompartments', ACTIVE_ALL),
      on(DNS, 'listZones', { compartmentId: 'tenancy', name: 'z', page: undefined }),
      on(DNS, 'listZones', { compartmentId: 'c1', name: 'z', page: undefined }),
      on(IDENT, 'listCompartments', ACTIVE_ALL),
      on(DNS, 'listZones', { compartmentId: 'tenancy', name: 'z', page: undefined }),
    ]);
  });

  it('zoneNames_list gathers every zone\'s name once, sorted', async () => {
    answers_set({
      listCompartments: resolved({ items: [{ id: 'c1' }] }),
      listZones: async (request: Row): Promise<Row> => ({ items: request.compartmentId === 'c1' ? [{ name: 'b' }, { name: 'a' }] : [{ name: 'b' }, {}] }),
    });
    expect(await build.zoneNames_list()).toStrictEqual(['a', 'b']);
    expect(seen_take()).toStrictEqual([
      on(IDENT, 'listCompartments', ACTIVE_ALL),
      on(DNS, 'listZones', { compartmentId: 'tenancy', page: undefined }),
      on(DNS, 'listZones', { compartmentId: 'c1', page: undefined }),
    ]);
  });

  it('tagNamespaceCompartment_find', async () => {
    answers_set({
      listCompartments: resolved({ items: [{ id: 'c1' }] }),
      listTagNamespaces: async (request: Row): Promise<Row> => ({ items: request.compartmentId === 'c1' ? [{ name: 'harbor' }] : [{ name: 'other' }] }),
    });
    expect(await build.tagNamespaceCompartment_find('harbor')).toBe('c1');
    expect(await build.tagNamespaceCompartment_find('none')).toBeNull();
    expect(seen_take()).toStrictEqual([
      on(IDENT, 'listCompartments', ACTIVE_ALL),
      on(IDENT, 'listTagNamespaces', { compartmentId: 'tenancy', page: undefined }),
      on(IDENT, 'listTagNamespaces', { compartmentId: 'c1', page: undefined }),
      on(IDENT, 'listCompartments', ACTIVE_ALL),
      on(IDENT, 'listTagNamespaces', { compartmentId: 'tenancy', page: undefined }),
      on(IDENT, 'listTagNamespaces', { compartmentId: 'c1', page: undefined }),
    ]);
  });

  it('compartmentChild_ensure: one there, then one made', async () => {
    answers_set({ listCompartments: resolved({ items: [{ id: 'k', name: 'kid' }] }), createCompartment: resolved({ compartment: { id: 'new' } }) });
    expect(await build.compartmentChild_ensure('p', 'kid', 'd', { t: '1' })).toStrictEqual({ id: 'k', made: false });
    expect(await build.compartmentChild_ensure('p', 'other', 'd', { t: '1' })).toStrictEqual({ id: 'new', made: true });
    const list: Row = on(IDENT, 'listCompartments', { compartmentId: 'p', lifecycleState: 'ACTIVE', page: undefined });
    expect(seen_take()).toStrictEqual([list, list, on(IDENT, 'createCompartment', { createCompartmentDetails: { compartmentId: 'p', name: 'other', description: 'd', freeformTags: { t: '1' } } })]);
  });

  it('tag_exists: no namespace, a tag there, a tag not there, and another failure', async () => {
    answers_set({ listTagNamespaces: resolved({ items: [{ name: 'harbor' }] }) });
    expect(await build.tag_exists('c', 'harbor', 'cluster')).toBe(false);
    answers_set({ listTagNamespaces: resolved({ items: [{ name: 'harbor', id: 'space' }] }), getTag: resolved({}) });
    expect(await build.tag_exists('c', 'harbor', 'cluster')).toBe(true);
    answers_set({ listTagNamespaces: resolved({ items: [{ name: 'harbor', id: 'space' }] }), getTag: failing(404) });
    expect(await build.tag_exists('c', 'harbor', 'cluster')).toBe(false);
    answers_set({ listTagNamespaces: resolved({ items: [{ name: 'harbor', id: 'space' }] }), getTag: failing(500) });
    await expect(build.tag_exists('c', 'harbor', 'cluster')).rejects.toThrow('HTTP 500');
    const list: Row = on(IDENT, 'listTagNamespaces', { compartmentId: 'c', lifecycleState: 'ACTIVE', page: undefined });
    const tag: Row = on(IDENT, 'getTag', { tagNamespaceId: 'space', tagName: 'cluster' });
    expect(seen_take()).toStrictEqual([list, list, tag, list, tag, list, tag]);
  });

  it('limitFree_get', async () => {
    answers_set({ getResourceAvailability: resolved({ resourceAvailability: { available: 2 } }) });
    expect(await build.limitFree_get('load-balancer', 'lb-flexible-count')).toBe(2);
    answers_set({ getResourceAvailability: resolved({ resourceAvailability: {} }) });
    expect(await build.limitFree_get('load-balancer', 'lb-flexible-count')).toBeNull();
    const request: Row = on(LIMIT, 'getResourceAvailability', { serviceName: 'load-balancer', limitName: 'lb-flexible-count', compartmentId: 'tenancy' });
    expect(seen_take()).toStrictEqual([request, request]);
  });

  it('zoneNameservers_get drops the trailing dot and sorts', async () => {
    answers_set({ getZone: resolved({ zone: { nameservers: [{ hostname: 'ns2.example.' }, { hostname: 'ns1.example' }] } }) });
    expect(await build.zoneNameservers_get('z', 'c')).toStrictEqual(['ns1.example', 'ns2.example']);
    answers_set({ getZone: resolved({ zone: {} }) });
    expect(await build.zoneNameservers_get('z', 'c')).toStrictEqual([]);
    const request: Row = on(DNS, 'getZone', { zoneNameOrId: 'z', compartmentId: 'c' });
    expect(seen_take()).toStrictEqual([request, request]);
  });

  it('bucket_ensure reads the namespace once, then: one there, one made, and another failure', async () => {
    answers_set({ getNamespace: resolved({ value: 'ns' }), getBucket: resolved({ bucket: {} }) });
    await build.bucket_ensure('bk', 'c');
    answers_set({ getBucket: failing(404), createBucket: resolved({}) });
    await build.bucket_ensure('bk', 'c');
    answers_set({ getBucket: failing(403) });
    await expect(build.bucket_ensure('bk', 'c')).rejects.toThrow('HTTP 403');
    const get: Row = on(STORE, 'getBucket', { namespaceName: 'ns', bucketName: 'bk' });
    expect(seen_take()).toStrictEqual([
      on(STORE, 'getNamespace', { compartmentId: 'tenancy' }),
      get,
      get,
      on(STORE, 'createBucket', { namespaceName: 'ns', createBucketDetails: { name: 'bk', compartmentId: 'c', publicAccessType: 'NoPublicAccess', storageTier: 'Standard' } }),
      get,
    ]);
  });

  it('object_put, with and without a length', async () => {
    answers_set({ putObject: resolved({}) });
    const body: Buffer = Buffer.from('x');
    await build.object_put('bk', 'o', body, 1);
    await build.object_put('bk', 'o', body);
    expect(seen_take()).toStrictEqual([
      on(STORE, 'putObject', { namespaceName: 'ns', bucketName: 'bk', objectName: 'o', putObjectBody: body, contentLength: 1 }),
      on(STORE, 'putObject', { namespaceName: 'ns', bucketName: 'bk', objectName: 'o', putObjectBody: body }),
    ]);
  });

  it('object_delete: one gone is no error, another failure is', async () => {
    answers_set({ deleteObject: failing(404) });
    await build.object_delete('bk', 'o');
    answers_set({ deleteObject: failing(500) });
    await expect(build.object_delete('bk', 'o')).rejects.toThrow('HTTP 500');
    const request: Row = on(STORE, 'deleteObject', { namespaceName: 'ns', bucketName: 'bk', objectName: 'o' });
    expect(seen_take()).toStrictEqual([request, request]);
  });

  it('link_create: the full path, or the region\'s address and the access URI', async () => {
    const expires: Date = new Date('2026-05-01T00:00:00Z');
    answers_set({ createPreauthenticatedRequest: resolved({ preauthenticatedRequest: { id: 'l1', fullPath: 'https://full', accessUri: '/p/x' } }) });
    expect(await build.link_create('bk', 'o', 'link', expires)).toStrictEqual({ id: 'l1', url: 'https://full' });
    answers_set({ createPreauthenticatedRequest: resolved({ preauthenticatedRequest: { id: 'l2', accessUri: '/p/y' } }) });
    expect(await build.link_create('bk', 'o', 'link', expires)).toStrictEqual({ id: 'l2', url: 'https://objectstorage.r1.oraclecloud.com/p/y' });
    const request: Row = on(STORE, 'createPreauthenticatedRequest', { namespaceName: 'ns', bucketName: 'bk', createPreauthenticatedRequestDetails: { name: 'link', objectName: 'o', accessType: 'ObjectRead', timeExpires: expires } });
    expect(seen_take()).toStrictEqual([request, request]);
  });

  it('link_delete', async () => {
    answers_set({ deletePreauthenticatedRequest: failing(404) });
    await build.link_delete('bk', 'l1');
    answers_set({ deletePreauthenticatedRequest: failing(409) });
    await expect(build.link_delete('bk', 'l1')).rejects.toThrow('HTTP 409');
    const request: Row = on(STORE, 'deletePreauthenticatedRequest', { namespaceName: 'ns', bucketName: 'bk', parId: 'l1' });
    expect(seen_take()).toStrictEqual([request, request]);
  });

  it('record_upsert and record_delete', async () => {
    answers_set({ updateRRSet: resolved({}), deleteRRSet: failing(404) });
    await build.record_upsert('z', 'api.z', '1.2.3.4', 'c');
    await build.record_delete('z', 'api.z', 'c');
    answers_set({ deleteRRSet: failing(500) });
    await expect(build.record_delete('z', 'api.z', 'c')).rejects.toThrow('HTTP 500');
    const removed: Row = on(DNS, 'deleteRRSet', { zoneNameOrId: 'z', domain: 'api.z', rtype: 'A', compartmentId: 'c' });
    expect(seen_take()).toStrictEqual([
      on(DNS, 'updateRRSet', { zoneNameOrId: 'z', domain: 'api.z', rtype: 'A', compartmentId: 'c', updateRRSetDetails: { items: [{ domain: 'api.z', rtype: 'A', rdata: '1.2.3.4', ttl: 300 }] } }),
      removed,
      removed,
    ]);
  });

  it('publicIp_assign', async () => {
    answers_set({ updatePublicIp: resolved({}) });
    await build.publicIp_assign('pub', 'priv');
    expect(seen_take()).toStrictEqual([on(NETWORK, 'updatePublicIp', { publicIpId: 'pub', updatePublicIpDetails: { privateIpId: 'priv' } })]);
  });

  it('bastionSession_create and bastionSession_state', async () => {
    answers_set({ createSession: resolved({ session: { id: 'sess' } }), getSession: resolved({ session: { lifecycleState: 'ACTIVE' } }) });
    expect(await build.bastionSession_create({ bastionId: 'b', privateIp: '10.0.0.2', port: 22, publicKey: 'ssh-ed25519 K', ttlSeconds: 1800, name: 'n' })).toBe('sess');
    expect(await build.bastionSession_state('sess')).toBe('ACTIVE');
    expect(seen_take()).toStrictEqual([
      on(BASTIONS, 'createSession', {
        createSessionDetails: {
          bastionId: 'b', displayName: 'n', keyType: 'PUB', keyDetails: { publicKeyContent: 'ssh-ed25519 K' },
          targetResourceDetails: { sessionType: 'PORT_FORWARDING', targetResourcePrivateIpAddress: '10.0.0.2', targetResourcePort: 22 },
          sessionTtlInSeconds: 1800,
        },
      }),
      on(BASTIONS, 'getSession', { sessionId: 'sess' }),
    ]);
  });

  it('volume_delete', async () => {
    answers_set({ deleteVolume: failing(404) });
    await build.volume_delete('v');
    answers_set({ deleteVolume: failing(500) });
    await expect(build.volume_delete('v')).rejects.toThrow('HTTP 500');
    expect(seen_take()).toStrictEqual([on(BLOCKS, 'deleteVolume', { volumeId: 'v' }), on(BLOCKS, 'deleteVolume', { volumeId: 'v' })]);
  });

  it('volumes_list leaves out the gone and the unnamed, and flattens tags', async () => {
    answers_set({
      listAllVolumes: (): AsyncGenerator<Row> => (async function* (): AsyncGenerator<Row> {
        yield { id: 'v1', displayName: 'one', lifecycleState: 'AVAILABLE', freeformTags: { a: '1' }, definedTags: { ns: { b: 2 } } };
        yield { id: 'v2', lifecycleState: 'TERMINATED' };
        yield { id: 'v3', lifecycleState: 'Terminating' };
        yield { lifecycleState: 'AVAILABLE' };
        yield { id: 'v4' };
      })(),
    });
    expect(await build.volumes_list('c')).toStrictEqual([{ id: 'v1', name: 'one', tags: { a: '1', 'ns.b': '2' } }, { id: 'v4', name: 'v4', tags: {} }]);
    expect(seen_take()).toStrictEqual([on(BLOCKS, 'listAllVolumes', { compartmentId: 'c' })]);
  });

  it('compartment_describe: under the root, and under another', async () => {
    answers_set({ getCompartment: resolved({ compartment: { name: 'c', compartmentId: 'tenancy', freeformTags: { a: '1' } } }) });
    expect(await build.compartment_describe('c')).toStrictEqual({ name: 'c', parentName: null, tags: { a: '1' } });
    answers_set({ getCompartment: async (request: Row): Promise<Row> => ({ compartment: request.compartmentId === 'c' ? { name: 'c', compartmentId: 'p' } : { name: 'parent' } }) });
    expect(await build.compartment_describe('c')).toStrictEqual({ name: 'c', parentName: 'parent', tags: {} });
    expect(seen_take()).toStrictEqual([
      on(IDENT, 'getCompartment', { compartmentId: 'c' }),
      on(IDENT, 'getCompartment', { compartmentId: 'c' }),
      on(IDENT, 'getCompartment', { compartmentId: 'p' }),
    ]);
  });

  it('compartment_tagRemove and compartment_tagSet write only when the tag changes', async () => {
    answers_set({ getCompartment: resolved({ compartment: { freeformTags: { a: '1', b: '2' } } }), updateCompartment: resolved({}) });
    await build.compartment_tagRemove('c', 'z');
    await build.compartment_tagRemove('c', 'a');
    await build.compartment_tagSet('c', 'b', '2');
    await build.compartment_tagSet('c', 'b', '3');
    const get: Row = on(IDENT, 'getCompartment', { compartmentId: 'c' });
    expect(seen_take()).toStrictEqual([
      get,
      get,
      on(IDENT, 'updateCompartment', { compartmentId: 'c', updateCompartmentDetails: { freeformTags: { b: '2' } } }),
      get,
      get,
      on(IDENT, 'updateCompartment', { compartmentId: 'c', updateCompartmentDetails: { freeformTags: { a: '1', b: '3' } } }),
    ]);
  });

  it('instance_tagsMerge writes only when a tag differs, keeping the others', async () => {
    answers_set({ getInstance: resolved({ instance: { freeformTags: { a: '1', b: '2' } } }), updateInstance: resolved({}) });
    await build.instance_tagsMerge('i', { a: '1' });
    await build.instance_tagsMerge('i', { b: '3', c: '4' });
    const get: Row = on(COMPUTE, 'getInstance', { instanceId: 'i' });
    expect(seen_take()).toStrictEqual([get, get, on(COMPUTE, 'updateInstance', { instanceId: 'i', updateInstanceDetails: { freeformTags: { a: '1', b: '3', c: '4' } } })]);
  });

  it('compartment_delete', async () => {
    answers_set({ deleteCompartment: failing(404) });
    await build.compartment_delete('c');
    answers_set({ deleteCompartment: failing(409) });
    await expect(build.compartment_delete('c')).rejects.toThrow('HTTP 409');
    expect(seen_take()).toStrictEqual([on(IDENT, 'deleteCompartment', { compartmentId: 'c' }), on(IDENT, 'deleteCompartment', { compartmentId: 'c' })]);
  });

  it('bucket_remove: not there, in another compartment, a failed read, and one emptied and removed', async () => {
    answers_set({ getBucket: failing(404) });
    expect(await build.bucket_remove('bk', 'c')).toBe(false);
    answers_set({ getBucket: failing(500) });
    await expect(build.bucket_remove('bk', 'c')).rejects.toThrow('HTTP 500');
    answers_set({ getBucket: resolved({ bucket: { compartmentId: 'other' } }) });
    expect(await build.bucket_remove('bk', 'c')).toBe(false);
    answers_set({
      getBucket: resolved({ bucket: { compartmentId: 'c' } }),
      listObjects: async (request: Row): Promise<Row> => (request.start === undefined
        ? { listObjects: { objects: [{ name: 'o1' }, {}], nextStartWith: 'o2' } }
        : { listObjects: { nextStartWith: '' } }),
      deleteObject: resolved({}),
      listPreauthenticatedRequests: async (request: Row): Promise<Row> => (request.page === undefined ? { items: [{ id: 'l1' }, {}], opcNextPage: '1' } : {}),
      deletePreauthenticatedRequest: resolved({}),
      deleteBucket: resolved({}),
    });
    expect(await build.bucket_remove('bk', 'c')).toBe(true);
    const get: Row = on(STORE, 'getBucket', { namespaceName: 'ns', bucketName: 'bk' });
    expect(seen_take()).toStrictEqual([
      get, get, get, get,
      on(STORE, 'listObjects', { namespaceName: 'ns', bucketName: 'bk', fields: 'name' }),
      on(STORE, 'deleteObject', { namespaceName: 'ns', bucketName: 'bk', objectName: 'o1' }),
      on(STORE, 'listObjects', { namespaceName: 'ns', bucketName: 'bk', fields: 'name', start: 'o2' }),
      on(STORE, 'listPreauthenticatedRequests', { namespaceName: 'ns', bucketName: 'bk', page: undefined }),
      on(STORE, 'listPreauthenticatedRequests', { namespaceName: 'ns', bucketName: 'bk', page: '1' }),
      on(STORE, 'deletePreauthenticatedRequest', { namespaceName: 'ns', bucketName: 'bk', parId: 'l1' }),
      on(STORE, 'deleteBucket', { namespaceName: 'ns', bucketName: 'bk' }),
    ]);
  });

  it('made no client after the first eight, and read the namespace once', () => {
    expect(world.clients.length).toBe(base + 8);
  });
});

describe('rmApi_make', () => {
  let rm: RmApi;
  let base: number;
  const on = (call: string, request: Row): Row => asked(base, call, request);

  beforeAll(() => {
    seen_take();
    base = world.clients.length;
    rm = rmApi_make({ configFile: '/cfg', profile: 'P', region: 'r1' });
  });

  it('makes one client in the region', () => {
    const provider: number = world.providers - 1;
    expect(seen_take()).toStrictEqual([{ provider, configFile: '/cfg', profile: 'P' }, { made: 'ResourceManagerClient', client: base, provider }]);
    expect(clients_list().slice(base)).toStrictEqual([{ name: 'ResourceManagerClient', region: 'r1', endpoint: undefined }]);
  });

  it('stack_create', async () => {
    answers_set({ createStack: resolved({ stack: { id: 's1', displayName: 'st', lifecycleState: 'ACTIVE', compartmentId: 'c', variables: { v: '1' } } }) });
    expect(await rm.stack_create({ compartmentId: 'c', displayName: 'st', description: 'd', zipBase64: 'WklQ', variables: { v: '1' }, tags: { t: '1' } }))
      .toStrictEqual({ id: 's1', displayName: 'st', state: 'ACTIVE', compartmentId: 'c', variables: { v: '1' } });
    expect(seen_take()).toStrictEqual([on('createStack', {
      createStackDetails: {
        compartmentId: 'c', displayName: 'st', description: 'd',
        configSource: { configSourceType: 'ZIP_UPLOAD', zipFileBase64Encoded: 'WklQ' },
        variables: { v: '1' }, terraformVersion: RM_TERRAFORM_VERSION, freeformTags: { t: '1' },
      },
    })]);
  });

  it('stack_update: the zip and the variables, or neither', async () => {
    answers_set({ updateStack: resolved({}) });
    await rm.stack_update('s1', { zipBase64: 'WklQ', variables: { v: '2' } });
    await rm.stack_update('s1', {});
    expect(seen_take()).toStrictEqual([
      on('updateStack', { stackId: 's1', updateStackDetails: { configSource: { configSourceType: 'ZIP_UPLOAD', zipFileBase64Encoded: 'WklQ' }, variables: { v: '2' } } }),
      on('updateStack', { stackId: 's1', updateStackDetails: {} }),
    ]);
  });

  it('stack_get maps a bare stack', async () => {
    answers_set({ getStack: resolved({ stack: {} }) });
    expect(await rm.stack_get('s1')).toStrictEqual({ id: '', displayName: '', state: 'UNKNOWN', compartmentId: '', variables: {} });
    expect(seen_take()).toStrictEqual([on('getStack', { stackId: 's1' })]);
  });

  it('stacks_tagged keeps the stacks carrying the tag', async () => {
    answers_set({
      listAllStacks: (): AsyncGenerator<Row> => (async function* (): AsyncGenerator<Row> {
        yield { id: 's1', displayName: 'one', lifecycleState: 'ACTIVE', compartmentId: 'c', freeformTags: { cluster: 'a' } };
        yield { id: 's2', freeformTags: { other: 'b' } };
        yield { id: 's3' };
      })(),
    });
    expect(await rm.stacks_tagged('c', 'cluster')).toStrictEqual([{ id: 's1', displayName: 'one', state: 'ACTIVE', compartmentId: 'c', variables: {}, tagValue: 'a' }]);
    expect(seen_take()).toStrictEqual([on('listAllStacks', { compartmentId: 'c' })]);
  });

  it('job_create, for each operation', async () => {
    answers_set({ createJob: resolved({ job: { id: 'j1', lifecycleState: 'ACCEPTED' } }) });
    expect(await rm.job_create('s1', { kind: 'plan' }, 'p')).toStrictEqual({ id: 'j1', state: 'ACCEPTED' });
    await rm.job_create('s1', { kind: 'apply', planJobId: 'j0' }, 'a');
    await rm.job_create('s1', { kind: 'destroy' }, 'd');
    const job = (displayName: string, jobOperationDetails: Row): Row => on('createJob', { createJobDetails: { stackId: 's1', displayName, jobOperationDetails } });
    expect(seen_take()).toStrictEqual([
      job('p', { operation: 'PLAN' }),
      job('a', { operation: 'APPLY', executionPlanStrategy: 'FROM_PLAN_JOB_ID', executionPlanJobId: 'j0' }),
      job('d', { operation: 'DESTROY', executionPlanStrategy: 'AUTO_APPROVED' }),
    ]);
  });

  it('job_get carries a failure, and job_cancel is never forced', async () => {
    answers_set({ getJob: resolved({ job: { id: 'j1', lifecycleState: 'FAILED', failureDetails: { message: 'boom' } } }), cancelJob: resolved({}) });
    expect(await rm.job_get('j1')).toStrictEqual({ id: 'j1', state: 'FAILED', failure: 'boom' });
    await rm.job_cancel('j1');
    expect(seen_take()).toStrictEqual([on('getJob', { jobId: 'j1' }), on('cancelJob', { jobId: 'j1', isForced: false })]);
  });

  it('jobLog_read: text, nothing yet, a node stream and a web stream', async () => {
    answers_set({ getJobLogsContent: resolved({ value: 'a\n\nb\n' }) });
    expect(await rm.jobLog_read('j1')).toStrictEqual(['a', 'b']);
    answers_set({ getJobLogsContent: resolved({}) });
    expect(await rm.jobLog_read('j1')).toStrictEqual([]);
    answers_set({ getJobLogsContent: resolved({ value: Readable.from([Buffer.from('c\n'), 'd']) }) });
    expect(await rm.jobLog_read('j1')).toStrictEqual(['c', 'd']);
    answers_set({ getJobLogsContent: resolved({ value: new ReadableStream({ start(controller): void { controller.enqueue(new TextEncoder().encode('e')); controller.close(); } }) }) });
    expect(await rm.jobLog_read('j1')).toStrictEqual(['e']);
    let readStep: number = 0;
    answers_set({ getJobLogsContent: resolved({ value: { getReader: () => ({ read: async () => (readStep++ === 0 ? { done: false, value: new TextEncoder().encode('f\n') } : { done: true, value: undefined }) }) } }) });
    expect(await rm.jobLog_read('j1')).toStrictEqual(['f']);
    answers_set({ getJobLogsContent: resolved({ value: {} }) });
    expect(await rm.jobLog_read('j1')).toStrictEqual(['[object Object]']);
    answers_set({ getJobLogsContent: resolved({ value: 42 }) });
    expect(await rm.jobLog_read('j1')).toStrictEqual(['42']);
    const request: Row = on('getJobLogsContent', { jobId: 'j1' });
    expect(seen_take()).toStrictEqual([request, request, request, request, request, request, request]);
  });

  it('jobPlan_read asks for JSON', async () => {
    answers_set({ getJobTfPlan: resolved({ value: '{"planned":1}' }) });
    expect(await rm.jobPlan_read('j1')).toStrictEqual({ planned: 1 });
    expect(seen_take()).toStrictEqual([on('getJobTfPlan', { jobId: 'j1', tfPlanFormat: 'JSON' })]);
  });

  it('jobPlan_read refuses a plan that is no JSON by the job, never quoting it', async () => {
    answers_set({ getJobTfPlan: resolved({ value: '{"secret":"MARKER-PLAN-91c2"' }) });
    const error: unknown = await rm.jobPlan_read('j1').catch((caught: unknown): unknown => caught);
    expect((error as Error).message).toMatch(/^job j1: plan: /);
    expect((error as Error).message).not.toContain('MARKER-PLAN');
    seen_take();
  });

  it('stackResources_count and stackOutputs_read read the state', async () => {
    const state: Row = {
      resources: [{ mode: 'managed', instances: [{}, {}] }, { mode: 'data', instances: [{}] }, { mode: 'managed' }],
      outputs: { text: { value: 'x' }, number: { value: 3 }, none: { value: null }, absent: {} },
    };
    answers_set({ getStackTfState: resolved({ value: JSON.stringify(state) }) });
    expect(await rm.stackResources_count('s1')).toBe(3);
    expect(await rm.stackOutputs_read('s1')).toStrictEqual({ text: 'x', number: '3' });
    answers_set({ getStackTfState: resolved({ value: '{}' }) });
    expect(await rm.stackResources_count('s1')).toBe(0);
    expect(await rm.stackOutputs_read('s1')).toStrictEqual({});
    const request: Row = on('getStackTfState', { stackId: 's1' });
    expect(seen_take()).toStrictEqual([request, request, request, request]);
  });

  it('stack_delete: one gone is no error', async () => {
    answers_set({ deleteStack: failing(404) });
    await rm.stack_delete('s1');
    answers_set({ deleteStack: failing(409) });
    await expect(rm.stack_delete('s1')).rejects.toThrow('HTTP 409');
    expect(seen_take()).toStrictEqual([on('deleteStack', { stackId: 's1' }), on('deleteStack', { stackId: 's1' })]);
  });

  it('jobOutputs_read pages', async () => {
    answers_set({
      listJobOutputs: async (request: Row): Promise<Row> => (request.page === undefined
        ? { jobOutputsCollection: { items: [{ outputName: 'url', outputValue: 'https://x' }, { outputValue: 'nameless' }] }, opcNextPage: '1' }
        : { jobOutputsCollection: { items: [{ outputName: 'empty' }] }, opcNextPage: '' }),
    });
    expect(await rm.jobOutputs_read('j1')).toStrictEqual({ url: 'https://x', empty: '' });
    expect(seen_take()).toStrictEqual([on('listJobOutputs', { jobId: 'j1' }), on('listJobOutputs', { jobId: 'j1', page: '1' })]);
  });
});

describe('ociKeepApi_make', () => {
  let base: number;
  let provider: number;
  let pauseReads: number;
  /** The clients, in the order the keep makes them. */
  const VAULTS: number = 0;
  const SECRETS: number = 1;
  const BUNDLES: number = 2;
  const on = (client: number, call: string, request: Row): Row => asked(base + client, call, request);
  const VAULT: Row = { id: 'vault-1', displayName: 'mise', lifecycleState: 'ACTIVE', managementEndpoint: 'https://kms' };
  const listVaults: Row = { compartmentId: 'tenancy', page: undefined };
  const listKeys: Row = { compartmentId: 'tenancy', page: undefined };
  const bundle: Row = { secretName: 'store', vaultId: 'vault-1' };

  /** Answers a call from a queue, the last answer standing once the queue runs out. */
  const queued = (answers: Answer[]): Answer => (request: Row): unknown => (answers.length > 1 ? answers.shift() as Answer : answers[0])(request);

  /** The keep, with a pause that only records, its option counted as read. */
  const keep_make = (): OciKeepApi => {
    seen_take();
    base = world.clients.length;
    pauseReads = 0;
    const options: Row = { region: 'r1' };
    Object.defineProperty(options, 'pause', {
      get: (): ((ms: number) => Promise<void>) => {
        pauseReads += 1;
        return async (ms: number): Promise<void> => { world.log.push({ pause: ms }); };
      },
    });
    const made: OciKeepApi = ociKeepApi_make(options as unknown as Parameters<typeof ociKeepApi_make>[0]);
    provider = world.providers - 1;
    return made;
  };

  it('makes its three clients in the region, then reads the tenancy and the pause once', () => {
    keep_make();
    expect(seen_take()).toStrictEqual([
      { provider, configFile: undefined, profile: undefined },
      { made: 'KmsVaultClient', client: base + VAULTS, provider },
      { made: 'VaultsClient', client: base + SECRETS, provider },
      { made: 'SecretsClient', client: base + BUNDLES, provider },
      { provider, read: 'getTenantId' },
    ]);
    expect(clients_list().slice(base).map((client: Row): unknown => client.region)).toStrictEqual(['r1', 'r1', 'r1']);
    expect(pauseReads).toBe(1);
  });

  it('secret_read: no vault, a vault still being made, a secret not there, scheduled, and a failed read', async () => {
    const keep: OciKeepApi = keep_make();
    seen_take();
    answers_set({ listVaults: resolved({ items: [{ ...VAULT, displayName: 'another' }, { ...VAULT, lifecycleState: 'DELETED' }] }) });
    expect(await keep.secret_read('store')).toBeNull();
    answers_set({
      listVaults: queued([resolved({ items: [{ ...VAULT, lifecycleState: 'CREATING' }] }), resolved({ items: [VAULT] })]),
      getSecretBundleByName: queued([failing(404), failing(409), failing(500)]),
    });
    expect(await keep.secret_read('store')).toBeNull();
    expect(await keep.secret_read('store')).toBeNull();
    await expect(keep.secret_read('store')).rejects.toThrow('HTTP 500');
    expect(seen_take()).toStrictEqual([
      on(VAULTS, 'listVaults', listVaults),
      on(VAULTS, 'listVaults', listVaults), { pause: 5000 }, on(VAULTS, 'listVaults', listVaults), on(BUNDLES, 'getSecretBundleByName', bundle),
      on(VAULTS, 'listVaults', listVaults), on(BUNDLES, 'getSecretBundleByName', bundle),
      on(VAULTS, 'listVaults', listVaults), on(BUNDLES, 'getSecretBundleByName', bundle),
    ]);
    expect(pauseReads).toBe(1);
  });

  it('secret_write on an empty tenancy: the vault made, its key made at its endpoint, the secret made through a 5xx and waited on', async () => {
    const keep: OciKeepApi = keep_make();
    seen_take();
    const lines: string[] = [];
    answers_set({
      listVaults: queued([resolved({ items: [] }), resolved({ items: [VAULT] })]),
      createVault: resolved({}),
      listKeys: queued([resolved({ items: [] }), resolved({ items: [{ id: 'k0', displayName: 'mise', lifecycleState: 'CREATING' }] }), resolved({ items: [{ id: 'k1', displayName: 'mise', lifecycleState: 'ENABLED' }] })]),
      createKey: resolved({}),
      listSecrets: resolved({ items: [{ id: 'gone', secretName: 'store', lifecycleState: 'DELETED' }] }),
      createSecret: queued([failing(503), resolved({ secret: { id: 'secret-new' } })]),
      getSecret: queued([resolved({ secret: { lifecycleState: 'CREATING' } }), resolved({ etag: '1', secret: { lifecycleState: 'ACTIVE' } })]),
    });
    await keep.secret_write('store', 'kept', (line: string): void => { lines.push(line); });
    expect(lines).toStrictEqual([
      'the tenancy has no vault mise in this region: making one (a free virtual vault, made once and kept)',
      'the vault mise: making its key',
    ]);
    const createSecret: Row = on(SECRETS, 'createSecret', {
      createSecretDetails: { compartmentId: 'tenancy', vaultId: 'vault-1', keyId: 'k1', secretName: 'store', freeformTags: { 'mise-keep': 'stratus' }, secretContent: { contentType: 'BASE64', content: Buffer.from('kept').toString('base64') } },
    });
    const keys: number = base + 3;
    expect(seen_take()).toStrictEqual([
      on(VAULTS, 'listVaults', listVaults),
      on(VAULTS, 'createVault', { createVaultDetails: { compartmentId: 'tenancy', displayName: 'mise', freeformTags: { 'mise-keep': 'stratus' }, vaultType: 'DEFAULT' } }),
      on(VAULTS, 'listVaults', listVaults),
      { made: 'KmsManagementClient', client: keys, provider },
      asked(keys, 'listKeys', listKeys),
      asked(keys, 'createKey', { createKeyDetails: { compartmentId: 'tenancy', displayName: 'mise', freeformTags: { 'mise-keep': 'stratus' }, keyShape: { algorithm: 'AES', length: 32 }, protectionMode: 'SOFTWARE' } }),
      { pause: 5000 },
      asked(keys, 'listKeys', listKeys),
      { pause: 5000 },
      asked(keys, 'listKeys', listKeys),
      on(SECRETS, 'listSecrets', { compartmentId: 'tenancy', vaultId: 'vault-1', name: 'store', page: undefined }),
      createSecret,
      { pause: 10_000 },
      createSecret,
      on(SECRETS, 'getSecret', { secretId: 'secret-new' }),
      { pause: 2000 },
      on(SECRETS, 'getSecret', { secretId: 'secret-new' }),
    ]);
    expect(clients_list()[keys]).toStrictEqual({ name: 'KmsManagementClient', region: undefined, endpoint: 'https://kms' });
  });

  it('secret_write fails when the vault asked for is not there', async () => {
    const keep: OciKeepApi = keep_make();
    answers_set({ listVaults: resolved({ items: [] }), createVault: resolved({}) });
    await expect(keep.secret_write('store', 'kept', (): void => undefined)).rejects.toThrow('the vault mise was requested but does not exist');
  });

  it('secret_write fails when the cloud fails the secret, and when a 5xx outlasts the tries', async () => {
    const keep: OciKeepApi = keep_make();
    answers_set({
      listVaults: resolved({ items: [VAULT] }),
      listKeys: resolved({ items: [{ id: 'k1', displayName: 'mise', lifecycleState: 'ENABLED' }] }),
      listSecrets: resolved({ items: [] }),
      createSecret: resolved({ secret: { id: 'secret-new' } }),
      getSecret: resolved({ secret: { lifecycleState: 'FAILED' } }),
    });
    await expect(keep.secret_write('store', 'kept', (): void => undefined)).rejects.toThrow('the cloud marked the secret as failed');
    answers_set({ ...world.answers, createSecret: failing(502) });
    seen_take();
    await expect(keep.secret_write('store', 'kept', (): void => undefined)).rejects.toThrow('HTTP 502');
    expect(seen_take().filter((seen: Row): boolean => seen.call === 'createSecret' || seen.pause !== undefined)).toHaveLength(12 + 11);
  });

  it('gives up on a vault, a key or a secret that stays in passing', async () => {
    const keep: OciKeepApi = keep_make();
    answers_set({ listVaults: resolved({ items: [{ ...VAULT, lifecycleState: 'CREATING' }] }) });
    await expect(keep.secret_read('store')).rejects.toThrow('the vault mise is still being made after five minutes');
    answers_set({ listVaults: resolved({ items: [VAULT] }), listKeys: resolved({ items: [{ id: 'k0', displayName: 'mise', lifecycleState: 'ENABLING' }] }) });
    await expect(keep.secret_write('store', 'kept', (): void => undefined)).rejects.toThrow('the vault mise\'s key is still being made after five minutes');
    answers_set({
      listVaults: resolved({ items: [VAULT] }),
      listKeys: resolved({ items: [{ id: 'k1', displayName: 'mise', lifecycleState: 'ENABLED' }] }),
      listSecrets: resolved({ items: [] }),
      createSecret: resolved({ secret: { id: 'secret-new' } }),
      getSecret: resolved({ secret: { lifecycleState: 'UPDATING' } }),
    });
    await expect(keep.secret_write('store', 'kept', (): void => undefined)).rejects.toThrow('the secret is not active after two minutes');
  });

  it('secret_drop: no vault, no secret, one scheduled already, and one scheduled a day and a minute on', async () => {
    const keep: OciKeepApi = keep_make();
    seen_take();
    const now: jest.SpiedFunction<typeof Date.now> = jest.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-06-01T00:00:00Z'));
    answers_set({ listVaults: resolved({ items: [] }) });
    expect(await keep.secret_drop('store')).toBe(false);
    answers_set({
      listVaults: resolved({ items: [VAULT] }),
      listSecrets: queued([
        resolved({ items: [] }),
        resolved({ items: [{ id: 's1', secretName: 'store', lifecycleState: 'PENDING_DELETION' }] }),
        resolved({ items: [{ id: 's2', secretName: 'other', lifecycleState: 'ACTIVE' }, { id: 's1', secretName: 'store', lifecycleState: 'ACTIVE' }] }),
      ]),
      scheduleSecretDeletion: resolved({}),
    });
    expect(await keep.secret_drop('store')).toBe(false);
    expect(await keep.secret_drop('store')).toBe(false);
    expect(await keep.secret_drop('store')).toBe(true);
    now.mockRestore();
    const secrets: Row = on(SECRETS, 'listSecrets', { compartmentId: 'tenancy', vaultId: 'vault-1', name: 'store', page: undefined });
    expect(seen_take()).toStrictEqual([
      on(VAULTS, 'listVaults', listVaults),
      on(VAULTS, 'listVaults', listVaults), secrets,
      on(VAULTS, 'listVaults', listVaults), secrets,
      on(VAULTS, 'listVaults', listVaults), secrets,
      on(SECRETS, 'scheduleSecretDeletion', { secretId: 's1', scheduleSecretDeletionDetails: { timeOfDeletion: new Date('2026-06-02T00:01:00Z') } }),
    ]);
  });
});
