---
'@fnndsc/stratus': minor
'@fnndsc/menu': minor
---

A ChRIS on a cluster answers at a public name the operator chooses, with a Let's Encrypt certificate browsers trust.

`chris deploy <name> --on <cluster> --cube-host <fqdn>` puts CUBE at that name instead of `cube.apps.<cluster>.<zone>`, kept with the ChRIS so a redeploy keeps it and a redeploy with another changes it (one label names a host under the cluster's apps domain). A name in the cluster's own OCI zone gets its A record from stratus; a name outside it, such as `blt.chrisproject.org` at GoDaddy, gets none: the deploy says the CNAME the operator adds and reads public DNS for it. `--acme-email <address>` asks for a certificate for that name from Let's Encrypt (`--issuer staging` for a trial, `production` by default): the deploy installs the cert-manager Operator for Red Hat OpenShift through a Subscription, both Let's Encrypt ClusterIssuers solving HTTP-01 through the router, and CUBE's Certificate, waits for public DNS to give the name the cluster's address, and points the chart's Route at the certificate's secret with `spec.tls.externalCertificate`. After the rollout it checks the name resolves to the cluster and serves a certificate the router's CA did not sign. The menu adds `--cube-host`, `--acme-email` and `--issuer` to `chris deploy`'s value options.
