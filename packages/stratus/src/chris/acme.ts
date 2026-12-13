/**
 * @file The trusted certificate a ChRIS on a cluster may carry
 * (docs/stratus.adoc, "CUBE's public address"): Let's Encrypt over ACME,
 * from its staging directory for a trial or its production one for real,
 * for an account whose email the operator gives (`--acme-email`) and
 * stratus never guesses.
 *
 * Key components:
 * - ACME_ISSUERS, AcmeIssuer: the two directories, by name.
 * - AcmeAsk: what a ChRIS's record keeps of its certificate.
 * - ACME_DIRECTORIES: each directory's URL.
 *
 * Typical usage:
 * ```ts
 * const acme: AcmeAsk = { email: 'ops@example.org', issuer: 'production' };
 * const server: string = ACME_DIRECTORIES[acme.issuer];
 * ```
 *
 * Dependencies: none.
 */

/** The Let's Encrypt directories a certificate comes from: staging for trials (its roots are trusted by no browser), production for real. */
export const ACME_ISSUERS = ['staging', 'production'] as const;

/** One of the Let's Encrypt directories. */
export type AcmeIssuer = typeof ACME_ISSUERS[number];

/** The issuer a certificate comes from when `--issuer` is not given. */
export const ACME_ISSUER_DEFAULT: AcmeIssuer = 'production';

/** Each directory's ACME URL (letsencrypt.org/docs/staging-environment, letsencrypt.org/getting-started). */
export const ACME_DIRECTORIES: Readonly<Record<AcmeIssuer, string>> = {
  staging: 'https://acme-staging-v02.api.letsencrypt.org/directory',
  production: 'https://acme-v02.api.letsencrypt.org/directory',
};

/**
 * What a ChRIS's record keeps of its trusted certificate.
 *
 * @example
 * ```ts
 * const acme: AcmeAsk = { email: 'ops@example.org', issuer: 'staging' };
 * ```
 */
export interface AcmeAsk {
  /** The ACME account's email, as the operator gave it. */
  email: string;
  /** The directory the certificate comes from. */
  issuer: AcmeIssuer;
}
