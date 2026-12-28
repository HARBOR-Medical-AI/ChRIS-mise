---
'@fnndsc/stratus': minor
'@fnndsc/menu': minor
'@fnndsc/argus': minor
---

See each part of ChRIS start while it is deployed on a cluster: Orthanc, PFDCM, oxidicom, CUBE and the rest. A deploy also waits until no older pod is left before it calls a part running, starts oxidicom again when RabbitMQ restarted after it, and after a failed smoke test goes on from the deploy, which puts right what the test found.
