/**
 * @file Day-2 workers on OCI: Oracle's own `add-nodes` stack, pinned by its
 * digest as `create-cluster` is, one Resource Manager stack per batch of
 * workers added to an installed cluster.
 *
 * Oracle's documented way to add nodes to OpenShift on OCI ("Adding Nodes to
 * a Cluster", https://docs.oracle.com/en-us/iaas/Content/openshift-on-oci/adding-nodes.htm):
 * make the cluster's day-2 discovery ISO at the Assisted Installer, put it in
 * Object Storage behind a pre-authenticated link, apply `add-nodes.zip` in
 * Resource Manager with that link as its image and the cluster's existing VCN
 * and subnets, then install the hosts at the installer and approve the nodes'
 * certificate signing requests. The stack (oci-openshift v1.6.1,
 * `terraform-stacks/add-nodes`) imports the image as `<cluster>-day-2`, makes
 * the instances `<cluster>-compute-<n>` from the cluster's current count on,
 * in its `private_ocp` subnet with the compute security group, and adds each
 * to the apps load balancer's ingress backend sets (HTTP and HTTPS).
 *
 * The stack reads the cluster's current count at plan time (its instances by
 * name, its load balancers' backends), so a batch's stack is planned and
 * applied once: planned again after its apply, it would see its own machines
 * and plan them over, which the step refuses as a plan that touches what
 * exists. Each batch is a stack of its own, tagged `mise-cluster-workers=<name>`
 * (never the cluster's own tag, which finds clusters), so a teardown finds
 * every one, recorded or not.
 *
 * Key components:
 * - ADD_NODES_RELEASE: the pinned zip.
 * - workersPlan_oci, workersApply_oci: a batch's stack, made, planned and applied.
 * - workersStacks_drop: every workers' stack of a cluster, removed.
 *
 * Typical usage:
 * ```ts
 * const plan: InfraPlan = await workersPlan_oci(oci, request, call);
 * await workersApply_oci(oci, { cluster, region, stackRef: plan.stackRef, plan }, call);
 * ```
 *
 * Dependencies: Resource Manager (`rmApi.ts`), the build calls (`buildApi.ts`).
 *
 * @module
 */
import { createHash } from 'node:crypto';

import type { OciBuildApi } from './buildApi.js';
import { notFound } from './errors.js';
import { planRows_read } from './planRead.js';
import type { RmApi, RmJobRecord, RmOperation, StackResourceId } from './rmApi.js';
import { pool_variables } from './stackVars.js';
import type { ClusterSpec } from '../../cluster/spec.js';
import type { BuildCall, InfraPlan, WorkersApplyRequest, WorkersPlanRequest } from '../builder.js';

/** Oracle's zip of `add-nodes`, pinned at the release `create-cluster` is. */
export const ADD_NODES_RELEASE = {
  version: 'v1.6.1',
  url: 'https://github.com/oracle-quickstart/oci-openshift/releases/download/v1.6.1/add-nodes-v1.6.1.zip',
  sha256: '37109b94e4df9d35b760534797b711ddb78104a0eddb470189d5fea7604bd562',
} as const;

/** The freeform tag a cluster's day-2 workers' stacks carry, `mise-cluster-workers=<name>`. */
export const WORKERS_TAG: string = 'mise-cluster-workers';

/**
 * What the day-2 calls run over: the region's Resource Manager and build calls, the zip, and the builder's job runner.
 *
 * @example
 * const oci: WorkersOci = { rm, api, zip_read, tagNamespace: 'openshift-tags', job_run };
 */
export interface WorkersOci {
  /** Resource Manager in the region. */
  readonly rm: RmApi;
  /** The build calls in the region. */
  readonly api: OciBuildApi;
  /** The pinned `add-nodes` zip. */
  readonly zip_read: () => Promise<Buffer>;
  /** The tag namespace the stack attributes what it makes with. */
  readonly tagNamespace: string;
  /** Runs a job to its end, its log followed. */
  readonly job_run: (rm: RmApi, stackId: string, operation: RmOperation, name: string, call: BuildCall) => Promise<RmJobRecord>;
}

/**
 * The cluster's network, as its stack made it.
 *
 * @example
 * const network: ClusterNetwork = { vcnId, privateOcpSubnetId, privateBareMetalSubnetId, publicSubnetId };
 */
export interface ClusterNetwork {
  /** The VCN, named after the cluster. */
  readonly vcnId: string;
  /** The nodes' subnet, `private_ocp`. */
  readonly privateOcpSubnetId: string;
  /** The bare-metal nodes' subnet, `private_bare_metal`. */
  readonly privateBareMetalSubnetId: string;
  /** The load balancers' subnet, `public`. */
  readonly publicSubnetId: string;
}

/**
 * Fetches the pinned `add-nodes` zip and checks its digest.
 *
 * @returns The zip.
 * @throws {Error} When the download fails or the digest is not the pinned one.
 *
 * @example
 * ```ts
 * const zip: Buffer = await addNodesZip_fetch();
 * ```
 */
export async function addNodesZip_fetch(): Promise<Buffer> {
  const response: Response = await fetch(ADD_NODES_RELEASE.url);
  if (!response.ok) throw new Error(`add-nodes ${ADD_NODES_RELEASE.version}: HTTP ${String(response.status)} from ${ADD_NODES_RELEASE.url}`);
  return addNodesZip_check(Buffer.from(await response.arrayBuffer()));
}

/**
 * Checks a zip against the pinned `add-nodes` digest.
 *
 * @param zip - The zip.
 * @returns It, when it is the pinned one.
 * @throws {Error} When it is not.
 *
 * @example
 * ```ts
 * addNodesZip_check(zip);
 * ```
 */
export function addNodesZip_check(zip: Buffer): Buffer {
  const digest: string = createHash('sha256').update(zip).digest('hex');
  if (digest !== ADD_NODES_RELEASE.sha256) throw new Error(`add-nodes ${ADD_NODES_RELEASE.version}: sha256 ${digest} is not the pinned ${ADD_NODES_RELEASE.sha256}`);
  return zip;
}

/**
 * The cluster's VCN and subnets, read from its own stack's Terraform state
 * (`oci_core_vcn.openshift_vcn`, `oci_core_subnet.private_ocp`,
 * `private_bare_metal`, `public`): the existing network `add-nodes` asks for.
 *
 * @param rm - Resource Manager.
 * @param clusterStackRef - The cluster's stack.
 * @returns The network.
 * @throws {Error} When the state does not hold it.
 *
 * @example
 * ```ts
 * const network: ClusterNetwork = await clusterNetwork_read(rm, record.ids['stackRef']);
 * ```
 */
export async function clusterNetwork_read(rm: RmApi, clusterStackRef: string): Promise<ClusterNetwork> {
  if (rm.stackResourceIds_read === undefined) throw new Error('this Resource Manager cannot read a stack\'s resources');
  const vcnId: string | undefined = (await rm.stackResourceIds_read(clusterStackRef, 'oci_core_vcn')).at(0)?.id;
  if (vcnId === undefined) throw new Error(`the cluster's stack ${clusterStackRef} holds no VCN`);
  const subnets: StackResourceId[] = await rm.stackResourceIds_read(clusterStackRef, 'oci_core_subnet');
  const subnetId_find = (name: string): string => {
    const found: string | undefined = subnets.find((entry): boolean => entry.name === name)?.id;
    if (found === undefined) throw new Error(`the cluster's stack ${clusterStackRef} holds no subnet ${name}`);
    return found;
  };
  return { vcnId, privateOcpSubnetId: subnetId_find('private_ocp'), privateBareMetalSubnetId: subnetId_find('private_bare_metal'), publicSubnetId: subnetId_find('public') };
}

/**
 * What a batch's stack variables are made from.
 *
 * @example
 * const request: WorkersVarsRequest = { cluster: 'solo', region: 'us-ashburn-1', spec, count: 1, tenancyId, compartmentId, tagNamespaceCompartmentId, isoLink, network };
 */
export interface WorkersVarsRequest {
  /** The cluster. */
  readonly cluster: string;
  /** The spec: the workers' family and size. */
  readonly spec: ClusterSpec;
  /** How many machines the batch adds. */
  readonly count: number;
  /** The cluster's region: the stack declares no `region`, but its provider reads it (see {@link workersVariables_build}). */
  readonly region: string;
  /** The tenancy. */
  readonly tenancyId: string;
  /** The cluster's compartment. */
  readonly compartmentId: string;
  /** Where the `openshift-tags` namespace lives. */
  readonly tagNamespaceCompartmentId: string;
  /** The day-2 discovery image's link; a secret. */
  readonly isoLink: string;
  /** The cluster's network. */
  readonly network: ClusterNetwork;
}

/**
 * A batch's `add-nodes` variables: no control-plane nodes, `count` compute
 * nodes at the spec's worker size, in the cluster's own compartment and
 * network. The keys are the stack's own (`variables.tf`), and `region`, which
 * the stack does not declare: its default provider has no block, so it takes
 * its region from the job's environment, where Resource Manager puts every
 * stack variable. Without it the plan fails with `can not get region from
 * Terraform configuration`.
 *
 * @param request - The cluster, the batch, the image and the network.
 * @returns The variables, each a string.
 *
 * @example
 * ```ts
 * workersVariables_build({ cluster: 'solo', region: 'us-ashburn-1', spec, count: 1, tenancyId, compartmentId, tagNamespaceCompartmentId, isoLink, network })['compute_count']; // '1'
 * ```
 */
export function workersVariables_build(request: WorkersVarsRequest): Record<string, string> {
  const place: Array<[string, string]> = [
    ['region', request.region], ['tenancy_ocid', request.tenancyId], ['compartment_ocid', request.compartmentId],
    ['tag_namespace_compartment_ocid_resource_tagging', request.tagNamespaceCompartmentId],
    ['cluster_name', request.cluster], ['openshift_image_source_uri', request.isoLink],
    ['vcn_compartment_ocid', request.compartmentId], ['subnet_compartment_ocid', request.compartmentId],
    ['existing_vcn_id', request.network.vcnId], ['existing_private_ocp_subnet_id', request.network.privateOcpSubnetId],
    ['existing_private_bare_metal_subnet_id', request.network.privateBareMetalSubnetId], ['existing_public_subnet_id', request.network.publicSubnetId],
  ];
  return {
    ...Object.fromEntries(place),
    ...pool_variables('control_plane', { ...request.spec.controlPlane, count: 0 }, request.spec.family),
    ...pool_variables('compute', { ...request.spec.workers, count: request.count }, request.spec.family),
  };
}

/**
 * What a batch's stack is called.
 *
 * @param cluster - The cluster.
 * @param batch - The batch, from 0.
 * @returns `<cluster> · its workers <n>`.
 */
function workersStack_name(cluster: string, batch: number): string {
  return `${cluster} · its workers ${String(batch + 1)}`;
}

/**
 * A batch's stack: the one recorded, else one a stopped run made and tagged
 * before it could record it, else none.
 *
 * @param oci - The region's calls.
 * @param request - The batch.
 * @returns The stack, or undefined.
 */
async function workersStack_find(oci: WorkersOci, request: WorkersPlanRequest): Promise<string | undefined> {
  if (request.stackRef !== undefined) return request.stackRef;
  const tagged = await oci.rm.stacks_tagged(request.compartmentId, WORKERS_TAG);
  return tagged.find((stack): boolean => stack.tagValue === request.cluster && stack.state === 'ACTIVE' && stack.displayName === workersStack_name(request.cluster, request.batch))?.id;
}

/**
 * Plans a batch of day-2 workers: its stack made with the batch's variables,
 * or set to them again, then planned.
 *
 * @param oci - The region's calls.
 * @param request - The batch.
 * @param call - The step's log and stop.
 * @returns The plan, with its stack.
 *
 * @example
 * ```ts
 * const plan: InfraPlan = await workersPlan_oci(oci, request, call);
 * ```
 */
export async function workersPlan_oci(oci: WorkersOci, request: WorkersPlanRequest, call: BuildCall): Promise<InfraPlan> {
  const network: ClusterNetwork = await clusterNetwork_read(oci.rm, request.clusterStackRef);
  const tenancyId: string = (await oci.api.tenancy_get()).id;
  const tagHome: string = (await oci.api.tagNamespaceCompartment_find(oci.tagNamespace)) ?? request.compartmentId;
  const variables: Record<string, string> = workersVariables_build({
    cluster: request.cluster, region: request.region, spec: request.spec, count: request.count, tenancyId, compartmentId: request.compartmentId,
    tagNamespaceCompartmentId: tagHome, isoLink: request.isoLink, network,
  });
  const zipBase64: string = (await oci.zip_read()).toString('base64');
  let stackRef: string | undefined = await workersStack_find(oci, request);
  if (stackRef === undefined) {
    const stack = await oci.rm.stack_create({
      compartmentId: request.compartmentId,
      displayName: workersStack_name(request.cluster, request.batch),
      description: `${String(request.count)} day-2 workers for the cluster ${request.cluster}, oci-openshift add-nodes ${ADD_NODES_RELEASE.version}, built by stratus.`,
      zipBase64, variables, tags: { [WORKERS_TAG]: request.cluster },
    });
    stackRef = stack.id;
    call.log(`stack ${stackRef} made in ${request.compartmentId}`);
  } else {
    await oci.rm.stack_update(stackRef, { zipBase64, variables });
  }
  const job: RmJobRecord = await oci.job_run(oci.rm, stackRef, { kind: 'plan' }, `${request.cluster}: workers plan`, call);
  return { ref: job.id, rows: planRows_read(await oci.rm.jobPlan_read(job.id)), stackRef };
}

/**
 * Applies a batch's plan: the machines are made and boot the day-2 image.
 *
 * @param oci - The region's calls.
 * @param request - The batch's stack and plan.
 * @param call - The step's log and stop.
 *
 * @example
 * ```ts
 * await workersApply_oci(oci, { cluster: 'solo', region, stackRef, plan }, call);
 * ```
 */
export async function workersApply_oci(oci: WorkersOci, request: WorkersApplyRequest, call: BuildCall): Promise<void> {
  await oci.job_run(oci.rm, request.stackRef, { kind: 'apply', planJobId: request.plan.ref }, `${request.cluster}: workers apply`, call);
}

/**
 * A cluster's workers' stacks to remove.
 *
 * @example
 * const request: WorkersDropRequest = { cluster: 'solo', compartmentId, stackRefs: ['ocid1.ormstack…'] };
 */
export interface WorkersDropRequest {
  /** The cluster. */
  readonly cluster: string;
  /** Its compartment, searched for stacks with its workers' tag; none searched when empty. */
  readonly compartmentId: string;
  /** The stacks its record keeps. */
  readonly stackRefs: ReadonlyArray<string>;
}

/**
 * Removes every day-2 workers' stack of a cluster: those recorded and those
 * its tag finds in the compartment, each destroyed (its machines, its image,
 * its load balancer backends) and then removed.
 *
 * @param oci - The region's calls.
 * @param request - The cluster, its compartment and the stacks recorded.
 * @param call - The step's log and stop.
 * @returns What went, or null when there were none.
 *
 * @example
 * ```ts
 * const went: string | null = await workersStacks_drop(oci, { cluster: 'solo', compartmentId, stackRefs }, call);
 * ```
 */
export async function workersStacks_drop(oci: WorkersOci, request: WorkersDropRequest, call: BuildCall): Promise<string | null> {
  const tagged: string[] = request.compartmentId === '' ? [] : (await oci.rm.stacks_tagged(request.compartmentId, WORKERS_TAG))
    .filter((stack): boolean => stack.tagValue === request.cluster && !/^(deleted|deleting)$/i.test(stack.state)).map((stack): string => stack.id);
  const stacks: string[] = [...new Set([...request.stackRefs, ...tagged])];
  let dropped: number = 0;
  for (const stackRef of stacks) {
    let held: number;
    try {
      held = await oci.rm.stackResources_count(stackRef);
    } catch (error: unknown) {
      if (notFound(error)) continue;
      throw error;
    }
    if (held > 0) await oci.job_run(oci.rm, stackRef, { kind: 'destroy' }, `${request.cluster}: workers destroy`, call);
    await oci.rm.stack_delete(stackRef);
    call.log(`the workers' stack ${stackRef} and its ${String(held)} resources removed`);
    dropped++;
  }
  return dropped === 0 ? null : `${String(dropped)} day-2 workers' stack${dropped === 1 ? '' : 's'} and their machines`;
}
