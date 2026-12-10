# Changelog

All notable changes to `@adonisjs-lasagna/compliance` are documented here. Below `1.0.0` a minor may
break, and `1.0.0` is earned on production mileage rather than declared. Pin exact versions.

## 0.1.0

The first release, and **this package is the one of the five that is not complete**, which is said
here rather than discovered: eight of the twelve rows the kernel's carry routed to it have landed
and four have not.

### What it is

The compliance surface over the `sol` kernel: a report service that answers what a deployment's
controls actually do, the controls it reads them through, the `tenant_anonymized` event the erasure
path dispatches, and the `tenant:compliance:report` ace command, published through this package's
`./commands` entry.

### What is NOT here, named with its reason

- **`tenant:gdpr:anonymize`.** The command exists in the kernel's carry and has not landed, because
  where a host declares its anonymiser is an open decision rather than a missing file.
- **The audit-immutability control.** The kernel's own `immutability_triggers.ts` names the file
  this control would replace, by path, so the row waits for its consumer rather than landing a body
  that reports `satisfied` from the presence of a trigger.
- **The controls barrel and the service barrel**, which carry the publication question the two rows
  above answer.

Until those four land, a host gets the report service and the controls that read configuration, and
the two controls that read the engine are the ones missing. That is a real gap in what the package
claims to measure, and it is why this release is `0.1.0` rather than anything higher.

### What it requires

Node **>= 24.2.0**, `@adonisjs-lasagna/sol` and the framework peers.
