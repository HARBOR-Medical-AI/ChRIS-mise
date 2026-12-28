/**
 * @file Day-2 workers on OCI: Oracle's `add-nodes` stack pinned, its
 * variables from the spec and the cluster's network (read from the cluster's
 * own stack), a batch's stack made once and found again by its tag, and every
 * workers' stack removed by a teardown, recorded or not.
 */
import { describe, it, expect, beforeEach } from '@jest/globals';
import { SPEC_DEFAULT, type ClusterSpec } from '../src/cluster/spec.js';
import type { BuildCall, WorkersPlanRequest } from '../src/cloud/builder.js';
import type { OciBuildApi } from '../src/cloud/oci/buildApi.js';
import { OciBuilder } from '../src/cloud/oci/builder.js';
import type { RmApi, RmJobRecord, RmOperation, RmStackRecord } from '../src/cloud/oci/rmApi.js';
import { ADD_NODES_RELEASE, addNodesZip_check, clusterNetwork_read, WORKERS_TAG, workersStacks_drop, workersVariables_build, type WorkersOci } from '../src/cloud/oci/workers.js';

/** Resource Manager over a few stacks: the cluster's state holding its network, and the stacks made here. */
class StacksRm implements RmApi {
  calls: string[] = [];
  stacks: Array<RmStackRecord & { tagValue?: string; tags: Record<string, string> }> = [];
  resources: Record<string, Array<{ type: string; name: string; id: string }>> = {
    'cluster-stack': [
      { type: 'oci_core_vcn', name: 'openshift_vcn', id: 'vcn-1' },
      { type: 'oci_core_subnet', name: 'private_ocp', id: 'sub-ocp' },
      { type: 'oci_core_subnet', name: 'private_bare_metal', id: 'sub-bm' },
      { type: 'oci_core_subnet', name: 'public', id: 'sub-pub' },
    ],
  };
  async stack_create(request: { compartmentId: string; displayName: string; variables: Record<string, string>; tags: Record<string, string> }) {
    const stack = { id: `stack-${this.stacks.length + 1}`, displayName: request.displayName, state: 'ACTIVE', compartmentId: request.compartmentId, variables: request.variables, tags: request.tags };
    this.stacks.push(stack);
    this.calls.push(`make ${stack.id} ${request.displayName}`);
    return stack;
  }
  async stack_update(stackId: string) { this.calls.push(`update ${stackId}`); }
  async stack_get(id: string) { return this.stacks.find((stack) => stack.id === id) as RmStackRecord; }
  async stacks_tagged(compartmentId: string, tagKey: string) {
    return this.stacks.filter((stack) => stack.compartmentId === compartmentId && stack.tags[tagKey] !== undefined).map((stack) => ({ ...stack, tagValue: stack.tags[tagKey] as string }));
  }
  async job_create(stackId: string, operation: RmOperation): Promise<RmJobRecord> { this.calls.push(`${operation.kind} ${stackId}`); return { id: `job-${operation.kind}-${stackId}`, state: 'ACCEPTED' }; }
  async job_get(id: string): Promise<RmJobRecord> { return { id, state: 'SUCCEEDED' }; }
  async job_cancel() {}
  async jobLog_read() { return []; }
  async jobPlan_read() { return { resource_changes: [{ address: 'module.compute.oci_core_instance.compute_node["0"]', type: 'oci_core_instance', change: { actions: ['create'] } }] }; }
  async jobOutputs_read() { return {}; }
  async stackResources_count(stackId: string) { if (stackId === 'gone') throw Object.assign(new Error('not found'), { statusCode: 404 }); return 9; }
  async stackOutputs_read() { return {}; }
  async stackResourceIds_read(stackId: string, type: string) { return (this.resources[stackId] ?? []).filter((resource) => resource.type === type).map(({ name, id }) => ({ name, id })); }
  async stack_delete(stackId: string) { this.calls.push(`delete ${stackId}`); }
}

const COMPACT: ClusterSpec = { ...SPEC_DEFAULT, controlPlane: { ...SPEC_DEFAULT.controlPlane, count: 1 }, workers: { ...SPEC_DEFAULT.workers, count: 1, vcpu: 4, ramGib: 40 } };

describe('the add-nodes stack', () => {
  let rm: StacksRm;
  let logged: string[];
  const call: () => BuildCall = () => ({ log: (line: string): void => { logged.push(line); }, signal: new AbortController().signal });
  const api: Pick<OciBuildApi, 'tenancy_get' | 'tagNamespaceCompartment_find'> = { tenancy_get: async () => ({ id: 'tenancy', name: 'fnndsc' }), tagNamespaceCompartment_find: async () => 'tags-home' };
  const request: WorkersPlanRequest = { cluster: 'solo', region: 'r', compartmentId: 'c', spec: COMPACT, count: 1, batch: 0, isoLink: 'https://par/solo-workers-1.iso', clusterStackRef: 'cluster-stack' };
  let builder: OciBuilder;

  beforeEach(() => {
    rm = new StacksRm();
    logged = [];
    builder = new OciBuilder({ rm: () => rm, api: () => api as OciBuildApi, addNodesZip_fetch: async () => Buffer.from('zip'), pollMs: 0 });
  });

  it('is Oracle\'s release, pinned by its digest', () => {
    expect(ADD_NODES_RELEASE.url).toBe('https://github.com/oracle-quickstart/oci-openshift/releases/download/v1.6.1/add-nodes-v1.6.1.zip');
    expect(() => addNodesZip_check(Buffer.from('not it'))).toThrow(`is not the pinned ${ADD_NODES_RELEASE.sha256}`);
  });

  it('reads the cluster\'s network from its stack, and says what is missing', async () => {
    expect(await clusterNetwork_read(rm, 'cluster-stack')).toEqual({ vcnId: 'vcn-1', privateOcpSubnetId: 'sub-ocp', privateBareMetalSubnetId: 'sub-bm', publicSubnetId: 'sub-pub' });
    await expect(clusterNetwork_read(rm, 'empty')).rejects.toThrow('the cluster\'s stack empty holds no VCN');
    rm.resources['half'] = [{ type: 'oci_core_vcn', name: 'openshift_vcn', id: 'v' }, { type: 'oci_core_subnet', name: 'private_ocp', id: 'o' }];
    await expect(clusterNetwork_read(rm, 'half')).rejects.toThrow('holds no subnet private_bare_metal');
  });

  it('sets the batch as compute nodes at the spec\'s worker size, no control plane, in the cluster\'s compartment and network', () => {
    const variables = workersVariables_build({ cluster: 'solo', region: 'us-ashburn-1', spec: COMPACT, count: 2, tenancyId: 't', compartmentId: 'c', tagNamespaceCompartmentId: 'tags', isoLink: 'https://par', network: { vcnId: 'v', privateOcpSubnetId: 'o', privateBareMetalSubnetId: 'b', publicSubnetId: 'p' } });
    expect(variables).toMatchObject({
      region: 'us-ashburn-1', cluster_name: 'solo', openshift_image_source_uri: 'https://par', control_plane_count: '0',
      compute_count: '2', compute_shape: 'VM.Standard.E5.Flex', compute_ocpu: '2', compute_memory: '40', compute_boot_size: '120', compute_boot_volume_vpus_per_gb: '10',
      existing_vcn_id: 'v', existing_private_ocp_subnet_id: 'o', existing_private_bare_metal_subnet_id: 'b', existing_public_subnet_id: 'p', vcn_compartment_ocid: 'c', subnet_compartment_ocid: 'c',
      tag_namespace_compartment_ocid_resource_tagging: 'tags',
    });
  });

  it('makes a batch\'s stack once, tagged for the cluster; a plan again finds it by its tag; the apply runs on its plan', async () => {
    const plan = await builder.workersPlan_run(request, call());
    expect(plan).toMatchObject({ ref: 'job-plan-stack-1', stackRef: 'stack-1' });
    expect(plan.rows).toEqual([expect.objectContaining({ action: 'create', kind: 'instances' })]);
    expect(rm.stacks[0]).toMatchObject({ displayName: 'solo · its workers 1', tags: { [WORKERS_TAG]: 'solo' } });
    expect(rm.stacks[0]?.variables).toMatchObject({ region: request.region, compute_count: '1', existing_vcn_id: 'vcn-1', tag_namespace_compartment_ocid_resource_tagging: 'tags-home' });
    // A run stopped before it recorded the stack plans again in the one its tag finds, never a second.
    await builder.workersPlan_run(request, call());
    expect(rm.stacks).toHaveLength(1);
    await builder.workersApply_run({ cluster: 'solo', region: 'r', stackRef: 'stack-1', plan }, call());
    expect(rm.calls).toEqual(['make stack-1 solo · its workers 1', 'plan stack-1', 'update stack-1', 'plan stack-1', 'apply stack-1']);
  });

  it('a teardown removes every workers\' stack of the cluster, recorded or found by its tag, and passes over one already gone', async () => {
    await rm.stack_create({ compartmentId: 'c', displayName: 'solo · its workers 1', variables: {}, tags: { [WORKERS_TAG]: 'solo' } });
    await rm.stack_create({ compartmentId: 'c', displayName: 'other · its workers 1', variables: {}, tags: { [WORKERS_TAG]: 'other' } });
    rm.calls = [];
    const oci: WorkersOci = { rm, api: api as OciBuildApi, zip_read: async () => Buffer.from(''), tagNamespace: 'openshift-tags', job_run: async (r, stackId, operation, name, c) => builder.job_run(r, stackId, operation, name, c) };
    expect(await workersStacks_drop(oci, { cluster: 'solo', compartmentId: 'c', stackRefs: ['gone', 'stack-1'] }, call())).toBe('1 day-2 workers\' stack and their machines');
    expect(rm.calls).toEqual(['destroy stack-1', 'delete stack-1']);
    expect(await workersStacks_drop(oci, { cluster: 'none', compartmentId: '', stackRefs: [] }, call())).toBeNull();
  });
});
