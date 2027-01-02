/**
 * @file The SDK's service clients, one per service and region, made on
 * first use over one credential. Each set of calls that keeps its own
 * clients holds its own `Clients`: no client is shared between two sets.
 * Only this folder imports an `oci-*` package (`lint:stratus-deps`).
 *
 * Key components:
 * - Clients: the clients, by service and region.
 * - regionApi_memoize: a region's API made once and kept, so its clients' timers do not pile up.
 *
 * Typical usage:
 * ```ts
 * const clients: Clients = new Clients(provider);
 * const answer = await clients.compute_get('us-ashburn-1').listInstances({ compartmentId });
 * ```
 *
 * Dependencies: the OCI SDK's client packages.
 */
import type * as common from 'oci-common';
import * as core from 'oci-core';
import * as dns from 'oci-dns';
import * as filestorage from 'oci-filestorage';
import * as identity from 'oci-identity';
import * as limits from 'oci-limits';
import * as loadbalancer from 'oci-loadbalancer';
import * as objectstorage from 'oci-objectstorage';
import * as resourcesearch from 'oci-resourcesearch';

/** A client, as it is told its region. */
interface RegionalClient {
  /** The region its calls go to. */
  regionId: string;
}

/**
 * The service clients, one per service and region.
 *
 * @example
 * ```ts
 * const vnic = await new Clients(provider).network_get(region).getVnic({ vnicId });
 * ```
 */
export class Clients {
  private readonly made: Map<string, RegionalClient> = new Map();

  /**
   * @param provider - The credential every client signs with.
   */
  constructor(private readonly provider: common.AuthenticationDetailsProvider) {}

  /**
   * The client for a service in a region, made on first use.
   *
   * @param service - The service, the cache's key with the region.
   * @param region - The region.
   * @param make - Makes the service's client.
   * @returns The client.
   */
  private client_resolve<T extends RegionalClient>(service: string, region: string, make: (provider: common.AuthenticationDetailsProvider) => T): T {
    const key: string = `${service}/${region}`;
    const found: RegionalClient | undefined = this.made.get(key);
    if (found !== undefined) return found as T;
    const client: T = make(this.provider);
    client.regionId = region;
    this.made.set(key, client);
    return client;
  }

  /**
   * Identity's client in a region.
   *
   * @param region - The region.
   * @returns The client.
   *
   * @example
   * ```ts
   * await clients.identity_get('us-ashburn-1').getTenancy({ tenancyId });
   * ```
   */
  identity_get(region: string): identity.IdentityClient {
    return this.client_resolve('identity', region, (provider) => new identity.IdentityClient({ authenticationDetailsProvider: provider }));
  }

  /**
   * Limits' client in a region.
   *
   * @param region - The region.
   * @returns The client.
   *
   * @example
   * ```ts
   * await clients.limits_get('us-ashburn-1').listServices({ compartmentId });
   * ```
   */
  limits_get(region: string): limits.LimitsClient {
    return this.client_resolve('limits', region, (provider) => new limits.LimitsClient({ authenticationDetailsProvider: provider }));
  }

  /**
   * Compute's client in a region.
   *
   * @param region - The region.
   * @returns The client.
   *
   * @example
   * ```ts
   * await clients.compute_get('us-ashburn-1').listInstances({ compartmentId });
   * ```
   */
  compute_get(region: string): core.ComputeClient {
    return this.client_resolve('compute', region, (provider) => new core.ComputeClient({ authenticationDetailsProvider: provider }));
  }

  /**
   * Virtual Network's client in a region.
   *
   * @param region - The region.
   * @returns The client.
   *
   * @example
   * ```ts
   * await clients.network_get('us-ashburn-1').getVnic({ vnicId });
   * ```
   */
  network_get(region: string): core.VirtualNetworkClient {
    return this.client_resolve('network', region, (provider) => new core.VirtualNetworkClient({ authenticationDetailsProvider: provider }));
  }

  /**
   * Block Storage's client in a region.
   *
   * @param region - The region.
   * @returns The client.
   *
   * @example
   * ```ts
   * await clients.storage_get('us-ashburn-1').listVolumes({ compartmentId });
   * ```
   */
  storage_get(region: string): core.BlockstorageClient {
    return this.client_resolve('storage', region, (provider) => new core.BlockstorageClient({ authenticationDetailsProvider: provider }));
  }

  /**
   * Load Balancing's client in a region.
   *
   * @param region - The region.
   * @returns The client.
   *
   * @example
   * ```ts
   * await clients.balancer_get('us-ashburn-1').listLoadBalancers({ compartmentId });
   * ```
   */
  balancer_get(region: string): loadbalancer.LoadBalancerClient {
    return this.client_resolve('balancer', region, (provider) => new loadbalancer.LoadBalancerClient({ authenticationDetailsProvider: provider }));
  }

  /**
   * File Storage's client in a region.
   *
   * @param region - The region.
   * @returns The client.
   *
   * @example
   * ```ts
   * await clients.files_get('us-ashburn-1').getFileSystem({ fileSystemId });
   * ```
   */
  files_get(region: string): filestorage.FileStorageClient {
    return this.client_resolve('files', region, (provider) => new filestorage.FileStorageClient({ authenticationDetailsProvider: provider }));
  }

  /**
   * Object Storage's client in a region.
   *
   * @param region - The region.
   * @returns The client.
   *
   * @example
   * ```ts
   * await clients.objects_get('us-ashburn-1').getNamespace({});
   * ```
   */
  objects_get(region: string): objectstorage.ObjectStorageClient {
    return this.client_resolve('objects', region, (provider) => new objectstorage.ObjectStorageClient({ authenticationDetailsProvider: provider }));
  }

  /**
   * DNS's client in a region.
   *
   * @param region - The region.
   * @returns The client.
   *
   * @example
   * ```ts
   * await clients.dns_get('us-ashburn-1').listZones({ compartmentId });
   * ```
   */
  dns_get(region: string): dns.DnsClient {
    return this.client_resolve('dns', region, (provider) => new dns.DnsClient({ authenticationDetailsProvider: provider }));
  }

  /**
   * Resource Search's client in a region.
   *
   * @param region - The region.
   * @returns The client.
   *
   * @example
   * ```ts
   * await clients.search_get('us-ashburn-1').searchResources(request);
   * ```
   */
  search_get(region: string): resourcesearch.ResourceSearchClient {
    return this.client_resolve('search', region, (provider) => new resourcesearch.ResourceSearchClient({ authenticationDetailsProvider: provider }));
  }
}

/**
 * Wraps an API factory so each region's API is made on its first ask and the
 * same API is handed back after. The factory's API holds SDK clients, and every
 * SDK client starts a circuit breaker with two interval timers that run until
 * the client is closed. Nothing closes them, so a factory called per command
 * leaves its clients' timers running for the daemon's life, and over hours they
 * take its one thread. Made once per region, the timers stay bounded.
 *
 * @param make - Makes the API for a region.
 * @returns The API for a region, made on its first ask and kept.
 *
 * @example
 * ```ts
 * const api: (region: string) => OciBuildApi = regionApi_memoize((region: string) => ociBuildApi_make({ region }));
 * ```
 */
export function regionApi_memoize<T>(make: (region: string) => T): (region: string) => T {
  const made: Map<string, T> = new Map();
  return (region: string): T => {
    const found: T | undefined = made.get(region);
    if (found !== undefined) return found;
    const fresh: T = make(region);
    made.set(region, fresh);
    return fresh;
  };
}
