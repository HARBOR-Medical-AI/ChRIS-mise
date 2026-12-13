/**
 * @file The Resource Manager calls the OCI builder makes: stacks made from
 * a zip, plan, apply, import-state and destroy jobs, and what a job leaves
 * (its state, its log, its plan as JSON, its outputs). Terraform runs inside
 * OCI; nothing here runs a host program (docs/stratus.adoc, D3).
 *
 * Every call answers plain records, so the builder maps records and its
 * tests replay recorded answers. One client per region. Only this folder
 * imports an `oci-*` package (`lint:stratus-deps`).
 *
 * @module
 */
import * as common from 'oci-common';
import * as resourcemanager from 'oci-resourcemanager';
import { z } from 'zod';

import { notFound } from './errors.js';
import { json_read } from '../../read.js';

/** A Terraform state as Resource Manager hands it, read for its resources and outputs; the rest kept. */
const tfStateSchema = z.looseObject({
  resources: z.array(z.looseObject({ mode: z.string().optional(), instances: z.array(z.unknown()).optional() })).optional(),
  outputs: z.record(z.string(), z.looseObject({ value: z.unknown().optional() })).optional(),
});

/** The Terraform the stacks run: the newest Resource Manager offers. */
export const RM_TERRAFORM_VERSION: string = '1.5.x';

/** A job as Resource Manager reports it. */
export interface RmJobRecord {
  readonly id: string;
  /** `ACCEPTED`, `IN_PROGRESS`, `FAILED`, `SUCCEEDED`, `CANCELING`, `CANCELED`. */
  readonly state: string;
  /** Why it failed, in Resource Manager's words. */
  readonly failure?: string;
}

/** A stack as Resource Manager reports it. */
export interface RmStackRecord {
  readonly id: string;
  readonly displayName: string;
  readonly state: string;
  readonly compartmentId: string;
  /** Its variables, as set; a summary carries none. */
  readonly variables: Readonly<Record<string, string>>;
}

/**
 * A managed resource a stack's Terraform state holds: its resource name in the configuration, and its id.
 *
 * @example
 * const subnet: StackResourceId = { name: 'private_ocp', id: 'ocid1.subnet.oc1..x' };
 */
export interface StackResourceId {
  /** Its name in the configuration (`private_ocp`). */
  readonly name: string;
  /** Its id in the cloud. */
  readonly id: string;
}

/** What a job is asked to do. */
export type RmOperation =
  | { readonly kind: 'plan' }
  | { readonly kind: 'apply'; readonly planJobId: string }
  | { readonly kind: 'destroy' };

/** The Resource Manager calls, in one region. */
export interface RmApi {
  stack_create(request: { compartmentId: string; displayName: string; description: string; zipBase64: string; variables: Record<string, string>; tags: Record<string, string> }): Promise<RmStackRecord>;
  stack_update(stackId: string, request: { zipBase64?: string; variables?: Record<string, string> }): Promise<void>;
  stack_get(stackId: string): Promise<RmStackRecord>;
  /** The stacks in a compartment carrying a freeform tag. */
  stacks_tagged(compartmentId: string, tagKey: string): Promise<Array<RmStackRecord & { tagValue: string }>>;
  job_create(stackId: string, operation: RmOperation, displayName: string): Promise<RmJobRecord>;
  job_get(jobId: string): Promise<RmJobRecord>;
  /** Asks a job to stop; never forced. */
  job_cancel(jobId: string): Promise<void>;
  /** The job's log lines, oldest first. */
  jobLog_read(jobId: string): Promise<string[]>;
  /** A plan job's plan, as Terraform's JSON. */
  jobPlan_read(jobId: string): Promise<unknown>;
  /** An apply job's outputs, by name. */
  jobOutputs_read(jobId: string): Promise<Record<string, string>>;
  /** How many resources a stack's Terraform state holds. */
  stackResources_count(stackId: string): Promise<number>;
  /** A stack's outputs, as its Terraform state holds them; empty when nothing was applied. */
  stackOutputs_read(stackId: string): Promise<Record<string, string>>;
  /** The managed resources of one Terraform type a stack's state holds, by resource name and id (the cluster's VCN and subnets). */
  stackResourceIds_read?(stackId: string, type: string): Promise<StackResourceId[]>;
  /** Removes a stack; one already gone is no error. Its resources must be destroyed first. */
  stack_delete(stackId: string): Promise<void>;
}

/** How the calls authenticate: an API-key profile, as the read driver does. */
export interface RmApiOptions {
  readonly configFile?: string;
  readonly profile?: string;
  readonly region: string;
}

/**
 * Converts a stream chunk (`Buffer` or `string`) to a `Buffer`.
 *
 * @param chunk - The stream chunk.
 * @returns The chunk as a `Buffer`.
 */
function chunk_buffer(chunk: Buffer | string): Buffer {
  return Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
}

/**
 * Whether a value is a non-null object.
 *
 * @param value - The value to check.
 * @returns True when `value` is a non-null object.
 */
function object_is(value: unknown): value is object {
  return value !== null && typeof value === 'object';
}

/**
 * A readable stream's whole text.
 *
 * @param value - The stream the SDK answered with.
 * @returns Its text.
 */
async function stream_text(value: unknown): Promise<string> {
  // A job that has written nothing yet answers no stream: its log is empty, never the word `undefined`.
  if (value === undefined || value === null) return '';
  if (typeof value === 'string') return value;
  const chunks: Buffer[] = [];
  if (object_is(value) && Symbol.asyncIterator in value) {
    for await (const chunk of value as AsyncIterable<Buffer | string>) chunks.push(chunk_buffer(chunk));
    return Buffer.concat(chunks).toString('utf-8');
  }
  if (object_is(value) && 'getReader' in value) {
    const reader = (value as ReadableStream<Uint8Array>).getReader();
    for (;;) {
      const read = await reader.read();
      if (read.done) break;
      chunks.push(Buffer.from(read.value));
    }
    return Buffer.concat(chunks).toString('utf-8');
  }
  return String(value);
}

/**
 * A job as Resource Manager answers it, as a plain record.
 *
 * @param job - The SDK's job.
 * @returns The record.
 */
function job_convert(job: resourcemanager.models.Job): RmJobRecord {
  return {
    id: job.id ?? '',
    state: String(job.lifecycleState ?? 'UNKNOWN'),
    ...(job.failureDetails?.message !== undefined ? { failure: job.failureDetails.message } : {}),
  };
}

/**
 * A stack, or a summary of one, as a plain record; a summary carries no variables.
 *
 * @param stack - The SDK's stack or summary.
 * @returns The record.
 */
function stack_convert(stack: resourcemanager.models.Stack | resourcemanager.models.StackSummary): RmStackRecord {
  return {
    id: stack.id ?? '', displayName: stack.displayName ?? '', state: String(stack.lifecycleState ?? 'UNKNOWN'), compartmentId: stack.compartmentId ?? '',
    variables: 'variables' in stack ? { ...(stack.variables ?? {}) } : {},
  };
}

/**
 * What a job is asked to do, in Resource Manager's words.
 *
 * @param operation - The operation.
 * @returns The job's operation details.
 */
function jobDetails_build(operation: RmOperation): resourcemanager.models.CreateJobDetails['jobOperationDetails'] {
  return operation.kind === 'plan' ? { operation: 'PLAN' } as resourcemanager.models.CreatePlanJobOperationDetails
    : operation.kind === 'apply' ? { operation: 'APPLY', executionPlanStrategy: 'FROM_PLAN_JOB_ID', executionPlanJobId: operation.planJobId } as resourcemanager.models.CreateApplyJobOperationDetails
      : { operation: 'DESTROY', executionPlanStrategy: 'AUTO_APPROVED' } as resourcemanager.models.CreateDestroyJobOperationDetails;
}

/** The calls on stacks. */
type RmStackCalls = Pick<RmApi, 'stack_create' | 'stack_update' | 'stack_get' | 'stacks_tagged' | 'stackResources_count' | 'stackOutputs_read' | 'stack_delete'> & Required<Pick<RmApi, 'stackResourceIds_read'>>;

/** A Terraform state's managed resources, read for each one's type, name and ids; the rest kept. */
const tfResourcesSchema = z.looseObject({
  resources: z.array(z.looseObject({
    mode: z.string().optional(), type: z.string().optional(), name: z.string().optional(),
    instances: z.array(z.looseObject({ attributes: z.looseObject({ id: z.string().optional() }).optional() })).optional(),
  })).optional(),
});

/** The calls on jobs. */
type RmJobCalls = Pick<RmApi, 'job_create' | 'job_get' | 'job_cancel' | 'jobLog_read' | 'jobPlan_read' | 'jobOutputs_read'>;

/**
 * The stack calls: made from a zip, updated, read, found by tag, their state read, removed.
 *
 * @param client - The region's Resource Manager client.
 * @returns The calls.
 */
function rmStackCalls_make(client: resourcemanager.ResourceManagerClient): RmStackCalls {
  return {
    async stack_create(request) {
      const response = await client.createStack({
        createStackDetails: {
          compartmentId: request.compartmentId,
          displayName: request.displayName,
          description: request.description,
          configSource: { configSourceType: 'ZIP_UPLOAD', zipFileBase64Encoded: request.zipBase64 } as resourcemanager.models.CreateZipUploadConfigSourceDetails,
          variables: request.variables,
          terraformVersion: RM_TERRAFORM_VERSION,
          freeformTags: request.tags,
        },
      });
      return stack_convert(response.stack);
    },
    async stack_update(stackId, request) {
      await client.updateStack({
        stackId,
        updateStackDetails: {
          ...(request.zipBase64 !== undefined ? { configSource: { configSourceType: 'ZIP_UPLOAD', zipFileBase64Encoded: request.zipBase64 } as resourcemanager.models.UpdateZipUploadConfigSourceDetails } : {}),
          ...(request.variables !== undefined ? { variables: request.variables } : {}),
        },
      });
    },
    async stack_get(stackId) {
      return stack_convert((await client.getStack({ stackId })).stack);
    },
    async stacks_tagged(compartmentId, tagKey) {
      const found: Array<RmStackRecord & { tagValue: string }> = [];
      for await (const stack of client.listAllStacks({ compartmentId })) {
        const value: string | undefined = stack.freeformTags?.[tagKey];
        if (value !== undefined) found.push({ ...stack_convert(stack), tagValue: value });
      }
      return found;
    },
    async stackResources_count(stackId) {
      const state = json_read(await stream_text((await client.getStackTfState({ stackId })).value), tfStateSchema, `stack ${stackId}: its Terraform state`);
      return (state.resources ?? []).filter((resource): boolean => resource.mode !== 'data').reduce((sum: number, resource): number => sum + (resource.instances?.length ?? 1), 0);
    },
    async stackOutputs_read(stackId) {
      const state = json_read(await stream_text((await client.getStackTfState({ stackId })).value), tfStateSchema, `stack ${stackId}: its Terraform state`);
      const outputs: Record<string, string> = {};
      for (const [name, output] of Object.entries(state.outputs ?? {})) {
        if (output.value !== undefined && output.value !== null) outputs[name] = typeof output.value === 'string' ? output.value : JSON.stringify(output.value);
      }
      return outputs;
    },
    async stackResourceIds_read(stackId: string, type: string): Promise<StackResourceId[]> {
      const state = json_read(await stream_text((await client.getStackTfState({ stackId })).value), tfResourcesSchema, `stack ${stackId}: its Terraform state`);
      return (state.resources ?? [])
        .filter((resource): boolean => resource.mode !== 'data' && resource.type === type)
        .flatMap((resource): StackResourceId[] => (resource.instances ?? []).map((instance): StackResourceId => ({ name: resource.name ?? '', id: instance.attributes?.id ?? '' })))
        .filter((found): boolean => found.id !== '');
    },
    async stack_delete(stackId) {
      try {
        await client.deleteStack({ stackId });
      } catch (error: unknown) {
        if (!notFound(error)) throw error;
      }
    },
  };
}

/**
 * The job calls: made, read, cancelled, and what a job leaves (its log, its plan, its outputs).
 *
 * @param client - The region's Resource Manager client.
 * @returns The calls.
 */
function rmJobCalls_make(client: resourcemanager.ResourceManagerClient): RmJobCalls {
  return {
    async job_create(stackId, operation, displayName) {
      const details: resourcemanager.models.CreateJobDetails['jobOperationDetails'] = jobDetails_build(operation);
      const response = await client.createJob({ createJobDetails: { stackId, displayName, jobOperationDetails: details } });
      return job_convert(response.job);
    },
    async job_get(jobId) {
      return job_convert((await client.getJob({ jobId })).job);
    },
    async job_cancel(jobId) {
      await client.cancelJob({ jobId, isForced: false });
    },
    async jobLog_read(jobId) {
      // The log as one text, not paged: the paged read answers `invalid pagination token` a few thousand lines in (a
      // 79-resource destroy), on every poll, so nothing of the job was ever passed on.
      const text: string = await stream_text((await client.getJobLogsContent({ jobId })).value);
      return text.split('\n').filter((line: string): boolean => line !== '');
    },
    async jobPlan_read(jobId) {
      const response = await client.getJobTfPlan({ jobId, tfPlanFormat: resourcemanager.requests.GetJobTfPlanRequest.TfPlanFormat.Json });
      // Parsed by name: a plan that is no JSON is refused as the job's plan, never quoted (a plan carries what it sets).
      return json_read(await stream_text(response.value), z.unknown(), `job ${jobId}: plan`);
    },
    async jobOutputs_read(jobId) {
      const outputs: Record<string, string> = {};
      let page: string | undefined;
      do {
        const response = await client.listJobOutputs({ jobId, ...(page !== undefined ? { page } : {}) });
        for (const output of response.jobOutputsCollection.items ?? []) {
          if (output.outputName !== undefined) outputs[output.outputName] = output.outputValue ?? '';
        }
        page = response.opcNextPage || undefined;
      } while (page !== undefined);
      return outputs;
    },
  };
}

/**
 * The Resource Manager calls over the SDK.
 *
 * @param options - The profile and the region.
 * @returns The calls.
 */
export function rmApi_make(options: RmApiOptions): RmApi {
  const provider: common.ConfigFileAuthenticationDetailsProvider = new common.ConfigFileAuthenticationDetailsProvider(options.configFile, options.profile);
  const client: resourcemanager.ResourceManagerClient = new resourcemanager.ResourceManagerClient({ authenticationDetailsProvider: provider });
  client.regionId = options.region;
  return { ...rmStackCalls_make(client), ...rmJobCalls_make(client) };
}
