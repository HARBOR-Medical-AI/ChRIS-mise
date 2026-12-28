---
'@fnndsc/stratus': minor
'@fnndsc/menu': minor
'@fnndsc/argus': minor
---

Put a PACS beside ChRIS on an OpenShift cluster: Orthanc, PFDCM and oxidicom. Choose COMPLETE for PROFILE on the TD controller's CHRIS, or type `chris deploy --profile complete`. Orthanc keeps its studies on volumes of its own, asks for a login, and is reached from inside the cluster only; the deploy's smoke test sends one made-up image from Orthanc to CUBE. A cluster's ChRIS now goes up with the chart fnndsc/chris 1.3.0, which runs pfcon 7.0.0.
