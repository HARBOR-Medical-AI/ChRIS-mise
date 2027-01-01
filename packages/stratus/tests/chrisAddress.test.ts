/**
 * @file CUBE's public address on a cluster: the host a word names, where it
 * lies, the record written inside the cluster's zone and said outside it,
 * public DNS waited on before a certificate, the cert-manager operator's
 * manifests and install, the Let's Encrypt issuers and CUBE's Certificate,
 * the Route pointed at its secret, and the check that the host serves a
 * certificate the router's CA did not sign. Every cluster, resolver and
 * handshake here is a fake: nothing reaches OCI, GoDaddy or Let's Encrypt.
 */
import { describe, it, expect, beforeEach } from '@jest/globals';
import { cubeAddress_check, cubeAddress_ensure, cubeDns_ensure, cubeHostPlace_derive, cubeHostWord_resolve, cubeRecord_words, type CubeAddress } from '../src/chris/address.js';
import { SPEC_DEFAULT } from '../src/cluster/spec.js';
import { acmeIssuer_build, certManager_ensure, certManagerOperator_manifests, cubeCertificate_build, CUBE_TLS_SECRET, routerReader_build } from '../src/kube/certManager.js';
import { CHRIS_RELEASE, helmInstall_args, type ChrisCall, type ChrisWaits } from '../src/kube/chris.js';
import { KubeError, type KubeApi } from '../src/kube/kube.js';
import { object_apply } from '../src/kube/objects.js';

const APPS: string = 'apps.harbor.oci.chrisproject.org';
const ZONE: string = 'oci.chrisproject.org';
const APPS_IP: string = '203.0.113.12';
const WAITS: ChrisWaits = { pollMs: 0, rolloutWaitMs: 0, seedWaitMs: 0, dnsWaitMs: 50, operatorWaitMs: 50, certificateWaitMs: 50 };
const LE_ISSUER: string = 'C=US, O=Let\'s Encrypt, CN=R11';

/** A cluster that answers from what was made, and from a table for what the operator and cert-manager would make. */
class MemoryKube implements KubeApi {
  readonly made: string[] = [];
  readonly put: string[] = [];
  readonly objects: Map<string, unknown> = new Map();
  /** Run after each post: what the cluster makes in answer (cert-manager's kinds after the subscription, a ready certificate). */
  react: (path: string, body: unknown) => void = (): void => {};
  async json_get(path: string): Promise<unknown> {
    if (!this.objects.has(path)) throw new KubeError(404, `GET ${path}: HTTP 404`);
    return this.objects.get(path);
  }
  async text_get(path: string): Promise<string> { return String(await this.json_get(path)); }
  async json_post(path: string, body: unknown): Promise<unknown> {
    this.made.push(path);
    this.objects.set(`${path}/${(body as { metadata: { name: string } }).metadata.name}`, body);
    this.react(path, body);
    return body;
  }
  async json_put(path: string, body: unknown): Promise<unknown> {
    this.put.push(path);
    this.objects.set(path, body);
    return body;
  }
  async delete(path: string): Promise<void> { this.objects.delete(path); }
}

/** The cluster after the operator installed cert-manager: its kinds served, its webhook available. */
const certManager_answer = (kube: MemoryKube): void => {
  for (const kind of ['clusterissuers.cert-manager.io', 'certificates.cert-manager.io']) kube.objects.set(`/apis/apiextensions.k8s.io/v1/customresourcedefinitions/${kind}`, {});
  kube.objects.set('/apis/apps/v1/namespaces/cert-manager/deployments/cert-manager-webhook', { status: { conditions: [{ type: 'Available', status: 'True' }] } });
};

describe('CUBE\'s public address', () => {
  let log: string[];
  let written: Array<[string, string]>;
  let answers: Map<string, string[]>;

  const address_make = (over: Partial<CubeAddress> = {}): CubeAddress => ({
    appsDomain: APPS, zone: ZONE, appsIp: APPS_IP, acme: null,
    addresses_resolve: async (name: string): Promise<string[]> => answers.get(name) ?? [],
    record_write: async (name: string, ip: string): Promise<void> => { written.push([name, ip]); },
    issuer_read: async (): Promise<string | null> => LE_ISSUER,
    ...over,
  });
  const call_make = (cubeHost: string, address: CubeAddress, kube: KubeApi = new MemoryKube()): ChrisCall => ({
    kube, host: async () => ({ code: 0, stdout: '', stderr: '' }), kubeconfigPath: '/k', folder: '/f', cubeHost, porterHost: `porter.${APPS}`, address,
    spec: SPEC_DEFAULT, release: CHRIS_RELEASE, waits: WAITS,
    secret_read: (): null => null, secret_write: (): void => {}, secret_path: (file: string): string => file,
    log: (line: string): void => { log.push(line); }, signal: new AbortController().signal,
  });

  beforeEach(() => {
    log = [];
    written = [];
    answers = new Map();
  });

  it('reads a word as a host name, or one label under the apps domain, and refuses anything else', () => {
    expect(cubeHostWord_resolve('blt.chrisproject.org', APPS)).toBe('blt.chrisproject.org');
    expect(cubeHostWord_resolve('cube', APPS)).toBe(`cube.${APPS}`);
    expect(cubeHostWord_resolve('Blt.chrisproject.org', APPS)).toBeNull();
    expect(cubeHostWord_resolve('blt..org', APPS)).toBeNull();
    expect(cubeHostWord_resolve('-blt', APPS)).toBeNull();
  });

  it('places a host under *.apps, elsewhere in the cluster\'s zone, or outside it', () => {
    const where = { appsDomain: APPS, zone: ZONE };
    expect(cubeHostPlace_derive(`cube.${APPS}`, where)).toBe('apps');
    expect(cubeHostPlace_derive(`a.b.${APPS}`, where)).toBe('zone');
    expect(cubeHostPlace_derive(`blt.${ZONE}`, where)).toBe('zone');
    expect(cubeHostPlace_derive('blt.chrisproject.org', where)).toBe('outside');
  });

  it('says the CNAME a name outside the zone needs, and the A record an apex needs instead', () => {
    expect(cubeRecord_words('blt.chrisproject.org', address_make())).toEqual([
      'blt.chrisproject.org is outside the cluster\'s zone oci.chrisproject.org, so stratus cannot write its record. Add this record at the DNS host for chrisproject.org:',
      `  blt.chrisproject.org.  CNAME  cube.${APPS}.`,
      `(a CNAME, because blt.chrisproject.org is below its zone's apex; at an apex it would be A ${APPS_IP} instead)`,
    ]);
    expect(cubeRecord_words('chrisproject.org', address_make())[1]).toBe(`  chrisproject.org.  A  ${APPS_IP}`);
  });

  it('writes the A record for a name in the cluster\'s zone outside *.apps, and none for one under it', async () => {
    answers.set(`blt.${ZONE}`, [APPS_IP]);
    expect(await cubeDns_ensure(call_make(`blt.${ZONE}`, address_make()))).toBe(`blt.${ZONE} A ${APPS_IP}`);
    expect(written).toEqual([[`blt.${ZONE}`, APPS_IP]]);
    written = [];
    answers.set(`cube.${APPS}`, [APPS_IP]);
    expect(await cubeDns_ensure(call_make(`cube.${APPS}`, address_make()))).toBe(`cube.${APPS} under *.${APPS}`);
    expect(written).toEqual([]);
  });

  it('writes nothing for a name outside the zone: says the record, then waits for public DNS before a certificate', async () => {
    let reads: number = 0;
    const address: CubeAddress = address_make({
      acme: { email: 'ops@example.org', issuer: 'staging' },
      addresses_resolve: async (name: string): Promise<string[]> => (name === 'blt.chrisproject.org' && reads++ < 2 ? [] : [APPS_IP]),
    });
    expect(await cubeDns_ensure(call_make('blt.chrisproject.org', address))).toBe('blt.chrisproject.org outside oci.chrisproject.org: you manage its record');
    expect(written).toEqual([]);
    expect(log).toContain(`  blt.chrisproject.org.  CNAME  cube.${APPS}.`);
    expect(log.some((line: string): boolean => line.startsWith('blt.chrisproject.org does not resolve yet: waiting'))).toBe(true);
    expect(log).toContain(`blt.chrisproject.org resolves to the cluster (${APPS_IP})`);
  });

  it('says plainly, and stops, when the name never resolves to the cluster before a certificate', async () => {
    answers.set('blt.chrisproject.org', ['198.51.100.7']);
    const address: CubeAddress = address_make({ acme: { email: 'ops@example.org', issuer: 'production' } });
    await expect(cubeDns_ensure(call_make('blt.chrisproject.org', address))).rejects.toThrow(`blt.chrisproject.org resolves to 198.51.100.7, not the cluster's ${APPS_IP} after 0 minutes, and Let's Encrypt needs it to: add the record, then deploy again`);
  });

  it('reads public DNS once without a certificate, and goes on', async () => {
    expect(await cubeDns_ensure(call_make('blt.chrisproject.org', address_make()))).toBe('blt.chrisproject.org outside oci.chrisproject.org: you manage its record; not resolving yet');
    expect(log).toContain('blt.chrisproject.org does not resolve yet: CUBE will answer there once it does');
  });

  it('subscribes to the cert-manager Operator for Red Hat OpenShift as Red Hat\'s CLI procedure does', () => {
    const [group, subscription] = certManagerOperator_manifests();
    expect(group).toEqual({ collection: '/apis/operators.coreos.com/v1/namespaces/cert-manager-operator/operatorgroups', object: { apiVersion: 'operators.coreos.com/v1', kind: 'OperatorGroup', metadata: { name: 'openshift-cert-manager-operator', namespace: 'cert-manager-operator' }, spec: {} } });
    expect(subscription?.object.spec).toEqual({ channel: 'stable-v1', name: 'openshift-cert-manager-operator', source: 'redhat-operators', sourceNamespace: 'openshift-marketplace', installPlanApproval: 'Automatic' });
  });

  it('builds the Let\'s Encrypt issuers, the router\'s read of CUBE\'s secret and CUBE\'s certificate', () => {
    expect(acmeIssuer_build('staging', 'ops@example.org')).toEqual({
      apiVersion: 'cert-manager.io/v1', kind: 'ClusterIssuer', metadata: { name: 'letsencrypt-staging' },
      spec: { acme: { server: 'https://acme-staging-v02.api.letsencrypt.org/directory', email: 'ops@example.org', privateKeySecretRef: { name: 'letsencrypt-staging-account-key' }, solvers: [{ http01: { ingress: { ingressClassName: 'openshift-default' } } }] } },
    });
    expect((acmeIssuer_build('production', 'ops@example.org').spec as { acme: { server: string } }).acme.server).toBe('https://acme-v02.api.letsencrypt.org/directory');
    const [role, binding] = routerReader_build('chris');
    expect(role?.object['rules']).toEqual([{ apiGroups: [''], resources: ['secrets'], resourceNames: [CUBE_TLS_SECRET], verbs: ['get', 'list', 'watch'] }]);
    expect(binding?.object['subjects']).toEqual([{ kind: 'ServiceAccount', name: 'router', namespace: 'openshift-ingress' }]);
    expect(cubeCertificate_build({ namespace: 'chris', host: 'blt.chrisproject.org', acme: { email: 'ops@example.org', issuer: 'production' } }).spec).toEqual({
      commonName: 'blt.chrisproject.org', dnsNames: ['blt.chrisproject.org'], usages: ['server auth'], secretName: 'cube-tls', issuerRef: { kind: 'ClusterIssuer', name: 'letsencrypt-production' },
    });
    // One certificate names porter's host too, so both routes serve it.
    expect((cubeCertificate_build({ namespace: 'chris', host: 'blt.chrisproject.org', porterHost: 'porter.apps.blt.example.org', acme: { email: 'ops@example.org', issuer: 'production' } }).spec as { dnsNames: string[] }).dnsNames).toEqual(['blt.chrisproject.org', 'porter.apps.blt.example.org']);
  });

  it('installs the operator, waits for cert-manager, then makes the issuers, the read, and CUBE\'s certificate until it is ready', async () => {
    const kube: MemoryKube = new MemoryKube();
    kube.objects.set('/api/v1/namespaces/chris', {});
    kube.react = (path: string, body: unknown): void => {
      if (path.endsWith('/subscriptions')) certManager_answer(kube);
      if (path.endsWith('/certificates')) kube.objects.set('/apis/cert-manager.io/v1/namespaces/chris/certificates/cube', { ...(body as object), status: { conditions: [{ type: 'Ready', status: 'True' }] } });
      if (path === '/apis/project.openshift.io/v1/projectrequests') kube.objects.set('/api/v1/namespaces/cert-manager-operator', {});
    };
    answers.set('blt.chrisproject.org', [APPS_IP]);
    const acme = { email: 'ops@example.org', issuer: 'staging' } as const;
    const note: string = await cubeAddress_ensure(call_make('blt.chrisproject.org', address_make({ acme }), kube));
    expect(note).toBe('blt.chrisproject.org outside oci.chrisproject.org, pointing at the cluster; a Let\'s Encrypt staging certificate for blt.chrisproject.org in secret cube-tls');
    expect(kube.made).toEqual([
      '/apis/project.openshift.io/v1/projectrequests',
      '/apis/operators.coreos.com/v1/namespaces/cert-manager-operator/operatorgroups',
      '/apis/operators.coreos.com/v1alpha1/namespaces/cert-manager-operator/subscriptions',
      '/apis/cert-manager.io/v1/clusterissuers', '/apis/cert-manager.io/v1/clusterissuers',
      '/apis/rbac.authorization.k8s.io/v1/namespaces/chris/roles', '/apis/rbac.authorization.k8s.io/v1/namespaces/chris/rolebindings',
      '/apis/cert-manager.io/v1/namespaces/chris/certificates',
    ]);
    // A replay over a cluster that has it all makes nothing and replaces nothing; a new email replaces the issuers.
    kube.made.length = 0;
    await cubeAddress_ensure(call_make('blt.chrisproject.org', address_make({ acme }), kube));
    expect(kube.made).toEqual([]);
    expect(kube.put).toEqual([]);
    await cubeAddress_ensure(call_make('blt.chrisproject.org', address_make({ acme: { ...acme, email: 'other@example.org' } }), kube));
    expect(kube.put).toEqual(['/apis/cert-manager.io/v1/clusterissuers/letsencrypt-staging', '/apis/cert-manager.io/v1/clusterissuers/letsencrypt-production']);
  });

  it('says why when cert-manager never answers, or the certificate is never issued', async () => {
    const quiet: MemoryKube = new MemoryKube();
    quiet.objects.set('/api/v1/namespaces/cert-manager-operator', {});
    await expect(certManager_ensure(quiet, WAITS, (line: string): void => { log.push(line); }, new AbortController().signal)).rejects.toThrow('cert-manager did not start within 0 minutes (oc get csv -n cert-manager-operator shows why)');
    const stuck: MemoryKube = new MemoryKube();
    certManager_answer(stuck);
    stuck.objects.set('/api/v1/namespaces/chris', {});
    stuck.react = (path: string): void => {
      if (path.endsWith('/certificates')) stuck.objects.set('/apis/cert-manager.io/v1/namespaces/chris/certificates/cube', { status: { conditions: [{ type: 'Ready', status: 'False', reason: 'DoesNotExist', message: 'Issuing certificate as Secret does not exist' }] } });
    };
    answers.set('blt.chrisproject.org', [APPS_IP]);
    await expect(cubeAddress_ensure(call_make('blt.chrisproject.org', address_make({ acme: { email: 'ops@example.org', issuer: 'staging' } }), stuck))).rejects.toThrow('the certificate was not issued after 0 minutes: DoesNotExist: Issuing certificate as Secret does not exist');
  });

  it('makes the sign-in name ready as CUBE\'s is: its record kept as porter\'s, and both names on the one certificate', async () => {
    const kube: MemoryKube = new MemoryKube();
    certManager_answer(kube);
    kube.objects.set('/api/v1/namespaces/chris', {});
    kube.react = (path: string, body: unknown): void => {
      if (path.endsWith('/certificates')) kube.objects.set('/apis/cert-manager.io/v1/namespaces/chris/certificates/cube', { ...(body as object), status: { conditions: [{ type: 'Ready', status: 'True' }] } });
    };
    answers.set(`cube.${APPS}`, [APPS_IP]);
    answers.set('hub.example.org', [APPS_IP]);
    const kept: unknown[] = [];
    const address: CubeAddress = address_make({ acme: { email: 'ops@example.org', issuer: 'production' }, record_keep: (record): void => { kept.push(record); } });
    const note: string = await cubeAddress_ensure({ ...call_make(`cube.${APPS}`, address, kube), porterHost: 'hub.example.org' });
    expect(note).toContain('hub.example.org outside oci.chrisproject.org, pointing at the cluster');
    expect(kept).toEqual([{ name: 'hub.example.org', type: 'CNAME', target: `cube.${APPS}`, written: false, porter: true }]);
    expect((kube.objects.get('/apis/cert-manager.io/v1/namespaces/chris/certificates/cube') as { spec: { dnsNames: string[] } }).spec.dnsNames).toEqual([`cube.${APPS}`, 'hub.example.org']);
  });

  it('asks nothing of cert-manager without a certificate: the router\'s own stays', async () => {
    const kube: MemoryKube = new MemoryKube();
    answers.set(`cube.${APPS}`, [APPS_IP]);
    expect(await cubeAddress_ensure(call_make(`cube.${APPS}`, address_make(), kube))).toBe(`cube.${APPS} under *.${APPS}; the router's own certificate`);
    expect(kube.made).toEqual([]);
  });

  it('points the chart\'s Route at CUBE\'s secret only when it carries a trusted certificate', () => {
    const base = { kubeconfigPath: '/k', release: CHRIS_RELEASE, cubeHost: 'blt.chrisproject.org', spec: SPEC_DEFAULT };
    const trusted: string[] = helmInstall_args({ ...base, address: { acme: { email: 'ops@example.org', issuer: 'production' } } }, null);
    expect(trusted).toEqual(expect.arrayContaining(['route.host=blt.chrisproject.org', 'route.tls.externalCertificate.name=cube-tls']));
    expect(helmInstall_args({ ...base, address: { acme: null } }, null).some((arg: string): boolean => arg.includes('externalCertificate'))).toBe(false);
  });

  it('checks the host resolves to the cluster and serves a certificate the router\'s CA did not sign', async () => {
    answers.set('blt.chrisproject.org', [APPS_IP]);
    expect(await cubeAddress_check('blt.chrisproject.org', address_make())).toEqual({ ok: true, detail: `blt.chrisproject.org → ${APPS_IP} · issuer ${LE_ISSUER}` });
    expect(await cubeAddress_check('blt.chrisproject.org', address_make({ issuer_read: async () => 'CN=ingress-operator@1733900000' }))).toEqual({ ok: false, detail: `blt.chrisproject.org → ${APPS_IP}, but it serves the router's own certificate (CN=ingress-operator@1733900000)` });
    expect(await cubeAddress_check('blt.chrisproject.org', address_make({ issuer_read: async () => null }))).toEqual({ ok: false, detail: `blt.chrisproject.org → ${APPS_IP}, but nothing answers TLS on 443` });
    expect(await cubeAddress_check('nowhere.chrisproject.org', address_make())).toEqual({ ok: false, detail: 'nowhere.chrisproject.org does not resolve' });
  });

  it('applies an object: made when missing, kept when what is there covers it, replaced with its version when it differs', async () => {
    const kube: MemoryKube = new MemoryKube();
    const object = { apiVersion: 'v1', kind: 'Thing', metadata: { name: 'one' }, spec: { a: 1 } };
    expect(await object_apply(kube, '/things', object)).toBe('made');
    kube.objects.set('/things/one', { ...object, metadata: { name: 'one', resourceVersion: '7' }, spec: { a: 1, defaulted: true }, status: {} });
    expect(await object_apply(kube, '/things', object)).toBe('kept');
    expect(await object_apply(kube, '/things', { ...object, spec: { a: 2 } })).toBe('replaced');
    expect(kube.objects.get('/things/one')).toEqual({ ...object, metadata: { name: 'one', resourceVersion: '7' }, spec: { a: 2 } });
  });
});
