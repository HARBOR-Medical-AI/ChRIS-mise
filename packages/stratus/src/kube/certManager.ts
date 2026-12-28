/**
 * @file A trusted certificate for CUBE's Route on an OpenShift cluster
 * (docs/stratus.adoc, "CUBE's public address"), by Red Hat's documented way:
 *
 * - The cert-manager Operator for Red Hat OpenShift, installed from
 *   OperatorHub through an OperatorGroup and a Subscription in the
 *   `cert-manager-operator` namespace ("Installing the cert-manager Operator
 *   for Red Hat OpenShift by using the CLI", Security and compliance,
 *   chapter "cert-manager Operator for Red Hat OpenShift"; openshift-docs
 *   `modules/cert-manager-install-cli.adoc`). From operator 1.15 the
 *   OperatorGroup selects all namespaces, as that page recommends.
 * - Two Let's Encrypt ClusterIssuers, staging and production, each solving
 *   HTTP-01 through an Ingress of class `openshift-default`, which the
 *   router serves ("Configuring an ACME issuer" > "Configuring an ACME
 *   issuer to solve HTTP-01 challenges"; `modules/cert-manager-acme-http01.adoc`).
 * - A Certificate for CUBE's host in CUBE's namespace, its secret read by
 *   the router's service account through a Role and RoleBinding, and the
 *   Route pointed at that secret by `spec.tls.externalCertificate`
 *   ("Securing routes with the cert-manager Operator for Red Hat OpenShift";
 *   `modules/cert-manager-configuring-routes.adoc`; Networking, "Creating a
 *   route with externally managed certificates",
 *   `modules/nw-ingress-route-secret-load-external-cert.adoc`). The Route is
 *   the chart's: `route.tls` is handed to it whole, so the deploy sets
 *   `route.tls.externalCertificate.name` (`kube/chris.ts`, `helmInstall_args`).
 *   cert-manager renews the certificate in the secret, and the router serves
 *   the renewed one.
 *
 * Key components:
 * - CERT_MANAGER, CUBE_TLS_SECRET: what is installed and the secret CUBE's Route reads.
 * - certManagerOperator_manifests, acmeIssuer_build, routerReader_build, cubeCertificate_build: the manifests.
 * - certManager_ensure: the operator installed and its webhook answering.
 * - cubeCertificate_ensure: the issuers, the router's read and CUBE's certificate, waited on until ready.
 *
 * Typical usage:
 * ```ts
 * await certManager_ensure(kube, waits, log, signal);
 * await cubeCertificate_ensure(kube, { namespace: 'chris', host, acme }, waits, log, signal);
 * ```
 *
 * Dependencies: the cluster's Kubernetes API, as cluster-admin; OperatorHub's
 * `redhat-operators` catalog. Nothing here reaches Let's Encrypt: cert-manager
 * on the cluster does.
 */
import type { KubeApi } from './kube.js';
import { object_apply, object_find, pause_wait, project_ensure, type KubeObject } from './objects.js';
import { ACME_DIRECTORIES, ACME_ISSUERS, type AcmeAsk, type AcmeIssuer } from '../chris/acme.js';

/** The operator's install, as Red Hat's CLI procedure names it. */
export const CERT_MANAGER = {
  /** Where the operator runs. */
  namespace: 'cert-manager-operator',
  /** Where the operator runs cert-manager itself. */
  operands: 'cert-manager',
  /** The OperatorHub package, and the Subscription's and OperatorGroup's name. */
  package: 'openshift-cert-manager-operator',
  channel: 'stable-v1',
  source: 'redhat-operators',
  sourceNamespace: 'openshift-marketplace',
} as const;

/** The secret CUBE's certificate is kept in, beside its Route; the Route's `externalCertificate`. */
export const CUBE_TLS_SECRET: string = 'cube-tls';

/** CUBE's Certificate, in its namespace. */
const CUBE_CERTIFICATE: string = 'cube';

/** The Role and RoleBinding that let the router read CUBE's certificate secret. */
const ROUTER_READER: string = 'router-reads-cube-tls';

/** The ingress class the OpenShift router serves, for the HTTP-01 solver's Ingress. */
const INGRESS_CLASS: string = 'openshift-default';

/** The custom resources cert-manager brings: issuers and certificates are made only once both are served. */
const CERT_MANAGER_KINDS: ReadonlyArray<string> = ['clusterissuers.cert-manager.io', 'certificates.cert-manager.io'];

/**
 * An object and the collection it is made in.
 *
 * @example
 * ```ts
 * const placed: PlacedObject = { collection: '/apis/cert-manager.io/v1/clusterissuers', object: acmeIssuer_build('staging', email) };
 * ```
 */
export interface PlacedObject {
  /** The collection's API path. */
  readonly collection: string;
  /** The object. */
  readonly object: KubeObject;
}

/**
 * How long the certificate's waits are, in milliseconds.
 *
 * @example
 * ```ts
 * const waits: CertificateWaits = { pollMs: 5_000, operatorWaitMs: 600_000, certificateWaitMs: 600_000 };
 * ```
 */
export interface CertificateWaits {
  /** Between two reads. */
  readonly pollMs: number;
  /** For the operator to install cert-manager and its webhook to answer. */
  readonly operatorWaitMs: number;
  /** For Let's Encrypt to issue the certificate. */
  readonly certificateWaitMs: number;
}

/**
 * What a call to the certificate's work is handed besides the cluster.
 *
 * @example
 * ```ts
 * const ask: CubeCertificateAsk = { namespace: 'chris', host: 'blt.chrisproject.org', acme: { email, issuer: 'staging' } };
 * ```
 */
export interface CubeCertificateAsk {
  /** CUBE's namespace, where its Route stands. */
  readonly namespace: string;
  /** CUBE's public host. */
  readonly host: string;
  /** porter's public host, named by the same certificate; absent, CUBE's alone is. */
  readonly porterHost?: string;
  /** The account and the directory. */
  readonly acme: AcmeAsk;
}

/**
 * A ClusterIssuer's name, for a directory.
 *
 * @param issuer - The directory.
 * @returns `letsencrypt-staging` or `letsencrypt-production`.
 *
 * @example
 * ```ts
 * acmeIssuerName_derive('staging'); // 'letsencrypt-staging'
 * ```
 */
export function acmeIssuerName_derive(issuer: AcmeIssuer): string {
  return `letsencrypt-${issuer}`;
}

/**
 * The operator's OperatorGroup and Subscription, in its namespace.
 *
 * @returns The two objects, the group first.
 *
 * @example
 * ```ts
 * certManagerOperator_manifests().map((one: PlacedObject): string => one.object.kind); // ['OperatorGroup', 'Subscription']
 * ```
 */
export function certManagerOperator_manifests(): PlacedObject[] {
  const metadata = { name: CERT_MANAGER.package, namespace: CERT_MANAGER.namespace };
  return [
    { collection: `/apis/operators.coreos.com/v1/namespaces/${CERT_MANAGER.namespace}/operatorgroups`, object: { apiVersion: 'operators.coreos.com/v1', kind: 'OperatorGroup', metadata, spec: {} } },
    {
      collection: `/apis/operators.coreos.com/v1alpha1/namespaces/${CERT_MANAGER.namespace}/subscriptions`,
      object: {
        apiVersion: 'operators.coreos.com/v1alpha1', kind: 'Subscription', metadata,
        spec: { channel: CERT_MANAGER.channel, name: CERT_MANAGER.package, source: CERT_MANAGER.source, sourceNamespace: CERT_MANAGER.sourceNamespace, installPlanApproval: 'Automatic' },
      },
    },
  ];
}

/**
 * A Let's Encrypt ClusterIssuer: the account's email and key, HTTP-01 solved through the router.
 *
 * @param issuer - The directory.
 * @param email - The ACME account's email.
 * @returns The ClusterIssuer.
 *
 * @example
 * ```ts
 * acmeIssuer_build('staging', 'ops@example.org').spec; // { acme: { server: 'https://acme-staging-v02…', email: 'ops@example.org', … } }
 * ```
 */
export function acmeIssuer_build(issuer: AcmeIssuer, email: string): KubeObject {
  const name: string = acmeIssuerName_derive(issuer);
  return {
    apiVersion: 'cert-manager.io/v1', kind: 'ClusterIssuer', metadata: { name },
    spec: {
      acme: {
        server: ACME_DIRECTORIES[issuer], email,
        privateKeySecretRef: { name: `${name}-account-key` },
        solvers: [{ http01: { ingress: { ingressClassName: INGRESS_CLASS } } }],
      },
    },
  };
}

/**
 * The Role and RoleBinding that let the router's service account read CUBE's certificate secret, and only it.
 *
 * @param namespace - CUBE's namespace.
 * @returns The two objects, the role first.
 *
 * @example
 * ```ts
 * routerReader_build('chris')[1]?.object.subjects; // [{ kind: 'ServiceAccount', name: 'router', namespace: 'openshift-ingress' }]
 * ```
 */
export function routerReader_build(namespace: string): PlacedObject[] {
  const rbac: string = `/apis/rbac.authorization.k8s.io/v1/namespaces/${namespace}`;
  return [
    {
      collection: `${rbac}/roles`,
      object: { apiVersion: 'rbac.authorization.k8s.io/v1', kind: 'Role', metadata: { name: ROUTER_READER, namespace }, rules: [{ apiGroups: [''], resources: ['secrets'], resourceNames: [CUBE_TLS_SECRET], verbs: ['get', 'list', 'watch'] }] },
    },
    {
      collection: `${rbac}/rolebindings`,
      object: {
        apiVersion: 'rbac.authorization.k8s.io/v1', kind: 'RoleBinding', metadata: { name: ROUTER_READER, namespace },
        roleRef: { apiGroup: 'rbac.authorization.k8s.io', kind: 'Role', name: ROUTER_READER },
        subjects: [{ kind: 'ServiceAccount', name: 'router', namespace: 'openshift-ingress' }],
      },
    },
  ];
}

/**
 * CUBE's Certificate: its host, from the issuer asked, into the secret its Route reads.
 *
 * @param ask - CUBE's namespace, host and certificate.
 * @returns The Certificate.
 *
 * @example
 * ```ts
 * cubeCertificate_build({ namespace: 'chris', host: 'blt.chrisproject.org', acme }).spec; // { secretName: 'cube-tls', dnsNames: ['blt.chrisproject.org'], … }
 * ```
 */
export function cubeCertificate_build(ask: CubeCertificateAsk): KubeObject {
  return {
    apiVersion: 'cert-manager.io/v1', kind: 'Certificate', metadata: { name: CUBE_CERTIFICATE, namespace: ask.namespace },
    spec: {
      commonName: ask.host, dnsNames: [ask.host, ...(ask.porterHost !== undefined ? [ask.porterHost] : [])], usages: ['server auth'], secretName: CUBE_TLS_SECRET,
      issuerRef: { kind: 'ClusterIssuer', name: acmeIssuerName_derive(ask.acme.issuer) },
    },
  };
}

/** A resource's condition, as cert-manager and Kubernetes write it. */
interface Condition {
  /** Its type (`Ready`, `Available`). */
  readonly type?: string;
  /** `True`, `False` or `Unknown`. */
  readonly status?: string;
  /** Why, in a word. */
  readonly reason?: string;
  /** Why, in a sentence. */
  readonly message?: string;
  /** The version of what was asked that it speaks of. */
  readonly observedGeneration?: number;
}

/**
 * A condition of an object, by type.
 *
 * @param object - The object read, or null.
 * @param type - The condition's type.
 * @returns The condition, or null when it has none of that type.
 */
function condition_find(object: unknown, type: string): Condition | null {
  const conditions: unknown = (object as { /** What the controller saw. */ status?: { /** Its conditions. */ conditions?: unknown } } | null)?.status?.conditions;
  if (!Array.isArray(conditions)) return null;
  return (conditions as Condition[]).find((one: Condition): boolean => one.type === type) ?? null;
}

/**
 * Whether cert-manager answers: its kinds served and its webhook, which checks every issuer and certificate made, available.
 *
 * @param kube - The cluster.
 * @returns True once both hold.
 */
async function certManager_answers(kube: KubeApi): Promise<boolean> {
  for (const kind of CERT_MANAGER_KINDS) {
    if (await object_find(kube, `/apis/apiextensions.k8s.io/v1/customresourcedefinitions/${kind}`) === null) return false;
  }
  const webhook: unknown = await object_find(kube, `/apis/apps/v1/namespaces/${CERT_MANAGER.operands}/deployments/cert-manager-webhook`);
  return condition_find(webhook, 'Available')?.status === 'True';
}

/**
 * Installs the cert-manager Operator for Red Hat OpenShift unless it is there,
 * and waits until cert-manager answers.
 *
 * @param kube - The cluster, as cluster-admin.
 * @param waits - How long it waits.
 * @param log - Where each act is said.
 * @param signal - Stops the wait.
 * @returns When cert-manager answers.
 * @throws {Error} When it does not answer within `operatorWaitMs`.
 *
 * @example
 * ```ts
 * await certManager_ensure(call.kube, CHRIS_WAITS, call.log, call.signal);
 * ```
 */
export async function certManager_ensure(kube: KubeApi, waits: CertificateWaits, log: (line: string) => void, signal: AbortSignal): Promise<void> {
  if (await certManager_answers(kube)) {
    log('cert-manager is already running');
    return;
  }
  await project_ensure(kube, CERT_MANAGER.namespace, log);
  for (const placed of certManagerOperator_manifests()) {
    log(`${placed.object.kind} ${placed.object.metadata.name}: ${await object_apply(kube, placed.collection, placed.object)}`);
  }
  log(`the cert-manager Operator for Red Hat OpenShift is subscribed (${CERT_MANAGER.channel}, ${CERT_MANAGER.source}); waiting for cert-manager to start`);
  const deadline: number = Date.now() + waits.operatorWaitMs;
  while (!signal.aborted) {
    if (await certManager_answers(kube)) {
      log('cert-manager is running');
      return;
    }
    if (Date.now() >= deadline) throw new Error(`cert-manager did not start within ${String(Math.round(waits.operatorWaitMs / 60_000))} minutes (oc get csv -n ${CERT_MANAGER.namespace} shows why)`);
    await pause_wait(waits.pollMs, signal);
  }
}

/**
 * Waits until CUBE's certificate is ready, saying each new reason it is not.
 *
 * @param kube - The cluster.
 * @param path - The Certificate's path.
 * @param waits - How long it waits.
 * @param log - Where each reason is said.
 * @param signal - Stops the wait.
 * @returns When the certificate is ready.
 * @throws {Error} When it is not ready within `certificateWaitMs`, with cert-manager's last reason.
 */
async function certificateReady_wait(kube: KubeApi, path: string, waits: CertificateWaits, log: (line: string) => void, signal: AbortSignal): Promise<void> {
  const deadline: number = Date.now() + waits.certificateWaitMs;
  let said: string = '';
  while (!signal.aborted) {
    const found = await object_find(kube, path) as { /** Its metadata. */ metadata?: { /** The version of what is asked. */ generation?: number } } | null;
    const ready: Condition | null = condition_find(found, 'Ready');
    // A certificate asked for another host is still ready by its old one until cert-manager has seen the change.
    if (ready?.status === 'True' && (ready.observedGeneration ?? Infinity) >= (found?.metadata?.generation ?? 0)) return;
    const why: string = ready === null ? 'not issued yet' : `${ready.reason ?? 'not ready'}: ${ready.message ?? ''}`.trim();
    if (why !== said) { log(`certificate: ${why}`); said = why; }
    if (Date.now() >= deadline) throw new Error(`the certificate was not issued after ${String(Math.round(waits.certificateWaitMs / 60_000))} minutes: ${why}`);
    await pause_wait(waits.pollMs, signal);
  }
}

/**
 * The Let's Encrypt issuers (both, so a later switch needs no new account),
 * the router's read of CUBE's secret, and CUBE's Certificate, each made or
 * brought to what is asked, then waited on until cert-manager has the certificate.
 *
 * @param kube - The cluster, as cluster-admin.
 * @param ask - CUBE's namespace, host and certificate.
 * @param waits - How long it waits.
 * @param log - Where each act is said.
 * @param signal - Stops the wait.
 * @returns A note: the host, the issuer, the secret.
 * @throws {Error} When the certificate is not issued in time.
 *
 * @example
 * ```ts
 * const note: string = await cubeCertificate_ensure(kube, { namespace: 'chris', host, acme }, waits, log, signal);
 * ```
 */
export async function cubeCertificate_ensure(kube: KubeApi, ask: CubeCertificateAsk, waits: CertificateWaits, log: (line: string) => void, signal: AbortSignal): Promise<string> {
  const placed: PlacedObject[] = [
    ...ACME_ISSUERS.map((issuer: AcmeIssuer): PlacedObject => ({ collection: '/apis/cert-manager.io/v1/clusterissuers', object: acmeIssuer_build(issuer, ask.acme.email) })),
    ...routerReader_build(ask.namespace),
    { collection: `/apis/cert-manager.io/v1/namespaces/${ask.namespace}/certificates`, object: cubeCertificate_build(ask) },
  ];
  for (const one of placed) log(`${one.object.kind} ${one.object.metadata.name}: ${await object_apply(kube, one.collection, one.object)}`);
  await certificateReady_wait(kube, `/apis/cert-manager.io/v1/namespaces/${ask.namespace}/certificates/${CUBE_CERTIFICATE}`, waits, log, signal);
  return `a Let's Encrypt ${ask.acme.issuer} certificate for ${ask.host} in secret ${CUBE_TLS_SECRET}`;
}
