/**
 * @file The OCI builder over recorded Resource Manager answers: the plan JSON
 * read with drift counted apart, the stack zip held to its pinned digest, a
 * plan against a stack, a log read that fails mid-job, a failed job's reason,
 * and a stop passed on as a cancel.
 */
import { describe, it, expect, beforeEach } from '@jest/globals';
import { jobWait_text, type BuildCall } from '../src/cloud/builder.js';
import { planRows_read, terraformType_kind, update_isDrift } from '../src/cloud/oci/planRead.js';
import { OciBuilder, STACK_RELEASE, stackZip_check } from '../src/cloud/oci/builder.js';
import type { RmApi, RmJobRecord, RmOperation } from '../src/cloud/oci/rmApi.js';
import { SPEC_DEFAULT } from '../src/cluster/spec.js';

describe('the plan read from Terraform\'s JSON', () => {
  it('counts creations, real changes, OCI\'s own tags as drift, and a replace as both', () => {
    const tagged = (extra: Record<string, string>) => ({ display_name: 'n', defined_tags: { 'mise.cluster': 'h', ...extra } });
    const rows = planRows_read({
      resource_changes: [
        { address: 'oci_core_instance.cp[0]', type: 'oci_core_instance', change: { actions: ['update'], before: tagged({ 'Oracle-Tags.CreatedBy': 'me' }), after: tagged({}) } },
        { address: 'oci_core_instance.cp[1]', type: 'oci_core_instance', change: { actions: ['update'], before: { display_name: 'a' }, after: { display_name: 'b' } } },
        { address: 'oci_load_balancer_backend.b', type: 'oci_load_balancer_backend', change: { actions: ['delete', 'create'], before: {}, after: {} } },
        { address: 'oci_core_vcn.v', type: 'oci_core_vcn', change: { actions: ['create'], before: null, after: {} } },
        { address: 'oci_core_subnet.s', type: 'oci_core_subnet', change: { actions: ['no-op'] } },
        { type: 'oci_identity_policy', name: 'p', change: { actions: ['read'] } },
        { change: { actions: ['create'] } },
        { change: {} },
        {},
      ],
    });
    expect(rows).toEqual([
      { action: 'change', kind: 'instances', type: 'oci_core_instance', name: 'oci_core_instance.cp[0]', drift: true },
      { action: 'change', kind: 'instances', type: 'oci_core_instance', name: 'oci_core_instance.cp[1]', changes: [{ path: 'display_name', before: 'a', after: 'b' }] },
      { action: 'destroy', kind: 'loadbalancers', type: 'oci_load_balancer_backend', name: 'oci_load_balancer_backend.b' },
      { action: 'create', kind: 'loadbalancers', type: 'oci_load_balancer_backend', name: 'oci_load_balancer_backend.b' },
      { action: 'create', kind: 'networks', type: 'oci_core_vcn', name: 'oci_core_vcn.v' },
      { action: 'create', kind: '', name: '?.?' },
    ]);
    expect(planRows_read(null)).toEqual([]);
    expect(terraformType_kind('oci_dns_rrset')).toBe('dns');
    expect(terraformType_kind('oci_identity_policy')).toBe('oci_identity_policy');
    expect(update_isDrift(null, {})).toBe(false);
    expect(update_isDrift({ a: 1 }, { a: 1 })).toBe(false);
    expect(update_isDrift({ defined_tags: { 'mise.x': '1' } }, { defined_tags: { 'mise.x': '2' } })).toBe(false);
  });
});

/** A Resource Manager that answers from a script. */
class RecordedRm implements RmApi {
  calls: string[] = [];
  states: string[] = ['IN_PROGRESS', 'SUCCEEDED'];
  failure?: string;
  plan: unknown = { resource_changes: [] };
  async stack_create(request: { compartmentId: string; displayName: string; zipBase64: string; variables: Record<string, string>; tags: Record<string, string> }) {
    this.calls.push(`stack_create ${request.compartmentId} ${JSON.stringify(request.tags)} ${Object.keys(request.variables).length}`);
    return { id: 'ocid1.ormstack.1', displayName: request.displayName, state: 'ACTIVE', compartmentId: request.compartmentId, variables: request.variables };
  }
  async stack_update(): Promise<void> { this.calls.push('stack_update'); }
  variables: Record<string, string> = {};
  async stack_get(stackId: string) { return { id: stackId, displayName: 's', state: 'ACTIVE', compartmentId: 'c', variables: this.variables }; }
  tagged: Array<{ id: string; displayName: string; state: string; compartmentId: string; variables: Record<string, string>; tagValue: string }> = [];
  async stacks_tagged() { return this.tagged; }
  async job_create(stackId: string, operation: RmOperation): Promise<RmJobRecord> {
    this.calls.push(`job_create ${stackId} ${operation.kind}`);
    return { id: `job-${operation.kind}`, state: 'ACCEPTED' };
  }
  async job_get(jobId: string): Promise<RmJobRecord> {
    const state: string = this.states.shift() ?? 'SUCCEEDED';
    return { id: jobId, state, ...(this.failure !== undefined && state === 'FAILED' ? { failure: this.failure } : {}) };
  }
  async job_cancel(jobId: string): Promise<void> { this.calls.push(`job_cancel ${jobId}`); }
  async jobLog_read(): Promise<string[]> { return ['Terraform init', 'Terraform plan']; }
  async jobPlan_read(): Promise<unknown> { return this.plan; }
  async jobOutputs_read(): Promise<Record<string, string>> { return {}; }
  async stackResources_count(): Promise<number> { return 0; }
  async stackOutputs_read(): Promise<Record<string, string>> { return {}; }
  async stack_delete(stackId: string): Promise<void> { this.calls.push(`stack_delete ${stackId}`); }
}

describe('the OCI builder over Resource Manager', () => {
  const zip: Buffer = Buffer.from('a zip');
  let rm: RecordedRm;
  let builder: OciBuilder;
  let logged: string[];
  const call = (signal: AbortSignal = new AbortController().signal): BuildCall => ({ log: (line: string): void => { logged.push(line); }, signal });

  beforeEach(() => {
    rm = new RecordedRm();
    logged = [];
    builder = new OciBuilder({ rm: (): RmApi => rm, zip_fetch: async (): Promise<Buffer> => zip, pollMs: 0 });
  });

  it('checks the stack zip against the pinned digest', () => {
    expect(() => stackZip_check(zip)).toThrow(`is not the pinned ${STACK_RELEASE.sha256}`);
  });

  it('plans against a stack and reads the plan back; a new stack needs what it is made from', async () => {
    rm.plan = { resource_changes: [{ address: 'x', type: 'oci_core_instance', change: { actions: ['create'] } }] };
    const plan = await builder.infra_plan({ cluster: 'h', spec: SPEC_DEFAULT, region: 'r', isoObject: '', stackRef: 'ocid1.ormstack.1' }, call());
    expect(plan).toEqual({ ref: 'job-plan', rows: [{ action: 'create', kind: 'instances', type: 'oci_core_instance', name: 'x' }] });
    await expect(builder.infra_plan({ cluster: 'h', spec: SPEC_DEFAULT, region: 'r', isoObject: '' }, call())).rejects.toThrow("a new stack needs the compartment, the zone and the image's link");
    await expect(builder.preflight({ cluster: 'h', spec: SPEC_DEFAULT, region: 'r', baseDomain: 'b', compartmentId: 'c' }, call())).rejects.toThrow('this builder can only read stacks and plan them again');
  });

  it('never fails a job for a log read that failed while the job wrote it', async () => {
    let reads: number = 0;
    rm.jobLog_read = async (): Promise<string[]> => { reads++; if (reads === 1) throw new Error('invalid pagination token'); return ['line one', 'line two']; };
    rm.states = ['IN_PROGRESS', 'SUCCEEDED'];
    const plan = await builder.infra_plan({ cluster: 'h', spec: SPEC_DEFAULT, region: 'r', isoObject: '', stackRef: 's' }, call());
    expect(plan.ref).toBe('job-plan');
    expect(logged.filter((line: string): boolean => line.startsWith('line'))).toEqual(['line one', 'line two']);
  });

  it('says between log lines what each job is doing: its state and its last log line', async () => {
    const said: string[] = [];
    let reads: number = 0;
    rm.jobLog_read = async (): Promise<string[]> => { reads++; return reads === 1 ? [] : ['module.x: Destroying...']; };
    rm.states = ['ACCEPTED', 'IN_PROGRESS', 'SUCCEEDED'];
    await builder.job_run(rm, 's', { kind: 'destroy' }, 'h: destroy', { ...call(), wait_say: (text: string): void => { said.push(text); } });
    expect(said).toEqual(['Resource Manager destroy job accepted, not started yet', 'Resource Manager destroy job in progress · module.x: Destroying...']);
    expect(jobWait_text('apply', 'CANCELING', null)).toBe('Resource Manager apply job canceling');
  });

  it('says how a job failed, and passes a stop on as a cancel never forced', async () => {
    rm.states = ['FAILED'];
    rm.failure = 'quota exceeded';
    await expect(builder.infra_plan({ cluster: 'h', spec: SPEC_DEFAULT, region: 'r', isoObject: '', stackRef: 's' }, call())).rejects.toThrow('Resource Manager plan job job-plan: FAILED: quota exceeded');
    rm.states = ['IN_PROGRESS', 'CANCELING', 'CANCELED'];
    const controller: AbortController = new AbortController();
    controller.abort();
    await expect(builder.infra_plan({ cluster: 'h', spec: SPEC_DEFAULT, region: 'r', isoObject: '', stackRef: 's' }, call(controller.signal))).rejects.toThrow('CANCELED');
    expect(rm.calls.filter((entry: string): boolean => entry.startsWith('job_cancel'))).toEqual(['job_cancel job-plan']);
  });
});
