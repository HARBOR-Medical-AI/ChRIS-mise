/**
 * @file VMs (docs/stratus.adoc, D16): the spec a `vm new` line takes, its
 * record and key on the host, the two modules' text, variables and
 * cloud-init, the cost, and the verbs end to end over the fake cloud on a
 * built network: declare and compare, build in two stacks with one question,
 * the address pointed, nothing to do again, the shell line, protection, and
 * teardown keeping the data or, with --all, taking it.
 */
import { describe, it, expect, beforeEach, afterEach, jest } from '@jest/globals';
import fs from 'node:fs';
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { BufferSink, HeadlessSurface, JobRunner, runner_install, sink_set, surface_set, type PromptRequest } from '@fnndsc/brasa/core';
import type { CloudBackups, CloudDriver, CloudIngress, CloudPrice, CloudVolume, CloudShape, FoundCluster, FoundInstance, ResourceCounts, ServicePrices } from '../src/cloud/driver.js';
import type { CommandEnvelope } from '@fnndsc/menu';
import { FakeDriver, fakeCloud_sample } from '../src/cloud/fake/driver.js';
import { FakeBuildWorld, FakeCloudBuilder } from '../src/cloud/fake/builder.js';
import { vmCloudInit_render, vmMachineVariables_build, vmModule_zip, vmOs_lower } from '../src/cloud/oci/modules/vm.js';
import { ports_read, vmPorts_open, vmLimits_derive, vmSpec_dataLoss, vmSpec_diff, vmSpec_read, vmSpecYaml_parse, vmSpecYaml_render, vmStands_diff, type VmSpec , sshKeyFile_resolve } from '../src/vm/spec.js';
import { VmStore, type VmRecord } from '../src/vm/state.js';
import { vmTakeover_run } from '../src/vm/found.js';
import { vmCost_estimate } from '../src/vm/build.js';
import { vmKept_gather, vmKept_merge, vmKept_write } from '../src/vm/keep.js';
import { lineStatusProviders_make } from '../src/commands/lineStatus.js';
import { vmPlan_judge } from '../src/vm/resize.js';
import { SSHD_DROP_IN, vmHost_owed, vmHostScript_render } from '../src/vm/host.js';
import { secrets_write } from '../src/chris/secrets.js';
import type { CloudBuilder, InfraPlan, PlanRow } from '../src/cloud/builder.js';
import { NetStore } from '../src/net/state.js';
import { STEPS_SOURCE } from '../src/cluster/steps.js';
import { type NetCommandContext } from '../src/commands/net.js';
import { sshLine_build, type VmCommandContext } from '../src/commands/vm.js';
import { ansi_strip, LINE_DECLINED_MODEL_KIND, STRATUS_VM_STEP_EVENT } from '@fnndsc/menu';
import { TIER_REFUSAL } from '../src/tier.js';
import { net_run, vm_run } from './support/commandRun.js';

const plain = (text: string | undefined): string => ansi_strip(text ?? '');
const STORE_LINE: string[] = ['--net', 'scratch', '--open', '443,80', '--vcpu', '2', '--memory', '8', '--disk', '50', '--data', '50', '--data-backup', 'daily', '--os', 'ubuntu-26.04'];
const SPEC: VmSpec = { net: 'scratch', open: [80, 443], vcpu: 2, memory: 8, disk: 50, data: 50, dataBackup: 'daily', os: 'ubuntu-26.04' };
const PRICES: CloudPrice[] = [{ shape: 'VM.Standard.E5.Flex', vcpuHour: 0.015, gibHour: 0.002, currency: 'USD' }];
const SERVICE: ServicePrices = { volumeGibMonth: 0.0255, vpuGibMonth: 0.0017, balancerHour: 0, balancerMbpsHour: 0, currency: 'USD' };

/**
 * Options as `options_read` gives them.
 *
 * @param words - `--name value` pairs.
 * @returns The map.
 */
function options_make(words: string[]): Map<string, string> {
  const map: Map<string, string> = new Map();
  for (let i: number = 0; i < words.length; i += 2) map.set(words[i] as string, words[i + 1] as string);
  return map;
}

/** Every question the VM tests' surface was asked, as it arrived. */
const requests: PromptRequest[] = [];

describe('a VM\'s spec', () => {
  it('reads the portable words, sorting the ports, and keeps what a later line leaves out', () => {
    expect(vmSpec_read(options_make(STORE_LINE), null)).toEqual({ spec: SPEC });
    expect(vmSpec_read(options_make(['--memory', '16']), SPEC)).toEqual({ spec: { ...SPEC, memory: 16 } });
    expect(vmSpec_read(options_make(['--vcpu', '2']), null)).toEqual({ error: '--net <network> is needed (net new declares one)' });
    expect(vmSpec_read(options_make([...STORE_LINE, '--disk', '20']), null)).toEqual({ error: '--disk 20: a whole number from 50 to 32768' });
    expect(vmSpec_read(options_make([...STORE_LINE, '--data-backup', 'hourly']), null)).toEqual({ error: '--data-backup hourly: daily or none' });
    expect(vmSpec_read(options_make([...STORE_LINE, '--os', 'Ubuntu']), null)).toEqual({ error: '--os Ubuntu: a name and a version (ubuntu-26.04)' });
    expect(vmSpec_read(options_make([...STORE_LINE, '--open', 'nope']), null)).toEqual({ error: '--open nope: a whole number from 1 to 65535' });
    expect(vmSpec_read(options_make(['--net', 'scratch', '--vcpu', '2', '--memory', '8', '--disk', '50', '--data', '50']), null)).toEqual({ error: '--os is needed (ubuntu-26.04)' });
  });

  it('keeps SSH out of --open: public SSH is its own service, for its own user, key-only', () => {
    expect(ports_read('80,443,80')).toEqual({ ports: [80, 443] });
    expect(ports_read('none')).toEqual({ ports: [] });
    expect(ports_read('22')).toEqual({ error: expect.stringContaining('--ssh 22 --ssh-key-file') });
    const key: string = 'ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIExampleKeyOnlyForTests operator@pangea';
    const opened = vmSpec_read(options_make([...STORE_LINE, '--ssh', '2222', '--ssh-key', key]), null);
    expect(opened).toEqual({ spec: { ...SPEC, ssh: { port: 2222, user: 'ops', key, on: true } } });
    if (!('spec' in opened)) throw new Error('no spec');
    expect(vmPorts_open(opened.spec)).toEqual([80, 443, 2222]);
    // Closed, the user and the key are kept; opened again with only the port.
    const closed = vmSpec_read(options_make(['--ssh', 'off']), opened.spec);
    expect(closed).toEqual({ spec: { ...SPEC, ssh: { port: 2222, user: 'ops', key, on: false } } });
    if (!('spec' in closed)) throw new Error('no spec');
    expect(vmPorts_open(closed.spec)).toEqual([80, 443]);
    expect(vmSpec_diff(opened.spec, closed.spec)).toEqual([expect.stringMatching(/^ssh 2222 for ops \(key …[^)]+\) → off \(2222 for ops kept\) \(key …/)]);
    expect(vmSpecYaml_parse(vmSpecYaml_render('store', closed.spec))).toEqual(closed);
    // Refused: a private key, a port another service has, root, a door without a key, --ssh off with a key but no door, invalid port, user without port.
    expect(vmSpec_read(options_make([...STORE_LINE, '--ssh', '2222', '--ssh-key', '-----BEGIN OPENSSH PRIVATE KEY-----']), null)).toEqual({ error: expect.stringContaining('private key') });
    expect(vmSpec_read(options_make([...STORE_LINE, '--ssh', '443', '--ssh-key', key]), null)).toEqual({ error: expect.stringContaining('--open already opens 443') });
    expect(vmSpec_read(options_make([...STORE_LINE, '--ssh', '2222', '--ssh-user', 'root', '--ssh-key', key]), null)).toEqual({ error: expect.stringContaining('not root or ubuntu') });
    expect(vmSpec_read(options_make([...STORE_LINE, '--ssh', '2222']), null)).toEqual({ error: expect.stringContaining('public key') });
    expect(vmSpec_read(options_make([...STORE_LINE, '--ssh', 'off']), null)).toEqual({ spec: SPEC });
    expect(vmSpec_read(options_make([...STORE_LINE, '--ssh', 'off', '--ssh-key', key]), null)).toEqual({ error: '--ssh off: no SSH was declared, so there is nothing to close' });
    expect(vmSpec_read(options_make([...STORE_LINE, '--ssh', 'nope', '--ssh-key', key]), null)).toEqual({ error: '--ssh nope: a whole number from 1 to 65535, or off' });
    expect(vmSpec_read(options_make([...STORE_LINE, '--ssh-user', 'ops', '--ssh-key', key]), null)).toEqual({ error: '--ssh <port> opens SSH to the internet (22, or another port)' });
    expect(vmSpec_read(options_make(['--ssh-user', 'admin']), opened.spec)).toEqual({ spec: { ...SPEC, ssh: { port: 2222, user: 'admin', key, on: true } } });
    expect(vmSpec_read(options_make(['--ssh-user', 'admin']), closed.spec)).toEqual({ spec: { ...SPEC, ssh: { port: 2222, user: 'admin', key, on: false } } });
  });

  it('sets the machine up: its firewall admits the ports, public SSH has its user, key and port, 22 kept', () => {
    const key: string = 'ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIExampleKeyOnlyForTests operator@pangea';
    const door = { port: 2222, user: 'ops', key, on: true };
    const opened: string = vmHostScript_render({ ports: [80, 443, 2222], ssh: door }, { ports: [80, 443], ssh: null });
    expect(opened).toContain('sudo iptables -C INPUT -p tcp --dport 2222 -m state --state NEW -j ACCEPT 2>/dev/null || sudo iptables -I INPUT 5 -p tcp --dport 2222');
    expect(opened).toContain('id -u ops >/dev/null 2>&1 || sudo useradd -m -s /bin/bash ops');
    expect(opened).toContain(`printf '%s\\n' '${key}' | sudo tee /home/ops/.ssh/authorized_keys`);
    expect(opened).toContain(`printf '%s\\n' 'Port 22' 'Port 2222' 'PasswordAuthentication no' 'KbdInteractiveAuthentication no' | sudo tee ${SSHD_DROP_IN}`);
    expect(opened).toContain('sudo sshd -t');
    // Closed: the port leaves the firewall and sshd; the user and key stay; 22 is never dropped.
    const closed: string = vmHostScript_render({ ports: [80, 443], ssh: { ...door, on: false } }, { ports: [22, 80, 443, 2222], ssh: door });
    expect(closed).toContain('while sudo iptables -C INPUT -p tcp --dport 2222');
    expect(closed).not.toContain('--dport 22 -m state --state NEW -j ACCEPT; done');
    expect(closed).toContain(`printf '%s\\n' 'Port 22' 'PasswordAuthentication no'`);
    expect(closed).toContain('useradd');
    const built: VmRecord = { name: 'store', built: '2026-11-07T00:00:00Z', host: { ports: [80, 443], ssh: null } } as VmRecord;
    expect(vmHost_owed(built, { ...SPEC, ssh: door })).toEqual(['public SSH opened on 2222 for ops, key-only, with sudo']);
    expect(vmHost_owed({ ...built, host: { ports: [80, 443, 2222], ssh: door } } as VmRecord, { ...SPEC, ssh: { ...door, on: false } })).toEqual(['public SSH on 2222 closed (ops and its key kept)']);
    expect(vmHost_owed({ ...built, host: { ports: [80, 443, 2222], ssh: door } } as VmRecord, { ...SPEC, ssh: { port: 2223, user: 'admin', key: 'ssh-ed25519 BBB', on: true } })).toEqual(['public SSH moved 2222 → 2223', "public SSH user ops → admin", "admin's SSH key replaced"]);
    expect(vmHost_owed(built, { ...SPEC, open: [80, 443, 8080] })).toEqual(['its firewall allows 80,443,8080']);
    expect(vmHost_owed(built, { ...SPEC, open: [] })).toEqual(['its firewall allows no port']);
    expect(vmHost_owed({ name: 'store' } as VmRecord, SPEC)).toEqual([]);
    expect(vmHost_owed(built, SPEC)).toEqual([]);
  });

  it('round-trips through spec.yaml, says each change, and names the ones that cost the data', () => {
    expect(vmSpecYaml_parse(vmSpecYaml_render('store', SPEC))).toEqual({ spec: SPEC });
    expect(vmSpec_diff(SPEC, { ...SPEC, memory: 16, open: [443] })).toEqual(['open 80,443 → 443', 'memory 8 → 16']);
    // What a build would change is the declaration against what runs; a size the cloud was not read for says nothing.
    expect(vmStands_diff({ vcpu: 2, memory: 8, disk: 50, data: null }, { ...SPEC, disk: 180, data: 100 })).toEqual(['disk 50 → 180 GB']);
    expect(vmSpec_dataLoss(SPEC, { ...SPEC, data: 100 })).toEqual([]);
    expect(vmSpec_dataLoss(SPEC, { ...SPEC, data: 40 })).toEqual(['data 50 → 40 (a volume only grows)']);
  });

  it('costs its machine and its data apart, at list price', () => {
    const cost = vmCost_estimate(SPEC, 'VM.Standard.E5.Flex', PRICES, SERVICE);
    expect(cost?.machineHour).toBeCloseTo(0.03 + 0.016 + 50 * 0.0425 / 730, 6);
    expect(cost?.dataHour).toBeCloseTo(50 * 0.0425 / 730, 6);
    expect(vmCost_estimate(SPEC, 'VM.Standard.X9', PRICES, SERVICE)).toBeNull();
  });
});

describe('a VM\'s modules on OCI', () => {
  it('lowers the words: an OCPU to two vCPUs, the OS to OCI\'s name, the ports and cloud-init', () => {
    const variables = vmMachineVariables_build({ name: 'store', region: 'r', compartmentId: 'c', inputs: { os: 'ubuntu-26.04', open: '80,443', vcpu: '2', memory: '8', disk: '50', image: '', sshPublicKey: 'ssh-ed25519 AAA', availabilityDomain: 'ad', volumeId: 'v', subnetId: 's', vcnId: 'n' } });
    expect(variables).toMatchObject({ os_name: 'Canonical Ubuntu', os_version: '26.04', shape: 'VM.Standard.E5.Flex', ocpus: '1', memory_gb: '8', open_ports: '80,443', image_id: '' });
    expect(Buffer.from(variables['user_data'] as string, 'base64').toString()).toBe(vmCloudInit_render([80, 443]));
    expect(vmOs_lower('oracle-9')).toEqual({ error: expect.stringContaining('builds ubuntu only') });
  });

  it('puts Docker on the data volume and opens only the declared ports', () => {
    const init: string = vmCloudInit_render([443]);
    expect(init.startsWith('#cloud-config\n')).toBe(true);
    expect(init).toContain(`'{"data-root": "/srv/data/docker"}'`);
    // Images are containerd's, which Docker's data-root does not move; and neither starts before the volume is there.
    expect(init).toContain(`sed -i 's|^#\\?root = .*|root = "/srv/data/containerd"|' /etc/containerd/config.toml`);
    expect(init.indexOf('systemctl stop docker.socket')).toBeGreaterThan(init.indexOf('apt-get install -y docker-ce'));
    expect(init.match(/RequiresMountsFor=\/srv\/data/g)).toHaveLength(2);
    expect(init).toContain('--dport 443');
    expect(init).not.toContain('--dport 80');
    expect(init).toContain('blkid $dev >/dev/null || mkfs.ext4');
  });

  it('keeps the tenancy\'s own tags out of every comparison, and the address out of the data stack\'s', () => {
    const data: string = vmModule_zip('data').toString('latin1');
    const machine: string = vmModule_zip('machine').toString('latin1');
    expect(data).toContain('ignore_changes = [defined_tags, private_ip_id]');
    expect(data.match(/ignore_changes/g)?.length).toBe(3);
    expect(machine).toContain('metadata["user_data"]');
    expect(machine).toContain('"mise-service" = var.vm_name');
  });
});

describe('a VM plan read for what it does to what stands', () => {
  const plan = (rows: PlanRow[]): InfraPlan => ({ ref: 'p', rows });
  it('passes a size changed in place, ports and backups; refuses a shrink, a replace, a detach and anything else', () => {
    const resized = vmPlan_judge(plan([
      { action: 'change', kind: 'instances', type: 'oci_core_instance', name: 'oci_core_instance.machine', changes: [{ path: 'shape_config.ocpus', before: '1', after: '2' }, { path: 'shape_config.memory_in_gbs', before: '8', after: '16' }, { path: 'source_details.boot_volume_size_in_gbs', before: '50', after: '80' }] },
      { action: 'change', kind: 'volumes', type: 'oci_core_volume', name: 'oci_core_volume.data', changes: [{ path: 'size_in_gbs', before: '50', after: '100' }] },
      { action: 'create', kind: 'securitygroups', type: 'oci_core_network_security_group_security_rule', name: 'r["8080"]' },
      { action: 'destroy', kind: 'securitygroups', type: 'oci_core_network_security_group_security_rule', name: 'r["80"]' },
      { action: 'destroy', kind: 'backuppolicies', type: 'oci_core_volume_backup_policy_assignment', name: 'b' },
      { action: 'change', kind: 'instances', type: 'oci_core_instance', name: 'drifted', drift: true },
    ]));
    expect(resized).toEqual({ refused: [], reboot: true, bootGrow: [50, 80], dataGrow: [50, 100], words: ['2 → 4 vCPU', 'memory 8 → 16 GiB', 'boot disk 50 → 80 GB', 'data 50 → 100 GB', 'a port opened', 'a port closed', 'daily backups off'] });
    const refused = vmPlan_judge(plan([
      { action: 'change', kind: 'volumes', type: 'oci_core_volume', name: 'v', changes: [{ path: 'size_in_gbs', before: '100', after: '50' }] },
      { action: 'destroy', kind: 'attachments', type: 'oci_core_volume_attachment', name: 'a' },
      { action: 'change', kind: 'instances', type: 'oci_core_instance', name: 'm', changes: [{ path: 'display_name', before: 'a', after: 'b' }, { path: 'source_details.boot_volume_size_in_gbs', before: '80', after: '50' }, { path: 'freeform_tags', before: null, after: null }, { path: 'defined_tags', before: null, after: '1' }, { path: 'metadata', before: '1', after: null }] },
      { action: 'change', kind: 'instances', type: 'oci_core_instance', name: 'n' },
      { action: 'destroy', kind: 'volumes', type: 'oci_core_volume', name: 'w' }, { action: 'create', kind: 'volumes', type: 'oci_core_volume', name: 'w' },
      { action: 'destroy', kind: 'networks', type: 'oci_core_vcn', name: 'vcn' }, { action: 'create', kind: 'networks', type: 'oci_core_vcn', name: 'vcn' },
      { action: 'destroy', kind: 'securitygroups', type: 'oci_core_network_security_group_security_rule', name: 'rule-rep' }, { action: 'create', kind: 'securitygroups', type: 'oci_core_network_security_group_security_rule', name: 'rule-rep' },
      { action: 'create', kind: 'backuppolicies', type: 'oci_core_volume_backup_policy_assignment', name: 'b-on' },
      { action: 'destroy', kind: 'instances', type: 'oci_core_instance', name: 'gone-inst' },
      { action: 'destroy', kind: 'volumes', type: 'oci_core_volume', name: 'gone-vol' },
      { action: 'destroy', kind: 'networks', type: 'oci_core_vcn', name: 'gone-vcn' },
    ]));
    expect(refused.refused).toEqual([
      'the data volume shrinks 100 → 50 GB (a volume only grows)',
      'the data volume is detached from the machine',
      'm: display_name changes (a → b)',
      'the boot disk shrinks 80 → 50 GB (a disk only grows)',
      'm: freeform_tags changes',
      'm: defined_tags changes (none → 1)',
      'm: metadata changes (1 → none)',
      'n changes (the plan does not say how)',
      'the data volume is replaced: a new, EMPTY volume',
      'vcn is replaced',
      'the machine is removed',
      'the data volume is removed',
      'gone-vcn is removed',
    ]);
    expect(refused.words).toEqual(['daily backups on']);
    expect(refused.reboot).toBe(false);
    expect(vmPlan_judge(plan([
      { action: 'change', kind: 'instances', type: 'oci_core_instance', name: 'm', changes: [{ path: 'shape_config.baseline_ocpu_utilization', before: 'a', after: 'b' }] },
    ])).reboot).toBe(true);
  });
});

describe('vm, over the fake cloud', () => {
  let root: string;
  let store: VmStore;
  let nets: NetStore;
  let world: FakeBuildWorld;
  let context: VmCommandContext;
  let netContext: NetCommandContext;
  let surface: HeadlessSurface & { answers: string[]; asked: string[] };
  let seen: { instances: FoundInstance[]; stacks: Array<FoundCluster & { tagKey: string }> };

  beforeEach(async () => {
    root = mkdtempSync(join(tmpdir(), 'stratus-vm-'));
    store = new VmStore(join(root, 'vms'));
    nets = new NetStore(join(root, 'nets'));
    world = new FakeBuildWorld(0);
    seen = { instances: [], stacks: [] };
    let pricesRead: string | null = null;
    const built = (): FakeDriver => new FakeDriver({ ...fakeCloud_sample(), resources: [] }).built_see(world);
    const driver = {
      // What the tenancy runs beside this session's records; none until a test puts some there.
      // The fake tenancy answers what the fake builder applied (a VM's machine an instance, its stacks and the
      // networks' found by their tags), beside what a test puts there.
      instances_find: async (): Promise<FoundInstance[]> => [...seen.instances, ...[...world.moduleStacks.values()]
        .filter((stack) => stack.module === 'vmMachine' && stack.applied !== null && !seen.instances.some((one) => one.name === stack.owner))
        .map((stack): FoundInstance => ({
          name: stack.owner, id: `ocid1.instance.oc1..fake-${stack.owner}`, state: 'running', region: 'us-ashburn-1', created: '2026-11-01T21:22:15Z', tags: { 'mise-service': stack.owner, ...(world.instanceTags.get(`ocid1.instance.oc1..fake-${stack.owner}`) ?? {}) }, raw: {},
          shape: 'VM.Standard.E5.Flex', zone: 'AD-1', ips: ['10.40.0.10', '203.0.113.10'], vcpus: Number(stack.applied?.['vcpu']), memoryGib: Number(stack.applied?.['memory']), containerId: stack.placeId,
          imageId: stack.applied?.['image'] ?? '', securityGroupIds: [`ocid1.networksecuritygroup.oc1..fake-${stack.owner}`],
        }))],
      // The volumes, the images, the security groups' rules and the backups, as the fake tenancy answers what the builder applied.
      volumes_list: async (place: string, region: string): Promise<CloudVolume[]> => built().volumes_list(place, region),
      image_read: async (imageId: string, region: string): Promise<string | null> => built().image_read(imageId, region),
      ingress_list: async (groupId: string, region: string): Promise<CloudIngress[]> => built().ingress_list(groupId, region),
      backups_read: async (volumeId: string, region: string): Promise<CloudBackups | null> => built().backups_read(volumeId, region),
      clusters_find: async (tagKey: string): Promise<FoundCluster[]> => [...seen.stacks.filter((one: FoundCluster & { tagKey: string }): boolean => one.tagKey === tagKey), ...[...world.moduleStacks.entries()]
        .filter(([, stack]) => stack.tag === tagKey && stack.applied !== null && (stack.module === 'net' || stack.module === 'vmData'))
        .map(([id, stack]): FoundCluster => ({ name: stack.owner, stack: { id, state: 'active', compartmentId: stack.placeId }, compartmentId: stack.placeId, region: 'us-ashburn-1' }))],
      resources_search: async (): Promise<ResourceCounts> => ({}), prices_list: async (): Promise<CloudPrice[]> => { pricesRead = '2026-11-04T23:00:00.000Z'; return PRICES; }, pricesRead_get: (): string | null => pricesRead, servicePrices_get: async (): Promise<ServicePrices> => SERVICE, shapes_list: async (): Promise<CloudShape[]> => (await new FakeDriver(fakeCloud_sample()).shapes_list('us-ashburn-1')) } as unknown as CloudDriver;
    const builder: FakeCloudBuilder = new FakeCloudBuilder(world);
    netContext = { store: nets, driver, builder, region: (): string => 'us-ashburn-1', clientCidr_read: async (): Promise<string> => '134.174.21.21/32' };
    context = { store, nets, driver, builder, region: (): string => 'us-ashburn-1' };
    surface = Object.assign(new HeadlessSurface(), { answers: [] as string[], asked: [] as string[] });
    (surface.capabilities as { tasks?: boolean }).tasks = true;
    surface.prompt = async (request: PromptRequest): Promise<string> => { surface.asked.push(request.message); requests.push(request); return surface.answers.shift() ?? ''; };
    surface_set(surface);
    runner_install(new JobRunner(join(root, 'jobs'), [{ id: STEPS_SOURCE, label: 'steps' }]));
    sink_set(new BufferSink());
    await net_run(netContext, ['new', 'scratch', '--cidr', '10.40.0.0/16']);
    surface.answers = ['y'];
    await net_run(netContext, ['build', 'scratch']);
    surface.asked = [];
  });
  afterEach(() => { runner_install(null); surface_set(new HeadlessSurface()); rmSync(root, { recursive: true, force: true }); });

  /** A ChRIS deployed on a VM, as a deploy leaves it: its record, its passwords, both kept in the tenancy. */
  const chris_seed = async (name: string): Promise<void> => {
    store.record_update(name, (current: VmRecord): void => { current.chris = { profile: 'minimal', compute: name, host: 'cube.example', url: 'https://cube.example/api/v1/', deployed: '2026-11-02T00:00:00Z' }; });
    secrets_write(store, name, { djangoKey: 'd', postgresPassword: 'p', pfconSecretKey: 's', pfconPassword: 'f', adminPassword: 'pw' });
    await vmKept_write(context.builder as CloudBuilder, store, name, 'us-ashburn-1', { log: (): void => undefined, signal: new AbortController().signal });
  };

  it('declares protected, says unchanged on the same line, and the change on a different one', async () => {
    expect(plain((await vm_run(context, ['new', 'store', ...STORE_LINE])).rendered)).toBe('store: declared, 2 vCPU · 8 GiB · disk 50 GB · data 50 GB (daily backups) · ubuntu-26.04 · open 80,443 · on scratch, in us-ashburn-1; protected; vm build store builds it\nsaved in the tenancy, so every session sees this declaration\n');
    // Unchanged, a MANAGE session still keeps the declaration in the tenancy (one made at READ reaches it this way).
    expect(plain((await vm_run(context, ['new', 'store', ...STORE_LINE])).rendered)).toBe('store: unchanged\nsaved in the tenancy, so every session sees this declaration\n');
    // The status carries the same rows as a model, for a surface's tile, from the records alone.
    expect((await vm_run(context, ['status'])).model).toMatchObject({ kind: 'stratus.vm.status', data: { vms: [{ name: 'store', state: 'declared', region: 'us-ashburn-1', spec: { vcpu: 2, memory: 8, net: 'scratch' }, address: null, inside: null, protected: true, built: null, chris: null }] } });
    expect(plain((await vm_run(context, ['new', 'store', '--memory', '16'])).rendered)).toBe('store: memory 8 → 16\nsaved in the tenancy, so every session sees this declaration\n');
    expect(store.record_read('store')?.protected).toBe(true);
    expect((await vm_run(context, ['new', 'Store', ...STORE_LINE])).renderedErr).toContain('a VM\'s name is a hostname');
  });

  it('costs a VM without declaring it: the same words as vm new, a change on a declared one with its difference', async () => {
    expect(plain((await vm_run(context, ['cost'])).rendered)).toContain('no VM declared');
    const lone = await vm_run(context, ['cost', 'blt', '--vcpu', '2', '--memory', '8', '--disk', '50', '--data', '50', '--data-backup', 'daily', '--os', 'ubuntu-26.04']);
    // The first price reads the price list and says so; the session keeps it, so no later price says it again.
    expect(plain(lone.rendered)).toBe('read Oracle\'s price list and saved it for this session; later prices are worked out from it\nblt (not declared): 2 vCPU · 8 GiB · disk 50 GB · data 50 GB (daily backups): $0.052 an hour, $37.83 a month (the data alone, kept after a teardown: $0.003 an hour, $2.13 a month)\n');
    // The model under the text: a surface prices a step from it as its levers move.
    expect(lone.model).toMatchObject({ kind: 'stratus.vm.cost', data: { vms: [{ name: 'blt', declared: false, spec: { vcpu: 2, memory: 8, data: 50 }, changes: [], before: null }], pricesRead: '2026-11-04T23:00:00.000Z' } });
    expect((lone.model?.data as { vms: Array<{ cost: { currency: string } }> }).vms[0]?.cost.currency).toBe('USD');
    expect(store.names_list()).toEqual([]);
    expect((await vm_run(context, ['cost', 'blt', '--vcpu', '2'])).renderedErr).toContain('--memory is needed');
    await vm_run(context, ['new', 'store', ...STORE_LINE]);
    expect(plain((await vm_run(context, ['cost', 'store'])).rendered)).toBe('store: 2 vCPU · 8 GiB · disk 50 GB · data 50 GB (daily backups): $0.052 an hour, $37.83 a month (the data alone, kept after a teardown: $0.003 an hour, $2.13 a month)\n');
    const bigger: string = plain((await vm_run(context, ['cost', 'store', '--memory', '16'])).rendered);
    expect(bigger).toMatch(/^store, memory 8 → 16: \$0\.052 → \$0\.\d{3} an hour, \$37\.83 → \$\d+\.\d{2} a month \(\+\$\d+\.\d{2} a month\); nothing declared/);
    expect((await vm_run(context, ['cost', 'store', '--memory', '16'])).model).toMatchObject({ kind: 'stratus.vm.cost', data: { vms: [{ name: 'store', declared: true, spec: { memory: 16 }, changes: ['memory 8 → 16'], before: { currency: 'USD' } }] } });
    expect((await vm_run(context, ['cost'])).model).toMatchObject({ data: { vms: [{ name: 'store', declared: true, changes: [] }] } });
    expect(store.spec_read('store')).toMatchObject({ spec: { memory: 8 } });
    // Declared, priced as declared; nothing of it runs, read from the tenancy, so what runs bills nothing.
    expect(plain((await vm_run(context, ['cost'])).rendered)).toMatch(/^store: declared 2 vCPU · 8 GiB · disk 50 GB · data 50 GB \(daily backups\): \$0\.052 an hour, \$37\.83 a month \(the data alone, kept after a teardown: \$0\.003 an hour, \$2\.13 a month\); runs \$0\.000 an hour/);
    expect((await vm_run(context, ['cost'])).model).toMatchObject({ data: { vms: [{ name: 'store', runs: { rate: { machineHour: 0, dataHour: 0 }, at: expect.any(String) } }] } });
    // Built, what runs is priced; its machine torn down, only its kept data bills.
    surface.answers = ['y', 'y'];
    await vm_run(context, ['build', 'store']);
    const built = ((await vm_run(context, ['cost'])).model as { data: { vms: Array<{ runs: { rate: { machineHour: number; dataHour: number } } }> } }).data.vms[0]?.runs.rate;
    expect(built?.machineHour).toBeGreaterThan(0);
    expect(built?.dataHour).toBeGreaterThan(0);
    await vm_run(context, ['protect', 'store', 'off']);
    surface.answers = ['y'];
    await vm_run(context, ['teardown', 'store']);
    const kept = ((await vm_run(context, ['cost'])).model as { data: { vms: Array<{ runs: { rate: { machineHour: number; dataHour: number } } }> } }).data.vms[0]?.runs.rate;
    expect(kept).toMatchObject({ machineHour: 0, dataHour: built?.dataHour });
    expect((await vm_run(context, ['cost', '--memory', '16'])).renderedErr).toContain('vm cost: --memory without a VM');
  });

  it('says what the shape sells, in the spec\'s words, from the cloud', async () => {
    expect(plain((await vm_run(context, ['limits'])).rendered)).toBe('shape   VM.Standard.E5.Flex (E5)\nvcpu    2 to 94, in steps of 2\nmemory  1 to 1049 GiB, 0.5 to 32 GiB per vCPU\ndisk    50 to 32768 GB\ndata    50 to 32768 GB, backups daily or none\n');
    expect((await vm_run(context, ['limits', 'store'])).renderedErr).toContain('usage: vm limits');
    expect((await vm_run(context, ['limits'])).model).toEqual({ kind: 'stratus.vm.limits', data: { shape: 'VM.Standard.E5.Flex', family: 'E5', vcpu: { min: 2, max: 94, step: 2 }, memory: { min: 1, max: 1049, perVcpu: { min: 0.5, max: 32 } }, disk: { min: 50, max: 32768 }, data: { min: 50, max: 32768 } } });
    const limits = vmLimits_derive({ name: 'VM.Standard.E5.Flex', family: 'E5', vcpuPerCore: 2, cores: { min: 2, max: 188 }, memoryGib: { min: 1, max: 1536 }, memoryPerVcpuGib: { min: 0.5, max: 32 } });
    expect(limits.vcpu).toEqual({ min: 2, max: 188, step: 2 });
    expect(vmLimits_derive({ name: 'x', family: 'X', vcpuPerCore: 1, cores: { min: 1, max: 8 }, memoryGib: { min: 1, max: 64 } }).memory.perVcpu).toBeNull();
  });

  it('refuses to build on a network that is not built', async () => {
    await vm_run(context, ['new', 'store', ...STORE_LINE, '--net', 'elsewhere']);
    expect((await vm_run(context, ['build', 'store'])).renderedErr).toContain('the network elsewhere is not declared');
  });

  it('goes on when what is declared cannot be kept in the tenancy first, and says so with the cloud\'s reason and nothing of what was to be kept', async () => {
    await vm_run(context, ['new', 'store', ...STORE_LINE]);
    const handed: string[] = [];
    if (context.builder !== null) context.builder.keep_write = async (kept: { content: string }): Promise<void> => { handed.push(kept.content); throw Object.assign(new Error('Bad Gateway'), { statusCode: 502 }); };
    surface.answers = ['n'];
    const built = await vm_run(context, ['build', 'store']);
    const said: string = plain(built.rendered);
    expect(said).toContain('vm build store: the declaration could not be saved to the tenancy first (HTTP 502); the machine\'s apply tries again\n');
    // The build went on to its plan and its question.
    expect(surface.asked.at(-1)).toContain('vm build store: data 3 to create');
    expect(said).toContain('stopped before the apply');
    expect(handed.length).toBeGreaterThan(0);
    for (const content of handed) expect(said).not.toContain(content);
  });

  it('a builder that cannot be read for the keep is a keep that failed: said in its own words, and the build goes on', async () => {
    await vm_run(context, ['new', 'store', ...STORE_LINE]);
    const held: CloudBuilder = context.builder as CloudBuilder;
    // The build asks whether the cloud keeps (its keep_write), then reads the builder again for the keep itself: that read throws, once.
    let armed: boolean = false;
    let thrown: number = 0;
    const watched: CloudBuilder = new Proxy(held, {
      get: (target: CloudBuilder, key: string | symbol): unknown => {
        if (key === 'keep_write' && thrown === 0) armed = true;
        return Reflect.get(target, key, target);
      },
    });
    const reading: VmCommandContext = Object.defineProperty({ ...context }, 'builder', {
      get: (): CloudBuilder => {
        if (armed) { armed = false; thrown += 1; throw new Error('SENTINEL the builder could not be read'); }
        return watched;
      },
    });
    surface.answers = ['n'];
    const built: CommandEnvelope = await vm_run(reading, ['build', 'store']);
    expect(thrown).toBe(1);
    expect(plain(built.rendered)).toContain('vm build store: the declaration could not be saved to the tenancy first (no status); the machine\'s apply tries again\n');
    expect(`${built.rendered ?? ''}${built.renderedErr ?? ''}`).not.toContain('SENTINEL');
    // The build went on to its plan and its question, once.
    expect(surface.asked.filter((asked: string): boolean => asked.startsWith('vm build store: data 3 to create'))).toHaveLength(1);
    expect(plain(built.rendered)).toContain('stopped before the apply');
  });

  it('says nothing of what an error quotes when the keep fails: not the cloud\'s echo, and not the parser\'s fragment of a kept record', async () => {
    await vm_run(context, ['new', 'store', ...STORE_LINE]);
    // An error whose message echoes what it was sent.
    if (context.builder !== null) context.builder.keep_write = async (kept: { content: string }): Promise<void> => { throw new Error(`could not store SENTINEL-ECHOED ${kept.content.slice(0, 40)}`); };
    surface.answers = ['n'];
    const echoed = await vm_run(context, ['build', 'store']);
    expect(plain(echoed.rendered)).toContain('could not be saved to the tenancy first (no status)');
    expect(`${echoed.rendered ?? ''}${echoed.renderedErr ?? ''}`).not.toContain('SENTINEL-ECHOED');
    expect(surface.asked.at(-1)).toContain('vm build store: data 3 to create');
    // A kept record that is not JSON: the parser's own error would quote a piece of it.
    world.kept.set('mise-vm-store', 'SENTINEL-KEPT-SECRET{not json');
    surface.answers = ['n'];
    const malformed = await vm_run(context, ['build', 'store']);
    expect(plain(malformed.rendered)).toContain('could not be saved to the tenancy first (mise-vm-store: the tenancy\'s secret is not a readable record)');
    expect(`${malformed.rendered ?? ''}${malformed.renderedErr ?? ''}`).not.toContain('SENTINEL-KEPT');
    expect(surface.asked.at(-1)).toContain('vm build store: data 3 to create');
  });

  it('builds its data, then its machine, each asked with the cost before it is applied; points the address; again, nothing to do', async () => {
    await vm_run(context, ['new', 'store', ...STORE_LINE]);
    surface.answers = ['y', 'y'];
    const built = await vm_run(context, ['build', 'store']);
    expect(built.renderedErr ?? '').toBe('');
    // The declaration it applies is written already, and the free stack its plan made; the machine, planned once its data stands, is asked apart.
    expect(surface.asked).toEqual([
      'vm build store: data 3 to create, 0 to change, 0 to destroy; machine planned once its data volume is built (2 vCPU, 8 GiB, disk 50 GB). It bills $37.83 a month ($0.052 an hour). A NO builds nothing; the declaration stays written. Already made, free, for the plan, and kept if you answer no: its data stack fake-stack-vmData-store. Continue? [y/N]',
      'vm build store: its data stands; now the machine: 3 to create, 0 to change, 0 to destroy (2 vCPU, 8 GiB, disk 50 GB). It bills $0.052 an hour, $37.83 a month (the data alone, kept after a teardown: $0.003 an hour, $2.13 a month) with its data. A NO makes no machine: its data stays, billing $0.003 an hour, $2.13 a month, until vm teardown store --all. Continue? [y/N]',
    ]);
    expect(plain(built.rendered)).toContain('store  RUNNING  protected');
    expect(plain(built.rendered)).toContain('address  203.0.113.10');
    expect(store.record_read('store')).toMatchObject({ image: 'ocid1.image.oc1..fake-ubuntu', dataStackRef: 'fake-stack-vmData-store', machineStackRef: 'fake-stack-vmMachine-store', placeId: 'ocid1.compartment.oc1..fake-scratch' });
    expect(world.addressPoints.get('ocid1.publicip.oc1..fake-store')).toBe('ocid1.privateip.oc1..fake-store');
    expect(world.moduleStacks.get('fake-stack-vmMachine-store')?.applied).toMatchObject({ volumeId: 'ocid1.volume.oc1..fake-store', subnetId: 'ocid1.subnet.oc1..fake-scratch', availabilityDomain: 'fake:AD-1', image: 'ocid1.image.oc1..fake-ubuntu' });
    const key: string = join(store.folder_derive('store'), 'ssh', 'id_ed25519');
    expect(statSync(key).mode & 0o777).toBe(0o600);
    expect(existsSync(join(store.folder_derive('store'), 'ssh', 'known_hosts'))).toBe(false);
    expect(world.moduleStacks.get('fake-stack-vmMachine-store')?.applied?.['sshPublicKey']).toMatch(/^ssh-ed25519 \S+ stratus-store$/);
    surface.asked = [];
    expect(plain((await vm_run(context, ['build', 'store'])).rendered)).toBe('store: built; the plan has nothing to do\n');
    expect(surface.asked).toEqual([]);
  });

  it('a build says each of its steps as an event, begun then ended, and names what each question is for', async () => {
    await vm_run(context, ['new', 'store', ...STORE_LINE]);
    const events: Array<{ kind: string; data: unknown }> = [];
    const sink: BufferSink = new BufferSink();
    sink.event_write = (kind: string, data: unknown): void => { events.push({ kind, data }); };
    sink_set(sink);
    const asked: PromptRequest[] = [];
    surface.prompt = async (request: PromptRequest): Promise<string> => { asked.push(request); return 'y'; };
    await vm_run(context, ['build', 'store']);
    const steps = events.filter((event): boolean => event.kind === STRATUS_VM_STEP_EVENT).map((event) => event.data as { vm: string; step: string; state: string; said?: string });
    // Each step of the run, in the order taken: begun, then done, and a plan's counts as its own word at its end.
    expect(steps.map((step): string => `${step.step} ${step.state}`)).toEqual([
      'plan-data begun', 'plan-data done', 'apply-data begun', 'apply-data done', 'plan-machine begun', 'plan-machine done', 'apply-machine begun', 'apply-machine done',
    ]);
    expect(steps.every((step): boolean => step.vm === 'store')).toBe(true);
    expect(steps[1]?.said).toBe('data plan: 3 to create, 0 to change, 0 to destroy');
    expect(steps[5]?.said).toBe('machine plan: 3 to create, 0 to change, 0 to destroy');
    expect(steps[0]?.said).toBeUndefined();
    // Both questions are the build's, about this machine, and want a yes or a no.
    expect(asked.map((request) => ({ wants: request.wants, purpose: request.purpose, subject: request.subject }))).toEqual([
      { wants: 'confirm', purpose: 'stratus.vm.build', subject: { vm: 'store' } },
      { wants: 'confirm', purpose: 'stratus.vm.build', subject: { vm: 'store' } },
    ]);
  });

  it('opens public SSH on a VM that stands: asked with the warning, the machine set up over the bastion, closed again keeping the user', async () => {
    const lines: Array<{ line: string; input: string }> = [];
    const key: string = 'ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIExampleKeyOnlyForTests operator@pangea';
    const reaching: VmCommandContext = { ...context, remote_open: async () => ({ run: async (line: string, input?: string) => { lines.push({ line, input: input ?? '' }); return { code: 0, stdout: 'stratus-host\n', stderr: '' }; } }) };
    await vm_run(reaching, ['new', 'store', ...STORE_LINE]);
    surface.answers = ['y', 'y'];
    await vm_run(reaching, ['build', 'store']);
    expect(lines).toEqual([]);
    expect(store.record_read('store')?.host).toEqual({ ports: [80, 443], ssh: null });
    await vm_run(reaching, ['new', 'store', '--ssh', '2222', '--ssh-key', key]);
    surface.answers = ['n'];
    await vm_run(reaching, ['build', 'store']);
    expect(surface.asked.at(-1)).toContain('ports 80,443 → 80,443,2222, public SSH opened on 2222 for ops, key-only, with sudo.');
    expect(surface.asked.at(-1)).toContain('SSH answers the internet on port 2222: only ops\'s key gets in, and ops has sudo.');
    expect(lines).toEqual([]);
    surface.answers = ['y'];
    expect((await vm_run(reaching, ['build', 'store'])).status).toBe('ok');
    expect(lines).toHaveLength(1);
    expect(lines[0]?.line).toBe('bash -s');
    expect(lines[0]?.input).toContain('Port 2222');
    expect(store.record_read('store')?.host).toEqual({ ports: [80, 443, 2222], ssh: { port: 2222, user: 'ops', key, on: true } });
    // Nothing owed: nothing asked, nothing run.
    expect(plain((await vm_run(reaching, ['build', 'store'])).rendered)).toBe('store: built; the plan has nothing to do\n');
    expect(lines).toHaveLength(1);
    // Closed: the port leaves the group and the machine; the user and the key are kept.
    await vm_run(reaching, ['new', 'store', '--ssh', 'off']);
    surface.answers = ['y'];
    expect((await vm_run(reaching, ['build', 'store'])).status).toBe('ok');
    expect(lines).toHaveLength(2);
    expect(lines[1]?.input).toContain('while sudo iptables -C INPUT -p tcp --dport 2222');
    expect(store.record_read('store')?.host?.ssh).toMatchObject({ on: false, user: 'ops' });
  });

  it('asks before any apply, naming the free stack its plan made, and a no makes nothing that bills', async () => {
    await vm_run(context, ['new', 'store', ...STORE_LINE]);
    surface.answers = ['n'];
    expect(plain((await vm_run(context, ['build', 'store'])).rendered)).toContain('stopped before the apply; nothing was built (the declaration is kept as written; made, free, for the plan: its data stack fake-stack-vmData-store; vm build store plans and asks again)');
    expect(world.moduleStacks.get('fake-stack-vmData-store')?.applied).toBeNull();
    expect(world.moduleStacks.has('fake-stack-vmMachine-store')).toBe(false);
  });

  it('resizes a VM that stands, in place: told it reboots, its filesystems grown after; a replace refused unless --allow-alter', async () => {
    const lines: string[] = [];
    const resizing: VmCommandContext = { ...context, remote_open: async () => ({ run: async (line: string) => { lines.push(line); return { code: 0, stdout: line.includes('/srv/data') ? '  100G\n' : '  80G\n', stderr: '' }; } }) };
    await vm_run(resizing, ['new', 'store', ...STORE_LINE]);
    surface.answers = ['y', 'y'];
    await vm_run(resizing, ['build', 'store']);
    await chris_seed('store');
    // More memory and vCPUs reshape the machine, which the cloud reboots: said before the apply, with what runs on it.
    await vm_run(resizing, ['new', 'store', '--vcpu', '4', '--memory', '16']);
    surface.answers = ['y'];
    const reshaped: CommandEnvelope = await vm_run(resizing, ['build', 'store']);
    expect(reshaped.status).toBe('ok');
    expect(surface.asked.at(-1)).toBe('vm build store: 2 → 4 vCPU, memory 8 → 16 GiB. store reboots to take its new shape: it, and ChRIS at https://cube.example/api/v1/, is down a few minutes. $37.83 → $71.41 a month. A NO builds nothing; the declaration stays written. Continue? [y/N]');
    expect(store.record_read('store')?.seen).toMatchObject({ vcpus: 4, memoryGib: 16 });
    expect(lines).toEqual([]);
    // A disk and the data volume grow online, and their filesystems are grown after, so the space appears.
    await vm_run(resizing, ['new', 'store', '--disk', '80', '--data', '100']);
    surface.answers = ['y'];
    const grown: CommandEnvelope = await vm_run(resizing, ['build', 'store']);
    expect(grown.status).toBe('ok');
    expect(surface.asked.at(-1)).toContain('data 50 → 100 GB, boot disk 50 → 80 GB. Grown online, no reboot. $71.41 → ');
    expect(surface.asked.at(-1)).not.toContain('reboots');
    expect(lines).toHaveLength(2);
    expect(lines[0]).toContain('growpart');
    expect(lines[1]).toContain('resize2fs "$dev"');
    expect(store.record_read('store')?.growOwed).toBeUndefined();
    // A filesystem not grown is owed, and the next build grows it though the plan reads nothing to do.
    const failing: VmCommandContext = { ...context, remote_open: async () => ({ run: async () => ({ code: 1, stdout: '', stderr: 'resize2fs: busy' }) }) };
    await vm_run(failing, ['new', 'store', '--data', '120']);
    surface.answers = ['y'];
    expect((await vm_run(failing, ['build', 'store'])).renderedErr).toContain('vm build: store: the disks grew but their filesystems did not: vm-store-grow: failed: growing /srv/data: resize2fs: busy (vm build store tries again)');
    expect(store.record_read('store')?.growOwed).toEqual({ boot: false, data: true });
    // The data volume grew alone (no machine applied): the build is still done for what was declared.
    expect(store.record_read('store')?.builtSpec).toMatchObject({ data: 120, disk: 80, vcpu: 4 });
    expect(plain((await vm_run(resizing, ['build', 'store'])).rendered)).toContain('store: the plan has nothing to do; growing the filesystems an earlier build did not grow');
    expect(store.record_read('store')?.growOwed).toBeUndefined();
    // A shrink and a new OS (a new machine) are refused unless asked by name.
    await vm_run(resizing, ['new', 'store', '--os', 'ubuntu-24.04']);
    expect((await vm_run(resizing, ['build', 'store'])).renderedErr).toContain('vm build: store: the machine plan the machine is replaced: a new machine with a new host key (the data volume stays): refused unless vm build store --allow-alter');
  });

  it('opens a shell session on the network\'s bastion and gives the line, under the shell tier', async () => {
    await vm_run(context, ['new', 'store', ...STORE_LINE]);
    surface.answers = ['y', 'y'];
    await vm_run(context, ['build', 'store']);
    // A surface that relays a shell is not the grant: the key is made and the session opened from this host, the
    // shell tier's alone. Refused, no session is asked for.
    (surface.capabilities as { shellCommands: boolean }).shellCommands = true;
    expect((await vm_run(context, ['shell', 'store'])).renderedErr).toBe('vm shell: this session may not start programs on its host; start the session with --host-control=shell\n');
    expect(world.sessions).toEqual([]);
    // A host that keeps nothing of it: refused before the tenancy is asked, a record made or a key restored.
    let lookups: number = 0;
    const cold: VmStore = new VmStore(join(root, 'vms-cold'));
    const coldNets: NetStore = new NetStore(join(root, 'nets-cold'));
    const counted = { ...context.driver, instances_find: async (...args: Parameters<CloudDriver['instances_find']>) => { lookups += 1; return context.driver.instances_find(...args); }, clusters_find: async (...args: Parameters<CloudDriver['clusters_find']>) => { lookups += 1; return context.driver.clusters_find(...args); } } as CloudDriver;
    expect((await vm_run({ ...context, store: cold, nets: coldNets, driver: counted }, ['shell', 'store'])).renderedErr).toBe('vm shell: this session may not start programs on its host; start the session with --host-control=shell\n');
    expect([lookups, cold.record_read('store'), existsSync(join(root, 'vms-cold'))]).toEqual([0, null, false]);
    (surface.capabilities as { engineProcesses?: boolean }).engineProcesses = true;
    const shell = await vm_run(context, ['shell', 'store']);
    expect(plain(shell.rendered)).toContain("-W %h:%p -o Port=22 ocid1.bastionsession.oc1..fake-1@host.bastion.us-ashburn-1.fake.example' ubuntu@10.40.0.10");
    expect(world.sessions).toEqual([{ bastionId: 'ocid1.bastion.oc1..fake-scratch', privateIp: '10.40.0.10' }]);
    expect(sshLine_build({ sessionId: 's', host: 'h' }, '/k/ssh/id_ed25519', '10.0.0.5')).toBe("ssh -o IdentityFile=/k/ssh/id_ed25519 -o IdentitiesOnly=yes -o StrictHostKeyChecking=accept-new -o UserKnownHostsFile=/k/ssh/known_hosts -o 'ProxyCommand=ssh -o IdentityFile=/k/ssh/id_ed25519 -o IdentitiesOnly=yes -o StrictHostKeyChecking=accept-new -o UserKnownHostsFile=/k/ssh/known_hosts -W %h:%p -o Port=22 s@h' ubuntu@10.0.0.5");
  });

  it('refuses --ssh-key-file without the files tier on both public paths, vm new and its line\'s status, before the file is touched', async () => {
    const dir: string = mkdtempSync(join(tmpdir(), 'stratus-vmkey-'));
    const real: string = join(dir, 'id.pub');
    writeFileSync(real, 'ssh-ed25519 AAAA me@host\n');
    const words: string = "--ssh-key-file: the session's host disk is nobody's; start the session with --host-control=files";
    const lines = new Map(lineStatusProviders_make({ nets, vms: store }).map((provider) => [provider.verb, provider]));
    for (const keyFile of [real, join(dir, 'missing.pub')]) {
      const made: CommandEnvelope = await vm_run(context, ['new', 'keyed', ...STORE_LINE, '--ssh-key-file', keyFile]);
      expect(made.renderedErr).toContain(words);
      expect(store.record_read('keyed')).toBeNull();
      const preview = await lines.get('vm')?.read(['vm', 'new', 'keyed', ...STORE_LINE, '--ssh-key-file', keyFile]);
      expect(JSON.stringify(preview)).toContain(words);
    }
  });

  it('in READ, building and tearing down each refuse through the one tier refusal, before anything is asked', async () => {
    await vm_run(context, ['new', 'store', ...STORE_LINE]);
    surface.answers = ['y', 'y'];
    await vm_run(context, ['build', 'store']);
    await vm_run(context, ['protect', 'store', 'off']);
    (surface.capabilities as { tasks?: boolean }).tasks = false;
    surface.asked = [];
    try {
      expect((await vm_run(context, ['build', 'store'])).renderedErr).toBe(`vm build: ${TIER_REFUSAL}\n`);
      expect((await vm_run(context, ['teardown', 'store'])).renderedErr).toBe(`vm teardown: ${TIER_REFUSAL}\n`);
      expect(surface.asked).toEqual([]);
    } finally {
      (surface.capabilities as { tasks?: boolean }).tasks = true;
    }
  });

  it('tears down only when unprotected: the machine, keeping the data; --all takes the data on the name typed back', async () => {
    await vm_run(context, ['new', 'store', ...STORE_LINE]);
    surface.answers = ['y', 'y'];
    await vm_run(context, ['build', 'store']);
    expect((await vm_run(context, ['teardown', 'store'])).renderedErr).toBe('vm teardown: store: protected (vm protect store off)\n');
    const lines = new Map(lineStatusProviders_make({ nets, vms: store }).map((provider) => [provider.verb, provider]));
    // The lock and teardown lines stand as the record and the tenancy say, never 'no verb reads it'.
    expect(await lines.get('vm')?.read(['vm', 'protect', 'store', 'off'])).toEqual({ state: 'ready', detail: expect.stringMatching(/^protected now \(kept in the tenancy, set \d{4}-\d\d-\d\d \d\d:\d\d UTC\); this line removes the protection \(the teardown after it still asks first\)$/) });
    expect(await lines.get('vm')?.read(['vm', 'teardown', 'store'])).toMatchObject({ state: 'not yet', detail: expect.stringContaining('protected (vm protect store off first)') });
    expect(plain((await vm_run(context, ['protect', 'store', 'off'])).rendered)).toBe('store: unprotected: vm teardown store may remove it\nsaved in the tenancy, so every session sees it\n');
    expect(await lines.get('vm')?.read(['vm', 'protect', 'store', 'off'])).toEqual({ state: 'done', detail: expect.stringMatching(/^unprotected \(kept in the tenancy, set .* UTC\)$/) });
    surface.answers = ['y'];
    expect(plain((await vm_run(context, ['teardown', 'store'])).rendered)).toBe('store: its machine is gone; its data and address stay (vm build store rebuilds the machine on them)\n');
    expect(surface.asked.at(-1)).toContain('keep its data volume, backups and address 203.0.113.10 ($0.003 an hour, $2.13 a month)');
    expect([requests.at(-1)?.purpose, requests.at(-1)?.subject]).toEqual(['stratus.vm.teardown.machine', { vm: 'store' }]);
    expect(world.removed).toEqual(['stack fake-stack-vmMachine-store']);
    // Each part is a step on the record, the state shown as each began and ended: the machine gone, the data kept.
    expect(store.record_read('store')?.teardown?.steps).toMatchObject({ machine: { state: 'done', started: expect.any(String), ended: expect.any(String) }, data: { state: 'kept', note: expect.stringContaining('kept: the data volume') } });
    await vm_run(context, ['status']);
    expect(await lines.get('vm')?.read(['vm', 'teardown', 'store'])).toMatchObject({ state: 'done', detail: expect.stringMatching(/^its machine is gone \(read from the tenancy \d\d:\d\d UTC\)$/) });
    expect(await lines.get('vm')?.read(['vm', 'teardown', 'store', '--all'])).toMatchObject({ state: 'ready', detail: expect.stringContaining('its machine is gone; its data remains') });
    const row = ((await vm_run(context, ['status'])).model as { data: { vms: Array<{ name: string; retired?: boolean; teardown?: { steps: Array<{ name: string; state: string }> } | null }> } }).data.vms.find((one) => one.name === 'store');
    expect(row?.teardown?.steps.map((one) => `${one.name}:${one.state}`)).toEqual(['machine:done', 'data:kept']);
    // What the teardown keeps by its own default is kept on purpose: the machine with only its data left is retired.
    expect(row?.retired).toBe(true);
    expect(plain((await vm_run(context, ['store'])).rendered)).toContain('store  DATA KEPT');
    surface.answers = ['y'];
    await vm_run(context, ['build', 'store']);
    expect(store.record_read('store')?.built).toEqual(expect.any(String));
    surface.answers = ['stor'];
    expect(plain((await vm_run(context, ['teardown', 'store', '--all'])).rendered)).toContain('stor is not store: nothing removed');
    expect([requests.at(-1)?.purpose, requests.at(-1)?.subject]).toEqual(['stratus.vm.teardown', { vm: 'store' }]);
    surface.answers = ['store'];
    expect(plain((await vm_run(context, ['teardown', 'store', '--all'])).rendered)).toBe('store: torn down completely; its spec stays (vm build store builds it again, empty)\n');
    expect(world.removed.slice(-2)).toEqual(['stack fake-stack-vmMachine-store', 'stack fake-stack-vmData-store']);
    expect(store.record_read('store')?.teardown?.steps['data']?.state).toBe('done');
    expect(store.record_read('store')).toMatchObject({ gone: expect.any(String) });
    expect(((await vm_run(context, ['status'])).model as { data: { vms: Array<{ name: string; retired?: boolean }> } }).data.vms.find((one) => one.name === 'store')?.retired).toBe(true);
    expect(store.record_read('store')?.image).toBeUndefined();
    expect(store.spec_read('store')).toMatchObject({ spec: expect.any(Object) });
  });

  it('reads a VM from the tenancy into one write: the declaration and what the tenancy says of it, never half a record', async () => {
    await vm_run(context, ['new', 'store', ...STORE_LINE]);
    surface.answers = ['y', 'y'];
    await vm_run(context, ['build', 'store']);
    const other: VmStore = new VmStore(join(root, 'vms-other'));
    const otherNets: NetStore = new NetStore(join(root, 'nets-other'));
    const target: string = join(other.folder_derive('store'), 'state.json');
    const written: string[] = [];
    const rename = fs.renameSync;
    // The record's first write is read as it would land, then refused: what a crash at that point would leave.
    const spy = jest.spyOn(fs, 'renameSync').mockImplementation(((from: fs.PathLike, to: fs.PathLike): void => {
      if (to === target) {
        written.push(fs.readFileSync(from, 'utf-8'));
        throw Object.assign(new Error('EIO'), { code: 'EIO' });
      }
      rename(from, to);
    }) as typeof fs.renameSync);
    await expect(vmTakeover_run({ store: other, nets: otherNets, driver: context.driver, builder: context.builder, region: 'us-ashburn-1' }, 'store')).rejects.toThrow('EIO');
    spy.mockRestore();
    expect(written).toHaveLength(1);
    expect(JSON.parse(written[0] ?? '{}')).toMatchObject({ name: 'store', takenFrom: expect.any(String), placeId: expect.any(String), machineStackRef: 'fake-stack-vmMachine-store', protectedAt: expect.any(String), spec: expect.any(String) });
    expect(other.record_read('store')).toBeNull();
  });

  it('reads a VM another session built from the tenancy, whole: its stacks, its network, its SSH key and ChRIS from the vault; any host then resizes it', async () => {
    // Session A builds the store and deploys ChRIS on it; a second host, keeping nothing, lists the tenancy.
    await vm_run(context, ['new', 'store', ...STORE_LINE]);
    surface.answers = ['y', 'y'];
    await vm_run(context, ['build', 'store']);
    await chris_seed('store');
    const built: VmRecord = store.record_read('store') as VmRecord;
    expect(JSON.parse(world.kept.get('mise-vm-store') ?? '{}')).toMatchObject({ vm: 'store', ssh: { publicKey: expect.stringContaining('stratus-store') }, chris: { record: { url: 'https://cube.example/api/v1/' }, secrets: { adminPassword: 'pw' } } });
    const other: VmStore = new VmStore(join(root, 'vms-other'));
    const otherNets: NetStore = new NetStore(join(root, 'nets-other'));
    const there: VmCommandContext = { ...context, store: other, nets: otherNets, remote_open: async () => ({ run: async () => ({ code: 0, stdout: '100G\n', stderr: '' }) }) };
    const status: CommandEnvelope = await vm_run(there, ['status']);
    // Listed with its records, never as found: the cache filled from the tenancy.
    expect(status.rendered).not.toContain('found');
    expect((status.model as { data: { vms: Array<{ name: string; state: string; keyless?: boolean; chris: { url: string } | null }> } }).data.vms).toMatchObject([{ name: 'store', state: 'built', keyless: false, chris: { url: 'https://cube.example/api/v1/' } }]);
    expect(other.record_read('store')).toMatchObject({
      takenFrom: expect.any(String), placeId: built.placeId, dataStackRef: 'fake-stack-vmData-store', machineStackRef: 'fake-stack-vmMachine-store', protected: true,
      machineOutputs: built.machineOutputs, dataOutputs: built.dataOutputs, chris: { url: 'https://cube.example/api/v1/' }, image: built.image,
    });
    expect(otherNets.record_read('scratch')).toMatchObject({ placeId: built.placeId, outputs: { bastion_id: 'ocid1.bastion.oc1..fake-scratch' }, clientCidr: '134.174.21.21/32' });
    expect(readFileSync(join(other.folder_derive('store'), 'ssh', 'id_ed25519'), 'utf-8')).toBe(readFileSync(join(store.folder_derive('store'), 'ssh', 'id_ed25519'), 'utf-8'));
    expect(JSON.parse(readFileSync(join(other.folder_derive('store'), 'auth', 'chris.json'), 'utf-8'))).toMatchObject({ adminPassword: 'pw' });
    // The second host resizes it as the first would; the first host's cache then reads the tenancy again.
    await vm_run(there, ['new', 'store', '--memory', '16']);
    surface.answers = ['y'];
    expect((await vm_run(there, ['build', 'store'])).status).toBe('ok');
    expect(surface.asked.at(-1)).toContain('memory 8 → 16 GiB. store reboots');
    await vm_run(context, ['status']);
    expect(store.spec_read('store')).toMatchObject({ spec: { memory: 16 } });
    // Torn down whole from either host, the tenancy's keep goes with it, and the other host's cache says so.
    await vm_run(there, ['protect', 'store', 'off']);
    surface.answers = ['store'];
    expect(plain((await vm_run(there, ['teardown', 'store', '--all'])).rendered)).toContain('store: torn down completely');
    expect(world.kept.has('mise-vm-store')).toBe(false);
    await vm_run(context, ['status']);
    expect(store.record_read('store')).toMatchObject({ gone: expect.any(String) });
    // A VM the tenancy keeps no key for (built before keys were kept) is read and torn down, never reached.
    await vm_run(context, ['new', 'old', ...STORE_LINE]);
    surface.answers = ['y'];
    await vm_run(context, ['build', 'old']);
    world.kept.delete('mise-vm-old');
    const third: VmCommandContext = { ...context, store: new VmStore(join(root, 'vms-third')), nets: new NetStore(join(root, 'nets-third')) };
    const keyless = ((await vm_run(third, ['status'])).model as { data: { vms: Array<{ name: string; keyless?: boolean }> } }).data.vms.find((one) => one.name === 'old');
    expect(keyless?.keyless).toBe(true);
    expect((await vm_run(third, ['build', 'old'])).renderedErr).toContain('vm build: old: the tenancy has no SSH key for it, and neither does this host');
    // A VM made outside stratus is read, never taken over.
    seen.instances = [{ name: 'lab-box', id: 'ocid1.instance.lab', state: 'running', region: 'us-ashburn-1', created: '', tags: {}, raw: {}, shape: 'VM.Standard.E5.Flex', zone: 'AD-1', ips: ['10.0.0.9'], vcpus: 2, memoryGib: 8, containerId: built.placeId as string }];
    expect((await vm_run(there, ['protect', 'lab-box', 'off'])).renderedErr).toContain('vm protect: lab-box: made outside stratus (no mise-service tag): stratus only changes what it built');
  });

  it('keeps a declaration in the tenancy from a MANAGE session, so another host reads it declared and not built; at READ it stays here and says so', async () => {
    await vm_run(context, ['new', 'store', ...STORE_LINE]);
    surface.answers = ['y', 'y'];
    await vm_run(context, ['build', 'store']);
    // A bigger disk declared here reaches the vault with when it was declared.
    expect(plain((await vm_run(context, ['new', 'store', '--disk', '180'])).rendered)).toContain('disk 50 → 180; already built: vm build store plans the change and asks first\nsaved in the tenancy, so every session sees this declaration');
    expect(JSON.parse(world.kept.get('mise-vm-store') as string).declared).toMatchObject({ spec: { disk: 180 } });
    // Another host reads the store whole from the tenancy: built at 50, declared 180, and its build line says what a build would change.
    const there: VmCommandContext = { ...context, store: new VmStore(join(root, 'vms-there')), nets: new NetStore(join(root, 'nets-there')) };
    const row = ((await vm_run(there, ['status'])).model as { data: { vms: Array<{ name: string; declaredKept?: boolean; stands?: { vcpu: number | null } | null }> } }).data.vms.find((one) => one.name === 'store');
    expect(there.store.spec_read('store')).toMatchObject({ spec: { disk: 180 } });
    expect(row?.declaredKept).toBe(true);
    expect(row?.stands?.vcpu).toBe(2);
    // The rest of what runs is read from the tenancy too: the ports its security group opens to the internet, its data's backups, its OS.
    expect(row?.stands).toMatchObject({ open: [80, 443], backup: 'daily', os: 'ubuntu-26.04' });
    expect(plain((await vm_run(there, ['store'])).rendered)).toMatch(/runs {6}2 vCPU · 8 GiB · disk 50 GB · data 50 GB · open 80,443 · backups daily · ubuntu-26\.04 {2}\(read from the tenancy \d\d:\d\d UTC\)/);
    const providers = new Map(lineStatusProviders_make({ nets: there.nets, vms: there.store }).map((provider) => [provider.verb, provider]));
    // Every part is compared with what runs, read from the tenancy: the disk as its volume's size.
    expect(await providers.get('vm')?.read(['vm', 'build', 'store'])).toMatchObject({ state: 'changed', detail: 'declared, not built: disk 50 → 180 GB; the build plans and asks' });
    // A port declared since is said against what the security group opens now.
    await vm_run(there, ['new', 'store', '--open', '80,443,8080']);
    expect(await providers.get('vm')?.read(['vm', 'build', 'store'])).toMatchObject({ state: 'changed', detail: 'declared, not built: disk 50 → 180 GB, open 80,443 → 80,443,8080; the build plans and asks' });
    await vm_run(there, ['new', 'store', '--open', '80,443']);
    // A keep written from a host whose declaration is older takes the vault's newer one; nothing it lacks is dropped.
    await vm_run(context, ['new', 'store', '--disk', '200']);
    there.store.record_update('store', (current: VmRecord): void => { current.declared = '2000-01-01T00:00:00.000Z'; });
    await vmKept_write(context.builder as CloudBuilder, there.store, 'store', 'us-ashburn-1', { log: (): void => undefined, signal: new AbortController().signal });
    expect(JSON.parse(world.kept.get('mise-vm-store') as string)).toMatchObject({ declared: { spec: { disk: 200 } }, ssh: { publicKey: expect.any(String) } });
    expect(there.store.spec_read('store')).toMatchObject({ spec: { disk: 200 } });
    // At READ a declaration stays on this host and says so; the vault keeps the last one a MANAGE session made.
    (surface.capabilities as { tasks?: boolean }).tasks = false;
    expect(plain((await vm_run(context, ['new', 'store', '--disk', '220'])).rendered)).toContain('kept on this host only; to keep it in the tenancy, run vm new again');
    expect(JSON.parse(world.kept.get('mise-vm-store') as string).declared.spec.disk).toBe(200);
    (surface.capabilities as { tasks?: boolean }).tasks = true;
    // Two keeps as one: each part from whichever holds it, the newer declaration of the two.
    const spec180: VmSpec = { ...SPEC, disk: 180 };
    expect(vmKept_merge({ vm: 'x', ssh: { privateKey: 'k', publicKey: 'p' }, declared: { spec: spec180, at: '2026-11-05' } }, { vm: 'x', declared: { spec: SPEC, at: '2026-11-04' } }))
      .toEqual({ vm: 'x', ssh: { privateKey: 'k', publicKey: 'p' }, declared: { spec: spec180, at: '2026-11-05' } });
  });

  it('keeps the lock in the tenancy: a lock set on one host holds on another, and stops its teardown there; at READ it stays here and says so', async () => {
    await vm_run(context, ['new', 'store', ...STORE_LINE]);
    surface.answers = ['y', 'y'];
    await vm_run(context, ['build', 'store']);
    const there: VmCommandContext = { ...context, store: new VmStore(join(root, 'vms-there')), nets: new NetStore(join(root, 'nets-there')) };
    await vm_run(there, ['status']);
    // Lifted here, the vault keeps it with when; the other host reads it lifted on its next listing.
    expect(plain((await vm_run(context, ['protect', 'store', 'off'])).rendered)).toContain('saved in the tenancy, so every session sees it');
    expect(JSON.parse(world.kept.get('mise-vm-store') as string).lock).toEqual({ protected: false, at: expect.any(String) });
    const row = async (): Promise<{ protected: boolean; lock?: { at: string; kept: boolean } } | undefined> =>
      ((await vm_run(there, ['status'])).model as { data: { vms: Array<{ name: string; protected: boolean; lock?: { at: string; kept: boolean } }> } }).data.vms.find((one) => one.name === 'store');
    expect(await row()).toMatchObject({ protected: false, lock: { kept: true } });
    expect(plain((await vm_run(there, ['store'])).rendered)).toMatch(/unprotected \(kept in the tenancy, set \d{4}-\d\d-\d\d \d\d:\d\d UTC\)/);
    // Locked again here: the other host, still holding it lifted, is refused its teardown by the vault's newer lock.
    await new Promise((resolve) => setTimeout(resolve, 5));
    await vm_run(context, ['protect', 'store', 'on']);
    expect(there.store.record_read('store')?.protected).toBe(false);
    expect((await vm_run(there, ['teardown', 'store'])).renderedErr).toBe('vm teardown: store: protected (vm protect store off)\n');
    expect(there.store.record_read('store')?.protected).toBe(true);
    // At READ the lock is this host's alone, and the line and the listing say so.
    (surface.capabilities as { tasks?: boolean }).tasks = false;
    await new Promise((resolve) => setTimeout(resolve, 5));
    expect(plain((await vm_run(there, ['protect', 'store', 'off'])).rendered)).toContain('kept on this host only; to keep the lock in the tenancy, run vm protect again');
    expect(JSON.parse(world.kept.get('mise-vm-store') as string).lock.protected).toBe(true);
    expect(await row()).toMatchObject({ protected: false, lock: { kept: false } });
    (surface.capabilities as { tasks?: boolean }).tasks = true;
    expect(vmKept_merge({ vm: 'x', lock: { protected: true, at: '2026-11-05' } }, { vm: 'x', lock: { protected: false, at: '2026-11-04' } })).toEqual({ vm: 'x', lock: { protected: true, at: '2026-11-05' } });
    // A ChRIS record: the newer deploy wins, so a session holding an older one never overwrites a replay kept from elsewhere.
    const older = { record: { profile: 'minimal', compute: 'NERC', host: null, url: 'u', deployed: '2026-11-04T20:56:45Z' }, secrets: { djangoKey: 'd', postgresPassword: 'p', pfconSecretKey: 's', pfconPassword: 'f', adminPassword: 'a' } };
    const newer = { ...older, record: { ...older.record, deployed: '2026-11-06T14:27:04Z', image: 'ghcr.io/fnndsc/cube:6.11.0' } };
    expect(vmKept_merge({ vm: 'x', chris: newer }, { vm: 'x', chris: older }).chris).toEqual(newer);
    expect(vmKept_merge({ vm: 'x', chris: older }, { vm: 'x', chris: newer }).chris).toEqual(newer);
    // A ChRIS deployed from another host, kept in the vault, is taken on the next listing when newer than this host's.
    const deployed = { profile: 'minimal', compute: 'NERC', host: null, url: 'https://cube.example/api/v1/', deployed: '2026-11-05T14:51:00.000Z', image: 'ghcr.io/fnndsc/cube:6.11.0', porterVersion: '0.9.11' };
    const keep = JSON.parse(world.kept.get('mise-vm-store') as string);
    world.kept.set('mise-vm-store', JSON.stringify({ ...keep, chris: { record: deployed, secrets: { djangoKey: 'd', postgresPassword: 'p', pfconSecretKey: 's', pfconPassword: 'f', adminPassword: 'a' } } }));
    there.store.record_update('store', (current: VmRecord): void => { current.chris = { ...deployed, deployed: '2026-11-04T00:00:00.000Z', image: undefined as unknown as string }; });
    await vm_run(there, ['status']);
    expect(there.store.record_read('store')?.chris).toMatchObject({ deployed: '2026-11-05T14:51:00.000Z', image: 'ghcr.io/fnndsc/cube:6.11.0', porterVersion: '0.9.11' });
  });

  it('stops a teardown when the tenancy\'s keep does not read whole, never falling back to this host\'s lock', async () => {
    await vm_run(context, ['new', 'store', ...STORE_LINE]);
    surface.answers = ['y', 'y'];
    await vm_run(context, ['build', 'store']);
    await vm_run(context, ['protect', 'store', 'off']);
    expect(store.record_read('store')?.protected).toBe(false);
    // Locked since on another host, beside a declaration this host could not read back.
    const keep = JSON.parse(world.kept.get('mise-vm-store') as string);
    const spec = (store.spec_read('store') as { spec: VmSpec }).spec;
    world.kept.set('mise-vm-store', JSON.stringify({ ...keep, vm: 'store', lock: { protected: true, at: '2099-01-01T00:00:00.000Z' }, declared: { spec: { ...spec, vcpu: 0 }, at: '2099-01-01T00:00:00.000Z' } }));
    const asked: number = requests.length;
    surface.answers = ['y', 'store'];
    expect((await vm_run(context, ['teardown', 'store'])).renderedErr).toMatch(/^vm teardown: store: mise-vm-store: the tenancy's secret is not a VM record \(declared\.spec: vcpu /);
    expect(requests.length).toBe(asked);
    expect(store.record_read('store')?.machineStackRef).toBeDefined();
  });

  it('lists the VMs the tenancy runs beside those kept here, and refuses to declare over one (the tenancy is the truth)', async () => {
    const instance = (name: string, tags: Record<string, string>, state: string = 'running'): FoundInstance => ({
      name, id: `ocid1.instance.${name}`, state, region: 'us-ashburn-1', created: '', tags, raw: {}, shape: 'VM.Standard.E5.Flex', zone: 'AD-1',
      ips: ['10.20.0.234', '129.158.63.113'], vcpus: 2, memoryGib: 8, containerId: 'ocid1.compartment.services',
    });
    seen.instances = [
      instance('store', { 'mise-service': 'store', 'mise-chris': 'https://cube.chrisproject.org/api/v1/', 'mise-porter': 'porter.chrisproject.org' }),
      instance('lab-box', {}, 'stopped'),
      // A cluster's node is the cluster's, never a VM.
      instance('harbor-cp-1', { 'openshift-tags.openshift-resource': 'openshift-resource-infra' }),
    ];
    // A VM whose machine is gone and whose tagged data stack stands.
    seen.stacks = [{ tagKey: 'mise-service', name: 'old', stack: { id: 'ocid1.ormstack.old', state: 'active', compartmentId: 'c' }, compartmentId: null, region: 'us-ashburn-1' }];
    await vm_run(context, ['new', 'mine', '--net', 'scratch', '--vcpu', '2', '--memory', '8', '--disk', '50', '--data', '50', '--os', 'ubuntu-26.04']);
    const status: CommandEnvelope = await vm_run(context, ['status']);
    expect(status.rendered).toContain('store  found running  built by stratus, no record in this session');
    expect(status.rendered).toContain('lab-box  found stopped  made outside stratus');
    expect(status.rendered).toContain('old  found data only');
    expect(status.rendered).toContain('address  129.158.63.113');
    expect(status.rendered).toContain('chris    https://cube.chrisproject.org/api/v1/, porter porter.chrisproject.org');
    expect((status.model as { data: { vms: Array<{ name: string; found?: { chris?: { url: string; porter: string | null } | null } | null }> } }).data.vms.find((one) => one.name === 'store')?.found?.chris).toEqual({ url: 'https://cube.chrisproject.org/api/v1/', porter: 'porter.chrisproject.org' });
    expect(status.rendered).not.toContain('harbor-cp-1');
    const rows = (status.model as { data: { vms: Array<{ name: string; state: string; found?: { state: string; tagged: boolean } | null }> } }).data.vms;
    expect(rows.map((row) => `${row.name}:${row.state}:${row.found?.state ?? ''}`)).toEqual(['mine:declared:', 'lab-box:found:stopped', 'old:found:data only', 'store:found:running']);
    // A found VM is read by name, and a name the tenancy runs is never declared over.
    expect((await vm_run(context, ['store'])).rendered).toContain('store  found running');
    const over: CommandEnvelope = await vm_run(context, ['new', 'store', '--net', 'scratch', '--vcpu', '2', '--memory', '8', '--disk', '50', '--data', '50', '--os', 'ubuntu-26.04']);
    expect(over.status).toBe('error');
    expect(over.renderedErr).toContain('the tenancy already runs a VM by that name (built by another stratus session)');
    expect(store.record_read('store')).toBeNull();
  });

  it('brings its cache in line with what the tenancy says: a first sighting noted, a machine gone marked, a take that fails said and left found', async () => {
    await vm_run(context, ['new', 'store', ...STORE_LINE]);
    surface.answers = ['y', 'y'];
    await vm_run(context, ['build', 'store']);
    // A machine this host has not yet seen: the listing notes what it saw.
    store.record_update('store', (current: VmRecord): void => { delete current.seen; });
    await vm_run(context, ['status']);
    expect(store.record_read('store')?.seen).toEqual({ instanceId: 'ocid1.instance.oc1..fake-store', vcpus: 2, memoryGib: 8 });
    // A VM another session built that cannot be read in: said, and listed as found.
    const placeId: string = store.record_read('store')?.placeId as string;
    seen.instances = [{ name: 'other', id: 'ocid1.instance.other', state: 'running', region: 'us-ashburn-1', created: '', tags: { 'mise-service': 'other' }, raw: {}, shape: 'VM.Standard.E5.Flex', zone: 'AD-1', ips: ['10.40.0.11'], vcpus: 2, memoryGib: 8, containerId: placeId }];
    const builder: CloudBuilder = context.builder as CloudBuilder;
    const stacksRead = builder.moduleStacks_read;
    builder.moduleStacks_read = async (): Promise<never> => { throw new Error('stacks unread'); };
    const listed: string = plain((await vm_run(context, ['status'])).rendered);
    builder.moduleStacks_read = stacksRead;
    expect(listed).toContain('other: not read from the tenancy (stacks unread)\n');
    expect(listed).toContain('other  found running');
    seen.instances = [];
    // Its machine gone from the tenancy, its data standing: the cache says the machine was torn down.
    world.moduleStacks.delete('fake-stack-vmMachine-store');
    expect(plain((await vm_run(context, ['store'])).rendered)).toContain('machine torn down');
    expect(store.record_read('store')).toMatchObject({ machineGone: expect.any(String) });
    expect(store.record_read('store')?.built).toBeUndefined();
    // Additional takeover, reconcile, truth, and keep gather branches:
    expect(vmKept_gather(store, 'ghost')).toBeNull();
    store.record_update('store', (rec): void => { delete rec.declared; delete rec.protected; delete rec.chris; });
    expect(vmKept_gather(store, 'store')?.declared).toBeUndefined();
    const place: string = store.record_read('store')?.placeId as string;
    await vm_run(context, ['new', 'peer', ...STORE_LINE]);
    store.record_update('peer', (rec): void => { rec.placeId = place; });
    store.file_write('peer', 'plan-machine.json', '{}');
    store.declare('far', SPEC, 'eu-frankfurt-1');
    seen.instances = [
      { name: 'peer', id: 'ocid1.instance.peer', state: 'running', region: 'us-ashburn-1', created: '', tags: { 'mise-service': 'peer' }, raw: {}, shape: 'VM.Standard.E5.Flex', zone: 'AD-1', ips: ['10.40.0.12'], containerId: place },
      { name: 'strthrow', id: 'ocid1.instance.strthrow', state: 'running', region: 'us-ashburn-1', created: '', tags: { 'mise-service': 'strthrow' }, raw: {}, shape: 'VM.Standard.E5.Flex', zone: 'AD-1', ips: ['10.40.0.13'], containerId: place },
    ];
    builder.moduleStacks_read = async (req) => { if (req.owner === 'strthrow') throw 'string-err'; return stacksRead.call(builder, req); };
    expect(plain((await vm_run(context, ['status'])).rendered)).toContain('strthrow: not read from the tenancy (string-err)');
    builder.moduleStacks_read = stacksRead;
    store.file_write('peer', 'plan-machine.json', '');
    rmSync(join(store.folder_derive('peer'), 'plan-machine.json'), { force: true });
    // Now peer has record.built === undefined and seen.instances has peer, then delete seen with undefined vcpus/memoryGib:
    await vm_run(context, ['status']);
    store.record_update('peer', (rec): void => { rec.built = 'now'; delete rec.seen; });
    await vm_run(context, ['status']);
    expect(store.record_read('peer')?.seen).toEqual({ instanceId: 'ocid1.instance.peer', vcpus: 0, memoryGib: 0 });
    seen.instances = [];
    // vmTakeover_run direct error and data-only branches:
    seen.stacks = [{ tagKey: 'mise-service', name: 'placeless', stack: null, compartmentId: null, region: 'us-ashburn-1' }];
    expect(await vmTakeover_run({ store, nets, driver: context.driver, builder: context.builder, region: 'us-ashburn-1' }, 'placeless')).toEqual({ error: 'placeless: the cloud does not report its compartment' });
    seen.stacks = [{ tagKey: 'mise-service', name: 'orphan', stack: null, compartmentId: 'ocid1.compartment.orphan', region: 'us-ashburn-1' }];
    expect(await vmTakeover_run({ store, nets, driver: context.driver, builder: null, region: 'us-ashburn-1' }, 'orphan')).toEqual({ error: "orphan: this cloud cannot read a VM's stacks" });
    world.moduleStacks.set('s-orphan-d', { module: 'vmData', owner: 'orphan', tag: 'mise-service', placeId: 'ocid1.compartment.orphan', planned: {}, applied: {} });
    expect(await vmTakeover_run({ store, nets, driver: context.driver, builder: context.builder, region: 'us-ashburn-1' }, 'orphan')).toEqual({ error: 'orphan: its network was not found (no mise-net tag on its compartment)' });
    seen.stacks.push({ tagKey: 'mise-net', name: 'badnet', stack: null, compartmentId: 'ocid1.compartment.orphan', region: 'us-ashburn-1' } as never);
    const netFirstDriver = Object.assign(Object.create(context.driver) as CloudDriver, {
      clusters_find: async (tagKey: string, reg: string) => tagKey === 'mise-net' ? [{ name: 'badnet', stack: null, compartmentId: 'ocid1.compartment.orphan', region: reg }] : context.driver.clusters_find(tagKey, reg),
    });
    expect(await vmTakeover_run({ store, nets, driver: netFirstDriver, builder: context.builder, region: 'us-ashburn-1' }, 'orphan')).toEqual({ error: 'orphan: the network badnet: no stack for it was found in its compartment' });
    const dataOnlyTook = await vmTakeover_run({ store, nets, driver: context.driver, builder: context.builder, region: 'us-ashburn-1' }, 'store');
    expect('taken' in dataOnlyTook && dataOnlyTook.taken.builtSpec).toMatchObject({ vcpu: 2, memory: 8, dataBackup: 'daily', os: 'ubuntu-26.04' });
    world.moduleStacks.set('fake-stack-vmData-store', { module: 'vmData', owner: 'store', tag: 'mise-service', placeId: place, planned: {}, applied: { dataBackup: 'none' } });
    const dataNoneTook = await vmTakeover_run({ store, nets, driver: context.driver, builder: context.builder, region: 'us-ashburn-1' }, 'store');
    expect('taken' in dataNoneTook && dataNoneTook.taken.builtSpec?.dataBackup).toBe('none');
  });

  it('prices what it can: a price list that fails is not priced, a search that fails or no connection leaves what runs as last read', async () => {
    await vm_run(context, ['new', 'store', ...STORE_LINE]);
    const unpriced: VmCommandContext = { ...context, driver: { ...context.driver, prices_list: async (): Promise<never> => { throw new Error('no prices'); } } as unknown as CloudDriver };
    expect(plain((await vm_run(unpriced, ['cost', 'store'])).rendered)).toContain('store: 2 vCPU · 8 GiB · disk 50 GB · data 50 GB (daily backups): not priced (the cloud gave no list price for its shape or storage)\n');
    const unsearched: VmCommandContext = { ...context, driver: { ...context.driver, instances_find: async (): Promise<never> => { throw new Error('no search'); } } as unknown as CloudDriver };
    expect(plain((await vm_run(unsearched, ['cost'])).rendered)).toContain('could not search the tenancy (no search): showing what ran at the last read\n');
    const offline: VmCommandContext = { ...context, region: (): null => null };
    expect(plain((await vm_run(offline, ['cost'])).rendered)).toContain('not connected: could not read what runs\n');
  });

  it('with nothing to plan but the machine\'s own setup owed, asks; a no leaves the machine as it is, a yes sets it up', async () => {
    const lines: string[] = [];
    const reaching: VmCommandContext = { ...context, remote_open: async () => ({ run: async (line: string) => { lines.push(line); return { code: 0, stdout: 'stratus-host\n', stderr: '' }; } }) };
    await vm_run(reaching, ['new', 'store', ...STORE_LINE]);
    surface.answers = ['y', 'y'];
    await vm_run(reaching, ['build', 'store']);
    store.record_update('store', (current: VmRecord): void => { current.host = { ports: [80], ssh: null }; });
    surface.asked = [];
    surface.answers = ['n'];
    const declined: CommandEnvelope = await vm_run(reaching, ['build', 'store']);
    expect(surface.asked).toEqual(['vm build store: its firewall allows 80,443. Nothing bills. A NO changes nothing on the machine. Continue? [y/N]']);
    // Its own purpose: it acts on the machine and bills nothing, so no surface draws it in the billing tone.
    expect([requests.at(-1)?.purpose, requests.at(-1)?.subject]).toEqual(['stratus.vm.build.host', { vm: 'store' }]);
    expect(plain(declined.rendered)).toBe('stopped before setting the machine up; nothing changed on it (vm build store asks again)\n');
    expect(declined.model).toEqual({ kind: LINE_DECLINED_MODEL_KIND, data: { line: 'build' } });
    expect(lines).toEqual([]);
    surface.answers = ['y'];
    expect((await vm_run(reaching, ['build', 'store'])).status).toBe('ok');
    expect(lines).toEqual(['bash -s']);
    expect(store.record_read('store')?.host).toEqual({ ports: [80, 443], ssh: null });
  });

  it('refuses a verb it does not have, by name', async () => {
    expect((await vm_run(context, ['restart', 'store'])).renderedErr).toContain("vm: unexpected operand 'store'");
    expect(plain((await vm_run(context, ['constructor'])).rendered)).toContain('no VMs here or in the tenancy');
    expect((await vm_run(context, ['BadVerb'])).renderedErr).toContain('neither a verb');
    expect(plain((await vm_run({ ...context, region: () => null }, ['status'])).rendered)).toContain('the tenancy was not searched for VMs (not connected)');
    expect(plain((await vm_run(context, ['status'])).rendered)).toBe('no VMs here or in the tenancy: vm new <name> --net <network> --vcpu … declares one\n');
    expect((await vm_run(context, ['new', 'store', '--vcpu', '2'])).renderedErr).toBe('vm new: --net <network> is needed (net new declares one)\n');
    expect((await vm_run({ ...context, region: () => null }, ['new', 'store', ...STORE_LINE])).renderedErr).toBe("vm new: not connected: a VM is built in the session's region\n");
    const errDriver = { ...context.driver, instances_find: async (): Promise<never> => { throw new Error('search err'); } } as unknown as CloudDriver;
    expect((await vm_run({ ...context, driver: errDriver }, ['new', 'store', ...STORE_LINE])).renderedErr).toBe('vm new: store: could not search the tenancy (search err); refused, since a VM by that name may already exist\n');
    const strErrDriver = { ...context.driver, instances_find: async (): Promise<never> => { throw 'raw search err'; } } as unknown as CloudDriver;
    expect((await vm_run({ ...context, driver: strErrDriver }, ['new', 'store', ...STORE_LINE])).renderedErr).toBe('vm new: store: could not search the tenancy (raw search err); refused, since a VM by that name may already exist\n');
    expect(plain((await vm_run({ ...context, driver: errDriver }, ['status'])).rendered)).toContain('the tenancy was not searched for VMs (search err)');
    expect(plain((await vm_run({ ...context, driver: strErrDriver }, ['status'])).rendered)).toContain('the tenancy was not searched for VMs (raw search err)');
    const untaggedCollisionDriver = {
      ...context.driver,
      instances_find: async () => [{ name: 'store', id: 'i-1', state: 'running', region: 'us-ashburn-1', created: '', tags: {}, raw: {}, shape: 'VM.Standard.E5.Flex', zone: 'AD-1', ips: ['10.0.0.2'], vcpus: 2, memoryGib: 8 }],
      stacks_find: async () => [],
    } as unknown as CloudDriver;
    expect((await vm_run({ ...context, driver: untaggedCollisionDriver }, ['new', 'store', ...STORE_LINE])).renderedErr).toContain('the tenancy already runs a VM by that name (made outside stratus)');
    await vm_run(context, ['new', 'store', ...STORE_LINE]);
    expect((await vm_run(context, ['status', 'nope'])).renderedErr).toBe('vm: nope: no such VM (store)\n');
    expect(plain((await vm_run(context, ['status'])).rendered)).toContain('store  DECLARED');
    // A kept teardown record with started and no steps reports machine and data as not done:
    store.record_update('store', (rec): void => { rec.teardown = { started: '2026-11-01T00:00:00Z' } as unknown as NonNullable<VmRecord['teardown']>; });
    const statusWithTeardown = await vm_run(context, ['status']);
    expect((statusWithTeardown.model as { data: { vms: Array<{ teardown: { steps: Array<{ name: string; state: string }> } }> } }).data.vms[0]?.teardown.steps).toEqual([
      { name: 'machine', state: 'not done', started: null, ended: null, note: null },
      { name: 'data', state: 'not done', started: null, ended: null, note: null },
    ]);
    store.record_update('store', (rec): void => { delete rec.teardown; });
    const badSpecStore = Object.assign(Object.create(store) as VmStore, { spec_read: () => ({ error: 'bad yaml' }) });
    expect(plain((await vm_run({ ...context, store: badSpecStore }, ['status'])).rendered)).toContain('spec.yaml cannot be read');
    expect(plain((await vm_run({ ...context, store: badSpecStore }, ['cost'])).rendered)).toContain('its spec cannot be read');
    // Unpriced cost change and runs not priced:
    const unpricedDriver = { ...context.driver, prices_list: async (): Promise<never> => { throw new Error('no prices'); } } as unknown as CloudDriver;
    expect(plain((await vm_run({ ...context, driver: unpricedDriver }, ['cost', 'store', '--memory', '16'])).rendered)).toContain('not priced');
    store.record_update('store', (rec): void => { rec.stands = { vcpu: 2, memory: 8, disk: 50, data: 50, open: [], backup: 'daily', os: 'ubuntu-26.04', at: '2026-11-01T12:00:00Z' }; });
    expect(plain((await vm_run({ ...context, driver: unpricedDriver, region: () => null }, ['cost'])).rendered)).toContain('; runs not priced (read from the tenancy 12:00 UTC)');
    expect(plain((await vm_run({ ...context, region: () => null }, ['status'])).rendered)).toContain('open none');
    expect((await vm_run(context, ['build', 'nope'])).renderedErr).toContain('nope: no such VM');
    expect((await vm_run({ ...context, builder: null }, ['build', 'store'])).renderedErr).toBe('vm build: this cloud builds nothing yet\n');
    expect((await vm_run(context, ['teardown', 'nope'])).renderedErr).toContain('nope: no such VM');
    expect(plain((await vm_run(context, ['teardown', 'store', '--all'])).rendered)).toBe('store: nothing of it is built\n');
    expect(plain((await vm_run(context, ['teardown', 'store'])).rendered)).toBe('store: only its kept data is built (vm teardown --all removes that)\n');
    // Shell error paths:
    (surface.capabilities as { engineProcesses?: boolean }).engineProcesses = true;
    expect((await vm_run(context, ['shell', 'nope'])).renderedErr).toContain('nope: no such VM');
    expect((await vm_run(context, ['shell', 'store'])).renderedErr).toBe('vm shell: store: not built (vm build store)\n');
    store.record_update('store', (rec): void => { rec.built = '2026-11-01T00:00:00Z'; rec.machineOutputs = { private_ip: '10.40.0.10' }; });
    expect((await vm_run({ ...context, builder: null }, ['shell', 'store'])).renderedErr).toBe("vm shell: the session's cloud opens no shell sessions\n");
    nets.record_update('scratch', (rec): void => { rec.outputs = {}; });
    expect((await vm_run(context, ['shell', 'store'])).renderedErr).toBe('vm shell: store: the network scratch has no bastion\n');
    nets.record_update('scratch', (rec): void => { delete rec.built; });
    expect((await vm_run(context, ['shell', 'store'])).renderedErr).toContain('the network scratch is not built');
    nets.record_update('scratch', (rec): void => { rec.built = '2026-11-01T00:00:00Z'; rec.outputs = { bastion_id: 'b-1' }; });
    const badShellBuilder = Object.assign(Object.create(context.builder) as FakeCloudBuilder, { shellSession_open: async (): Promise<never> => { throw new Error('bastion err'); } });
    expect((await vm_run({ ...context, builder: badShellBuilder }, ['shell', 'store'])).renderedErr).toBe('vm shell: store: bastion err\n');
    // Teardown decline & empty answer & data-loss warning on vm new:
    store.record_update('store', (rec): void => { rec.dataOutputs = { public_ip: '203.0.113.10' }; rec.machineStackRef = 's-m'; rec.dataStackRef = 's-d'; rec.protected = false; });
    expect(plain((await vm_run(context, ['new', 'store', '--data', '100'])).rendered)).toContain('data 50 → 100');
    expect(plain((await vm_run(context, ['new', 'store', '--data', '50'])).rendered)).toContain('the build refuses this unless --allow-alter: it makes a new, empty data volume');
    surface.answers = ['n'];
    expect(plain((await vm_run(context, ['teardown', 'store'])).rendered)).toBe('nothing removed\n');
    surface.answers = [''];
    expect(plain((await vm_run(context, ['teardown', 'store', '--all'])).rendered)).toBe('nothing typed: nothing removed\n');
    expect((await vm_run({ ...context, builder: null }, ['teardown', 'store'])).renderedErr).toBe('vm teardown: this cloud builds nothing yet\n');
  });
});

describe('--ssh-key-file', () => {
  afterEach(() => { surface_set(new HeadlessSurface()); });

  it('is read only when the session\'s host disk is the operator\'s: refused alike, with no read, for a missing, an unreadable and a real key', () => {
    const dir: string = mkdtempSync(join(tmpdir(), 'stratus-sshkey-'));
    const real: string = join(dir, 'id.pub');
    writeFileSync(real, 'ssh-ed25519 AAAA me@host\n');
    const locked: string = join(dir, 'locked.pub');
    writeFileSync(locked, 'ssh-ed25519 BBBB me@host\n');
    chmodSync(locked, 0o000);
    const reads: string[] = [];
    const reader = (path: string): string => { reads.push(path); return readFileSync(path, 'utf-8'); };
    surface_set(new HeadlessSurface());
    const said: Array<string | null> = [join(dir, 'missing.pub'), locked, real].map((path: string): string | null => sshKeyFile_resolve(new Map([['--ssh-key-file', path]]), reader));
    expect(new Set(said)).toEqual(new Set(["--ssh-key-file: the session's host disk is nobody's; start the session with --host-control=files"]));
    expect(reads).toEqual([]);
    // With the files tier: a key, a key reached through a link, and a key readable by all are read.
    const surface: HeadlessSurface = new HeadlessSurface();
    Object.assign(surface.capabilities, { engineFilesystem: true });
    surface_set(surface);
    const linked: string = join(dir, 'linked.pub');
    symlinkSync(real, linked);
    chmodSync(real, 0o644);
    for (const path of [real, linked]) {
      const options: Map<string, string> = new Map([['--ssh-key-file', path]]);
      expect(sshKeyFile_resolve(options, reader)).toBeNull();
      expect(options.get('--ssh-key')).toBe('ssh-ed25519 AAAA me@host');
    }
    chmodSync(locked, 0o600);
  });
});

