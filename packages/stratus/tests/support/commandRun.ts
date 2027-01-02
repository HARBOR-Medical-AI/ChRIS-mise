/**
 * @file A suite runs a stratus command over words the way the shell does:
 * it declares the command against the suite's context and runs the
 * declaration over the words.
 */
import { declaredCommand_run } from '@fnndsc/brasa/core';
import type { CommandEnvelope } from '@fnndsc/menu';
import { capacityCommand_make, type CapacityCommandContext } from '../../src/commands/capacity.js';
import { chrisCommand_make, type ChrisCommandContext } from '../../src/commands/chris.js';
import { clusterCommand_make, type ClusterCommandContext } from '../../src/commands/cluster.js';
import { dfCommand_make, type DfCommandContext } from '../../src/commands/df.js';
import { hostCommand_make, type HostCommandContext } from '../../src/commands/host.js';
import { netCommand_make, type NetCommandContext } from '../../src/commands/net.js';
import { scriptsCommand_make, type ScriptsCommandContext } from '../../src/commands/scripts.js';
import { spendCommand_make } from '../../src/commands/spend.js';
import { vmCommand_make, type VmCommandContext } from '../../src/commands/vm.js';

/** `vm` over words. */
export function vm_run(context: VmCommandContext, args: ReadonlyArray<string>): Promise<CommandEnvelope> {
  return declaredCommand_run(vmCommand_make(context), [...args]);
}

/** `cluster` over words. */
export function cluster_run(context: ClusterCommandContext, args: ReadonlyArray<string>): Promise<CommandEnvelope> {
  return declaredCommand_run(clusterCommand_make(context), [...args]);
}

/** `net` over words. */
export function net_run(context: NetCommandContext, args: ReadonlyArray<string>): Promise<CommandEnvelope> {
  return declaredCommand_run(netCommand_make(context), [...args]);
}

/** `chris` over words. */
export function chris_run(context: ChrisCommandContext, args: ReadonlyArray<string>): Promise<CommandEnvelope> {
  return declaredCommand_run(chrisCommand_make(context), [...args]);
}

/** `capacity` over words. */
export function capacity_run(context: CapacityCommandContext, args: ReadonlyArray<string>): Promise<CommandEnvelope> {
  return declaredCommand_run(capacityCommand_make(context), [...args]);
}

/** `df` over words. */
export function df_run(context: DfCommandContext, args: ReadonlyArray<string>): Promise<CommandEnvelope> {
  return declaredCommand_run(dfCommand_make(context), [...args]);
}

/** `scripts` over words. */
export function scripts_run(context: ScriptsCommandContext, args: ReadonlyArray<string>): Promise<CommandEnvelope> {
  return declaredCommand_run(scriptsCommand_make(context), [...args]);
}

/** `host` over words. */
export function host_run(context: HostCommandContext, args: ReadonlyArray<string>): Promise<CommandEnvelope> {
  return declaredCommand_run(hostCommand_make(context), [...args]);
}

/** `spend` over words. */
export function spend_run(context: ClusterCommandContext, args: ReadonlyArray<string>): Promise<CommandEnvelope> {
  return declaredCommand_run(spendCommand_make(context), [...args]);
}
