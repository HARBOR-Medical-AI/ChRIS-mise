/**
 * @file A cluster's file store as two Terraform modules (docs/stratus.adoc,
 * D19), one stack per lifetime, as a VM's data and machine are:
 *
 * - **files**: the OCI File Storage file system, in the first availability
 *   domain, made in the `clusters` compartment beside the cluster's own (never
 *   in it), tagged `mise-cluster-files=<name>`. A teardown keeps this stack,
 *   so a rebuilt cluster of the same name finds the file system and mounts it
 *   again; `cluster teardown <name> --all` destroys it.
 * - **mount**: in the cluster's compartment and VCN (`oci-openshift` names the
 *   VCN after the cluster and its node subnet `private_ocp`): a network
 *   security group opening NFS to the VCN, the mount target in the node
 *   subnet carrying it, the file system's export there, and the policy that
 *   lets the cluster's CSI driver make file systems for its `oci-fss` claims.
 *   A teardown destroys it before the cluster's own stack, which could not
 *   remove the subnet while a mount target stands in it.
 *
 * The NFS ports are Oracle's for a mount target, as stateful ingress from the
 * clients' CIDR: TCP 111, 2048, 2049 and 2050; UDP 111 and 2048
 * (https://docs.oracle.com/en-us/iaas/Content/File/Tasks/securitylistsfilestorage.htm).
 * Every resource leaves `Oracle-Tags` out of the comparison.
 *
 * Key components:
 * - filesModule_zip, filesModule_digest: each module as Resource Manager takes it.
 * - filesVariables_build, mountVariables_build: each module's inputs.
 *
 * Typical usage:
 * ```ts
 * const zip: Buffer = filesModule_zip('mount');
 * ```
 *
 * Dependencies: the zip writer; the tags the kernel finds the stacks by (`cluster/files.ts`).
 *
 * @module
 */
import { createHash } from 'node:crypto';

import { FILES_TAG, MOUNT_TAG } from '../../../cluster/files.js';
import { files_zip } from '../zip.js';

/** The NFS ports a mount target answers on, by protocol (Oracle's security-rules page, above). */
const NFS_PORTS: Readonly<Record<'tcp' | 'udp', ReadonlyArray<number>>> = { tcp: [111, 2048, 2049, 2050], udp: [111, 2048] };

/**
 * A module's inputs, in the kernel's words.
 *
 * @example
 * const request: FilesModuleRequest = { name: 'trial', region: 'us-ashburn-1', compartmentId: 'ocid1.compartment.oc1..c' };
 */
export interface FilesModuleRequest {
  /** The cluster. */
  readonly name: string;
  /** Where its calls go. */
  readonly region: string;
  /** The compartment its stack's resources are made in. */
  readonly compartmentId: string;
  /** What the module is given beside (the mount: `fileSystemId`, `availabilityDomain`). */
  readonly inputs?: Readonly<Record<string, string>>;
}

/** The files module's Terraform. */
const FILES_TF: string = `terraform {
  required_providers {
    oci = { source = "oracle/oci" }
  }
}

variable "region" {}
variable "compartment_ocid" {}
variable "cluster_name" {}

provider "oci" {
  region = var.region
}

locals {
  tags = { "${FILES_TAG}" = var.cluster_name }
  ad   = data.oci_identity_availability_domains.ads.availability_domains[0].name
}

data "oci_identity_availability_domains" "ads" {
  compartment_id = var.compartment_ocid
}

resource "oci_file_storage_file_system" "files" {
  availability_domain = local.ad
  compartment_id      = var.compartment_ocid
  display_name        = "\${var.cluster_name}-files"
  freeform_tags       = local.tags
  lifecycle {
    ignore_changes = [defined_tags]
  }
}

output "file_system_id" {
  value = oci_file_storage_file_system.files.id
}

output "availability_domain" {
  value = local.ad
}
`;

/**
 * One NFS rule: stateful ingress to one port from the cluster's network.
 *
 * @param protocol - TCP or UDP.
 * @param port - The port.
 * @returns The rule's Terraform.
 */
function nfsRule_render(protocol: 'tcp' | 'udp', port: number): string {
  const at: string = String(port);
  return `resource "oci_core_network_security_group_security_rule" "nfs_${protocol}_${at}" {
  network_security_group_id = oci_core_network_security_group.nfs.id
  direction                 = "INGRESS"
  protocol                  = "${protocol === 'tcp' ? '6' : '17'}"
  source                    = local.cidr
  source_type               = "CIDR_BLOCK"
  stateless                 = false
  ${protocol}_options {
    destination_port_range {
      min = ${at}
      max = ${at}
    }
  }
}
`;
}

/**
 * The mount module's NFS rules, one security rule each.
 *
 * @returns The rules' Terraform.
 */
function nfsRules_render(): string {
  return [...NFS_PORTS.tcp.map((port: number): string => nfsRule_render('tcp', port)), ...NFS_PORTS.udp.map((port: number): string => nfsRule_render('udp', port))].join('\n');
}

/** The mount module's Terraform. */
const MOUNT_TF: string = `terraform {
  required_providers {
    oci = { source = "oracle/oci" }
  }
}

variable "region" {}
variable "compartment_ocid" {}
variable "cluster_name" {}
variable "file_system_id" {}
variable "availability_domain" {}

provider "oci" {
  region = var.region
}

data "oci_core_vcns" "cluster" {
  compartment_id = var.compartment_ocid
  display_name   = var.cluster_name
}

locals {
  tags = { "${MOUNT_TAG}" = var.cluster_name }
  vcn  = data.oci_core_vcns.cluster.virtual_networks[0]
  cidr = local.vcn.cidr_blocks[0]
}

data "oci_core_subnets" "nodes" {
  compartment_id = var.compartment_ocid
  vcn_id         = local.vcn.id
  display_name   = "private_ocp"
}

resource "oci_core_network_security_group" "nfs" {
  compartment_id = var.compartment_ocid
  vcn_id         = local.vcn.id
  display_name   = "\${var.cluster_name}-nfs"
  freeform_tags  = local.tags
  lifecycle {
    ignore_changes = [defined_tags]
  }
}

${nfsRules_render()}
resource "oci_file_storage_mount_target" "mount" {
  availability_domain = var.availability_domain
  compartment_id      = var.compartment_ocid
  subnet_id           = data.oci_core_subnets.nodes.subnets[0].id
  display_name        = "\${var.cluster_name}-mount"
  nsg_ids             = [oci_core_network_security_group.nfs.id]
  freeform_tags       = local.tags
  lifecycle {
    ignore_changes = [defined_tags]
  }
}

resource "oci_file_storage_export" "files" {
  export_set_id  = oci_file_storage_mount_target.mount.export_set_id
  file_system_id = var.file_system_id
  path           = "/\${var.cluster_name}-files"
  export_options {
    source                         = local.cidr
    access                         = "READ_WRITE"
    identity_squash                = "NONE"
    require_privileged_source_port = false
  }
}

resource "oci_identity_policy" "csi" {
  compartment_id = var.compartment_ocid
  name           = "\${var.cluster_name}_file_storage"
  description    = "The \${var.cluster_name} cluster's CSI driver makes file systems for its oci-fss claims"
  statements = [
    "Allow dynamic-group \${var.cluster_name}_control_plane_nodes to manage file-family in compartment id \${var.compartment_ocid}",
    "Allow dynamic-group \${var.cluster_name}_compute_nodes to manage file-family in compartment id \${var.compartment_ocid}",
  ]
  freeform_tags = local.tags
  lifecycle {
    ignore_changes = [defined_tags]
  }
}

data "oci_core_private_ip" "mount" {
  private_ip_id = oci_file_storage_mount_target.mount.private_ip_ids[0]
}

output "mount_target_id" {
  value = oci_file_storage_mount_target.mount.id
}

output "mount_target_ip" {
  value = data.oci_core_private_ip.mount.ip_address
}

output "export_path" {
  value = oci_file_storage_export.files.path
}

output "vcn_cidr" {
  value = local.cidr
}
`;

/** The two modules' zips, made once. */
const zips: Map<'files' | 'mount', Buffer> = new Map();

/**
 * A module as Resource Manager takes it.
 *
 * @param which - The file system's module or the mount's.
 * @returns The zip.
 *
 * @example
 * const zip: Buffer = filesModule_zip('files');
 */
export function filesModule_zip(which: 'files' | 'mount'): Buffer {
  const made: Buffer = zips.get(which) ?? files_zip([{ path: 'main.tf', text: which === 'files' ? FILES_TF : MOUNT_TF }]);
  zips.set(which, made);
  return made;
}

/**
 * A module's digest: which release of it a stack runs.
 *
 * @param which - The file system's module or the mount's.
 * @returns The zip's SHA-256, first twelve hex digits.
 *
 * @example
 * filesModule_digest('mount'); // 'a1b2c3d4e5f6'
 */
export function filesModule_digest(which: 'files' | 'mount'): string {
  return createHash('sha256').update(filesModule_zip(which)).digest('hex').slice(0, 12);
}

/**
 * The files module's inputs.
 *
 * @param request - The cluster, and where its file system goes.
 * @returns The variables, every value a string, keyed as the module's Terraform names them.
 *
 * @example
 * filesVariables_build({ name: 'trial', region: 'us-ashburn-1', compartmentId }); // { region, compartment_ocid, cluster_name }
 */
export function filesVariables_build(request: FilesModuleRequest): Record<string, string> {
  return Object.fromEntries([['region', request.region], ['compartment_ocid', request.compartmentId], ['cluster_name', request.name]]);
}

/**
 * The mount module's inputs.
 *
 * @param request - The cluster, its compartment, and what the files stack left.
 * @returns The variables, every value a string, keyed as the module's Terraform names them.
 *
 * @example
 * mountVariables_build({ name: 'trial', region, compartmentId, inputs: { fileSystemId, availabilityDomain } });
 */
export function mountVariables_build(request: FilesModuleRequest): Record<string, string> {
  const inputs: Readonly<Record<string, string>> = request.inputs ?? {};
  return Object.fromEntries([
    ...Object.entries(filesVariables_build(request)),
    ['file_system_id', inputs['fileSystemId'] ?? ''], ['availability_domain', inputs['availabilityDomain'] ?? ''],
  ]);
}
