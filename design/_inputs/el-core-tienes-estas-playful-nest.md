# Core sin dependencias: contratos propios + extracción de los 8 satélites embebidos

> **Not adjudicated.** Nothing in this tree has ruled on this document.
>
> It was written on 2026-08-16, was never executed, and `design/core-readiness/HANDOFF.md` section 5b
> says in its own words that the inventory above it did not read it and that it contradicts that
> inventory's section 5. Three documents engage with a claim of it, `HANDOFF.md`, `02-boundary.md` and
> `_evidence/MEASUREMENTS.md`, and until 2026-09-17 all three cited it at a path outside this
> repository, where no gate can follow and where a rename is invisible. They now cite this copy. Its
> central claim, that core carries hard dependencies it imposes on every host, overlaps the boundary
> `02-boundary.md` decides and was not adjudicated claim by claim the way the cross-tenant report was.
> `HARDENING-2026-09-17-review-debt.md` section C.1 is where that state was found and declared, and it
> adjudicates nothing here either. `DECISION-2026-09-19-greenfield-execution.md` engages with it once
> more and adjudicates nothing either: section D of that record removes wave 1's dependency on this
> document's section 3.3 by re-deriving the thirteen-box recipe from the frozen root directly, which
> is what an execution plan may do with an input nobody has ruled on.
> Read it as an input nobody has answered, not as a plan, and adjudicate it before acting on it.

## Por qué esto importa: no es limpieza, es la condición de plataforma

Este refactor **no es limpieza de código**. Es la condición necesaria para que Lasagna sea
una plataforma en vez de un paquete grande.

**Cada dependencia dura en core es una decisión arquitectónica impuesta a todos los
usuarios**, incluidos los que sólo quieren multitenancy. Un host que enruta tenants por
subdominio y nunca despacha un job hoy se instala BullMQ entero, con su `ioredis` fijado,
porque core decidió por él. Eso no es una molestia de packaging: es core ejerciendo una
autoridad que no le corresponde. Un kernel mínimo no impone lo que el host no ha pedido.

Y la extracción de los ocho satélites es más que reordenar carpetas: **es la demostración
de que el mecanismo de extensión funciona**. Lasagna publica una Satellite ABI, un registro
de capabilities, un contrato de configure y un kit de migraciones, y le dice a sus usuarios
"construye el tuyo así". Mientras ocho de las features más visibles del producto vivan
dentro de core y no pasen por esas seams, esa invitación es teórica: nadie ha demostrado
que el camino aguante peso real. **Si nosotros podemos extraer ocho satélites de nuestro
propio core usando exclusivamente las seams públicas, cualquier usuario puede construir el
suyo** — y si no podemos, hemos descubierto que la plataforma no estaba terminada, que es
información igual de valiosa y mucho mejor descubrirla nosotros.

Hay además una deuda de honestidad que cerrar: `docs/guides/satellites/index.md` ya llama
"satélites" a los diez, y `architecture.md:441-442` tiene que añadir el paréntesis *"audit,
feature flags, and webhooks ship in core rather than as satellites"* para que la frase sea
cierta. **La documentación lleva tiempo describiendo la arquitectura que queremos; este
plan hace que el código la cumpla.**

## Contexto

`packages/core/package.json:165-171` declara cinco `dependencies` duras:

```json
"@opentelemetry/api": "^1.9.1", "bentocache": "^1.0.0",
"bullmq": "^5.0.0", "luxon": "^3.0.0", "opossum": "^9.0.0"
```

Es la **única** anomalía de packaging del monorepo: los seis satélites publicados
(`crypto`, `sso`, `billing`, `websockets`, `reporting`, `ai`) declaran **cero
`dependencies`** y lo resuelven todo por `peerDependencies`, con las pesadas marcadas
`optional`. Core no sigue la disciplina que impone a sus satélites.

El objetivo no es peso de instalación. **Cuatro de los hallazgos son defectos latentes**,
y la investigación destapó que **luxon y bentocache en core son casi enteramente código
de satélites**: el núcleo de multitenancy (adapters, resolvers, drivers de aislamiento,
middleware de enrutado) no importa ninguna de las cinco. Las dos mitades de la petición
son el mismo trabajo, y el orden decide si escribimos el acoplamiento una vez o dos.

**Decisiones tomadas. No volver a preguntarlas.**

| # | Decisión | Consecuencia |
|---|---|---|
| 1 | **Contratos propios + peer opcional** | Core define sus interfaces; las libs se cargan con `import()` perezoso tras un adaptador. Los tipos de terceros salen de la API pública. |
| 2 | **Extraer 8 satélites** | quotas, metrics, webhooks, branding, feature-flags, impersonation **+ audit y compliance**. |
| 3 | **Ruptura controlada pre-1.0** | Core está en `0.3.0` y sin publicar: se mueven exports, se regeneran goldens y se añaden redirects. Sin capa de shims. |

**Estado del repo**: rama `LASAGNA-140726/recover-crypto`, HEAD `b800190`, 42 commits sin
pushear, árbol sucio. **Este plan arranca de un árbol limpio y en rama propia**; la ronda
9 del panel adversarial del satélite AI es independiente y no se mezcla en estos commits.

---

## Filosofía Lasagna: las cinco invariantes que este plan NO puede violar

Extraído de [docs/architecture.md](docs/architecture.md). Todo lo que sigue se somete a esto.

**F1 — Cuatro capas, dos planos, y los dos planos nunca se mezclan.**
Datos de tenant en esquemas `tenant_*` (plano de datos); todo lo que coordina tenants en
el esquema compartido `backoffice` (plano de control). **Los ocho satélites escriben en
`backoffice` y seguirán haciéndolo.** Esta extracción cambia *qué paquete npm posee el
código*, jamás *en qué capa vive el dato*. Guardado por `check-backoffice-isolation` y
`check-no-hardcoded-backoffice`. **Cero migraciones de datos en todo el plan.**

**F2 — Vocabulario fijo**: *Surface* (punto de extensión versionado que el host expone),
*Satellite* (paquete npm que implementa una surface), *Host* (la app AdonisJS), *Scope*
(contexto de tenant activo dentro de `tenancy.run()`). El plan usa estas palabras y no
inventa sinónimos.

**F3 — `CONTRACT_VERSION` asimétrico**: un satélite viejo corre en un host nuevo (warn);
uno nuevo en un host viejo se rechaza en `register()`. Está en el **registro de
decisiones** como reversibilidad *Hard*. Cada satélite nuevo declara su versión y la
respeta.

**F4 — Fail-closed vs fail-open se decide por dominio, según lo que cuesta la respuesta
equivocada.** No hay un default global. Toda degradación que este plan introduzca debe
razonarse en ese idioma **y añadirse a la matriz de políticas de `architecture.md`**, que
es donde el proyecto guarda la política. Inventarla fuera de ahí sería saltarse el proceso.

**F5 — Profundidad antes que amplitud.** "PostgreSQL only", "AdonisJS only": alcance
estrecho, ejecución profunda. Aplicado aquí: **preferimos un contrato propio bien hecho
antes que tolerar cinco dependencias "porque son estándar"**. Es la misma decisión.

> **Lo que este plan le debe a la doc**: `architecture.md:441-442` dice hoy *"audit,
> feature flags, and webhooks **ship in core rather than as satellites**"*. El plan
> convierte esa frase en falsa. Actualizarla no es cosmética: es la frase que documenta
> la excepción que estamos eliminando.

---

# Parte 1 — Informe: las cinco dependencias

## 1.1 Mapa de acoplamiento real

| Dep | Ficheros en `src/` | Superficie usada | Filtra en API pública | Árbol transitivo |
|---|---|---|---|---|
| `opossum` | **1** | ~12 miembros | **Sí** | cero deps |
| `bentocache` | **1** | `BentoCache`, `bentostore`, 3 drivers | **Sí, e invisible al golden** (§1.5) | 6 deps |
| `@opentelemetry/api` | **2** | `trace`, `context`, `SpanStatusCode` + 3 tipos | **Sí** | cero deps |
| `bullmq` | **2** (1 sólo tipos) | `Queue` + 3 tipos | **Sí** | **el más pesado**: fija `ioredis 5.10.1`, `msgpackr`, `cron-parser`, `semver`, `node-abort-controller`, `tslib` |
| `luxon` | **24** (3 sólo tipos) | `DateTime` | **Sí, y es correcto** (§1.6) | cero deps |

| Fichero | Import |
|---|---|
| [circuit_breaker_service.ts:1](packages/core/src/services/circuit_breaker_service.ts#L1) | `import CircuitBreaker from 'opossum'` |
| [utils/cache.ts:1-3](packages/core/src/utils/cache.ts#L1-L3) | `BentoCache`, `bentostore`, 3 drivers |
| [telemetry_service.ts:1-8](packages/core/src/services/telemetry_service.ts#L1-L8) | `context`, `trace`, `SpanStatusCode`, `Span`, `SpanContext`, `Tracer` |
| [resilience_service.ts:1](packages/core/src/services/resilience_service.ts#L1) | `trace` (usado en `:78`) |
| [tenant_queue_service.ts:1](packages/core/src/services/tenant_queue_service.ts#L1) | `Queue` + `JobsOptions`, `QueueOptions` |
| [helpers/tenant_worker_options.ts:1](packages/core/src/helpers/tenant_worker_options.ts#L1) | `WorkerOptions` — **sólo tipo** |

Fugas en [etc/saas-tenancy.api.md](packages/core/etc/saas-tenancy.api.md): `:99`
(`buildTenantWorkerOptions → WorkerOptions`), `:136` (`getCircuit → CircuitBreaker`),
`:736/:738/:742/:744` (`TelemetryService` → `Span`/`SpanContext`/`Tracer`),
`:981/:985/:988/:998` (`TenantQueueService` → `Queue`/`QueueOptions`/`JobsOptions`),
`:240` (`expiresAt?: DateTime`).

## 1.2 D1 — `luxon` declarada dos veces arriesga una segunda copia

`@adonisjs/lucid@22.4.2` declara `peerDependencies: { "luxon": "^3.4.4" }` **obligatoria**
y core exige lucid como peer **no opcional**: toda app que use core ya tiene luxon.
Declararla además en `dependencies` con rango más laxo (`^3.0.0`) permite una **segunda
copia**, y con dos copias `instanceof DateTime` falla entre ellas.

Ya la declaran `admin`, `billing`, `reporting`, `sso`, `satellite-template`,
`apps/rental`, `examples/api`, `benchmarks`. **Severidad media. Coste: una línea.**

## 1.3 D2 — `@opentelemetry/api` con dos copias pierde los spans en silencio

Paquete de **registro singleton**: el `TracerProvider` que registra la app vive en un
global ligado a *esa* copia. Con una copia distinta, `trace.getTracer()` devuelve el
tracer no-op y **toda la instrumentación de core desaparece sin un solo error**
(`withSpan`, `resilience_service.ts:78`, y los spans que `packages/ai` cuelga de ellos).
Es peer de `@boringnode/queue` por esta razón.

**Severidad alta: falla en abierto y sin ruido. Hoy ninguna prueba lo detectaría.**

## 1.4 D3 — `bullmq` es una contradicción de packaging

`@adonisjs/queue` es peer **opcional**, pero `bullmq` es dependencia **dura** — y
`@adonisjs/queue@0.6.1` **no usa bullmq** (usa `@boringnode/queue`). Un host sin jobs se
instala el motor completo con `ioredis 5.10.1` fijado, que puede duplicar el
`ioredis ^5.9.3` de `@adonisjs/redis`.

La doctrina ya está escrita a medias:
[jobs_lazy_import_queue.spec.ts](packages/core/tests/@architecture/boundaries/jobs_lazy_import_queue.spec.ts)
y [check-peer-ranges.mjs](scripts/check-peer-ranges.mjs), que ya **deriva del barrel** si
el peer debe ser opcional u obligatorio, con `--self-test`. **Severidad media-alta.**

## 1.5 D4 — La puerta de superficie pública es opt-in y no cubre `/services`

`bentocache` no aparece en el golden. No porque no filtre, sino porque
[check-api-report.mjs](scripts/check-api-report.mjs) sólo mira los `api-extractor*.json`
que existan, y **core tiene 4 para 17 subpaths**:

| Cubierto (4) | Sin cubrir (13) |
|---|---|
| `.`, `/mixins`, `/plugin`, `/sdk` | `/services`, `/health`, `/testing`, `/types`, `/events`, `/jobs`, `/exceptions`, `/middleware`, `/base-models`, `/models/satellites`, `/internal`, `/commands`, `/config`, `/safe-fetch`, `/signals` |

El script lo dice: *"Per-entry opt-in: a package with no config is **skipped, not
failed**"* (`:18-21`). Y **nada cruza `exports` con los configs**: verificado, el único
fichero que menciona api-extractor es el propio script.

`getCache`/`cacheFor`/`buildCacheStack` viven en
[services/index.ts:57-58](packages/core/src/services/index.ts#L57-L58) y devuelven un
`BentoCache<…>` inferido. **La fuga es real; la puerta que creemos que la cubre no la
mira.** Misma clase de deriva silenciosa que `check-bench-paths` y `check-doc-paths`
cierran en otros dominios.

**Severidad alta como defecto de proceso**: sin arreglarla, el plan no es
auto-sostenible. Se cierra en la **ola 1**, antes que ningún contrato.

## 1.6 Veredicto sobre `luxon`: peer OBLIGATORIA, también tras la ola 5

Si 18 de 24 ficheros se van con los satélites, ¿podría volverse opcional? **No, y la
prueba es mecánica.** [types/contracts.ts:61-62](packages/core/src/types/contracts.ts#L61-L62):

```ts
export interface TenantModelContract {
  createdAt: DateTime
  deletedAt: DateTime | null
}
```

Es **el contrato central del paquete** — lo que `resolveTenantRepository`, los tres
adapters y `request.tenant()` consumen. Sus fechas son `DateTime` **porque el modelo
`Tenant` del host es Lucid y `@column.dateTime()` devuelve luxon**.

| Fichero restante | Uso | ¿`Date` nativo? |
|---|---|---|
| `types/contracts.ts` | el contrato | **No** — lo dicta Lucid |
| `utils/soft_delete.ts` | opera sobre `deletedAt` | **No** — mismo contrato |
| `jobs/uninstall_tenant.ts:46` | `tenant.deletedAt = DateTime.now()` | **No** — escribe columna Lucid |
| `testing/builders.ts` | construye un `TenantModelContract` | **No** |
| `doctor/checks/provisioning_stalled_check.ts` | `DateTime.utc().diff(createdAt)` | **No** — viene de la fila |
| `freshness.ts` | parsea ISO/JSDate | Técnicamente sí; alimenta el mismo pipeline |

**Cinco de seis tocan columnas tipadas por Lucid.** Migrarlas a `Date` sería divergir del
tipo que Lucid devuelve: una regresión, no una limpieza. **`luxon` queda peer obligatoria
de forma permanente**, y este párrafo va como comentario junto a la declaración para que
nadie reabra la pregunta.

## 1.7 Lo que juega a favor

`circuit_breaker_service.ts:30-36`, `tenant_queue_service.ts:9` y `resilience_service.ts:6`
**ya** usan `import('…').then(m => m.default).catch(() => null)` para redis/db/logger. Y
`CircuitBreakerService` ya está medio desacoplado: los `markers` (`:54`) contestan
`isOpen()`/`run()` sin tocar opossum, y `#openRejection()` (`:72-76`) ya fabrica el error
`EOPENBREAKER` a mano.

---

# Parte 2 — Informe: qué está en core y debería ser satélite

`docs/guides/satellites/index.md` documenta **diez satélites**. **Siete viven dentro de
core.** La documentación ya afirma una separación que el código no hace, y
`architecture.md:441-442` la registra como excepción explícita.

## 2.1 Inventario

| Satélite | Código en core | LOC svc | Almacén | Bundle | Guards Isthmus |
|---|---|---|---|---|---|
| **Quotas** | `quota_service.ts` 754 + `services/quota/` 370 + `enforce_quota_middleware` + `tenant_plan` | ~1.200 | Redis + `tenant_plans` | sí | — |
| **Webhooks** | `webhook_service.ts` 406 + `webhook_transformer_registry` 75 + 2 modelos + 2 comandos | ~600 | `tenant_webhooks(_deliveries)` | sí | **1** |
| **Metrics** | `metrics_service.ts` 212 + `metrics_validation` 44 + `services/metrics/` + `rollup.ts` + 3 modelos + 2 comandos | ~550 | `tenant_metrics`, `_custom_`, `_monthly` | sí | **1 (+1 frontera)** |
| **Impersonation** | `impersonation_service.ts` 302 + comando + excepción | ~350 | Redis | no | — |
| **Audit** | `audit_log_service.ts` 151 + `audit_log_destination_registry` 71 + 3 comandos | ~350 | `tenant_audit_logs` | sí | **1** |
| **Branding** | `branding_service.ts` 88 + `cross_domain_redirect_service.ts` 162 + modelo | ~250 | `tenant_brandings` | sí | **4** |
| **Feature flags** | `feature_flag_service.ts` 137 + `evaluation_strategy_registry` 113 + 4 comandos + modelo | ~250 | `tenant_feature_flags` | sí | — |
| **Compliance** | `services/compliance/` + `controls/` + 2 comandos | ~300 | (lee de audit) | no | — |

**≈ 3.850 líneas de servicios**, 9 modelos, ~14 comandos, 3 middleware, 4 eventos,
**7 guards** y sus migraciones, sobre 35.447 líneas de `src/`. Con modelos y comandos,
**20-25 % de core**.

## 2.2 Por qué esto y las dependencias son el mismo trabajo

- Los **únicos** consumidores de `getCache()` en core son `branding_service`,
  `feature_flag_service`, `impersonation_service`, `quota_service` y el
  `cache_bootstrapper`. Extraídos los cuatro primeros, **bentocache deja de tener razón
  de existir en core**.
- **18 de 24 ficheros con luxon** se van (§1.6 explica por qué los 6 restantes no bastan).
- **Webhooks** es el consumidor de cola con reintentos; extraerlo adelgaza el contrato.

## 2.3 El precedente existe: billing y SSO

[configure.ts:73-77](packages/core/configure.ts#L73-L77) y `:125-135` documentan la receta
aplicada ya dos veces: migraciones al paquete, fuera de `SATELLITE_BUNDLES`, entrada en
`OFFICIAL_SATELLITE_ALIASES` para que `--with=billing` diga *"instálalo primero"*, y
`aliases` en el manifiesto para resolver el nombre corto vía `discoverSatellites`.

**Bonus**: [`tenant_satellite_remove`](packages/core/src/commands/tenant_satellite_remove.ts)
sólo conoce paquetes externos (`discoverSatellites`), así que hoy **no hay ruta de
desinstalación para un bundle de core**. La extracción *añade* esa capacidad para las ocho.

## 2.4 Continuidad de migraciones: ya resuelto

- [`buildMigrationAliasMap`](packages/core/src/sdk/configure_kit.ts#L233) construye el mapa
  `from → to` desde `migrationAliases` + `perTenantMigrations`, con **propiedad por
  construcción** y **fail-closed fleet-wide** (cualquier `from`/`to` duplicado o encadenado
  tira el mapa entero).
- `filterAlreadyPublished` (`:304`) reconoce la forma namespaced **y la legacy sin
  namespace** que escribió una instalación anterior — exactamente nuestro caso.
- El sobre de reconciliación per-tenant revalida existencia física, coincidencia
  estructural e igualdad de huella de datos.

**Acción**: cada satélite declara sus `migrationAliases`. Coherente con **F1**: la tabla
no se mueve de `backoffice`, sólo cambia de dueño el fichero que la crea.

## 2.5 Los guards de Isthmus se van con su satélite

`ISTHMUS_REGISTRY` declara 23 guards y su campo `guardFile` es *"relativo a
packages/core/"* (`registry.ts:65`): el registro asume que todo guard vive en core.
**Siete no lo harán:**

| `guardFile` | Guards | → satélite |
|---|---|---|
| `src/services/cross_domain_redirect_service.ts` | `guard.redirect_host`, `…_host_label`, `…_port`, `…_path` | **branding** |
| `src/services/metrics_validation.ts` | `guard.metric_value` | **metrics** |
| `src/services/webhook_service.ts` | `guard.webhook_url` | **webhooks** |
| `src/models/scope_bypass_audit.ts` | `audit.scope_bypass` | **audit** (§2.6) |
| `src/health/assert_metrics_guarded.ts` | `guard.metrics_endpoint` | **frontera → se queda en core**: el fichero es de `health/`, que no se extrae. Documentar la asimetría. |

**El molde existe y está probado dos veces**: `packages/ai/src/isthmus/` y
`packages/crypto/src/isthmus/` traen cada uno `<pkg>_guard_registry.ts`,
`<pkg>_guard_audit.ts` y `no_silent_<pkg>_guard_allowlist.ts`, sobre la factoría pública
`createGuardAudit` + `ISTHMUS_BUDGETS` del `/sdk`.

**Un guard que desaparezca de ambos registros es una regresión de seguridad silenciosa**:
la spec de conteo (23 antes = 23 después, repartidos) es obligatoria.

## 2.6 Cómo avisa core cuando audit no está instalado

El punto más afilado. Hoy
[`recordScopeBypass`](packages/core/src/models/scope_bypass_audit.ts#L71-L81) termina en
un `catch {}` desnudo que traga **dos condiciones distintas**: "contexto sin bootear (test
unitario)" y "el servicio no existe". Su entrada de registro (`registry.ts:442`) fija:

> *every outermost `unscoped()` emits one attributed, rate-limited audit event so a
> cross-tenant escape is **never invisible*** — `failMode: 'open'`, `severity: 'info'`.

**Si audit pasa a satélite opcional sin tocar esto, "nunca invisible" se convierte en
"invisible siempre que el satélite no esté".** Mecanismo en tres capas, ninguna un
`console.warn` olvidable:

1. **Distinguir las dos condiciones** dentro del catch. Un `container.make` que falla por
   binding inexistente es distinguible de un fallo de escritura; sólo el segundo sigue
   siendo best-effort.
2. **Entrada nueva `audit.sink_unavailable`**: `severity: 'high'`, `phase: 'config'`,
   `failMode: 'open'`. No reutilizar `audit.scope_bypass`, que es `info` y describe un
   evento normal.
3. **Aviso en boot + check de doctor.** `InstallerContext.warnWhenBooted`
   ([installer.ts:70-82](packages/core/src/providers/installers/installer.ts#L70-L82))
   avisa **una vez y fuerte** si el row-scoping está activo y la capability `audit:log`
   falta; y `audit_availability_check.ts` se registra en `DoctorService` siguiendo el
   molde de `metricsFreshnessCheck`, ya opt-in-registrado
   ([doctor/checks/index.ts:18](packages/core/src/services/doctor/checks/index.ts#L18)).
   Así sale en `tenant:doctor`: observable, no olvidable.

**Por F4**, esta decisión es una fila nueva de la matriz de políticas:
*"Audit sink ausente → **fail-open, pero nunca silencioso**. Un bypass legítimo no debe
romperse por falta de auditoría, pero la ausencia del sumidero es una condición de alta
severidad que se anuncia en boot y en doctor."*

**Puerta asociada**: `check-no-silent-catch.mjs` / `no_silent_catch.spec.ts` y
`NO_SILENT_GUARD_ALLOWLIST` cubren ese catch. Al cambiar su semántica hay que **revisitar
la entrada de allowlist, no ampliarla por inercia**.

## 2.7 `WormLedgerWriter` se queda en core — corrección importante

Tentador dárselo a audit. **Sería un error.**
[`packages/crypto/src/services/worm_shred_ledger.ts:2`](packages/crypto/src/services/worm_shred_ledger.ts#L2)
lo importa de `@adonisjs-lasagna/saas-tenancy/internal` y lo describe como *"the **shared**
core `WormLedgerWriter`"*. Moverlo a audit le daría a **crypto una dependencia de audit**,
que no tiene nada que ver con el registro de shreds.

Es un **primitivo** (escritor append-only con cadena de hash), no la *feature* de audit.
**Se queda en `/internal`**; el satélite audit lo **compone**, exactamente como hace
crypto. La migración `create_worm_ledger_table` también se queda en core: la usan dos
satélites, así que darle dueño a uno rompería al otro.

## 2.8 `billing.requires: ["quotas"]` — el acoplamiento que no se ve

El manifiesto de billing declara `"requires": ["quotas"]`, y `configure.ts:93-96` explica
que `resolveMigrationStubs` deduplica si el bundle `quotas` y el `requires` de billing
piden la misma tabla. **Hoy `quotas` es un bundle de core; mañana es un paquete.**

El eje `requires` necesita el mismo tratamiento que `OFFICIAL_SATELLITE_ALIASES` recibió
en el eje `--with`: resolver un nombre corto contra un paquete externo. Si no,
`configure --with=@adonisjs-lasagna/billing` o falla o **publica en silencio sin la tabla
de planes**, que es el peor de los dos.

**Acción**: en la tanda B, junto a la extracción de quotas, extender la resolución de
`requires` a paquetes externos y añadir una spec que instale billing **sin** quotas y
verifique el mensaje accionable.

## 2.9 La frontera delicada: quotas vs rate limiting

`QuotaService` lo consumen `enforce_quota_middleware`, `enforce_rate_limit_middleware` y
`rate_limit_middleware`. **El límite de tasa protege la ruta de enrutado y es núcleo; la
cuota ligada a plan no lo es.** Separar `services/rate_limiter.ts` (se queda) de la
contabilidad de plan (se va) **antes** de mover nada. Único punto donde la línea no está
trazada por el código; por eso quotas va en la segunda tanda.

Ojo con F4: la matriz ya fija *"Rate limiting → fail-closed (503), con `failOpen` opt-in
por surface"* y *"Quota notification dedupe → fail-open"*. **Son políticas distintas para
las dos mitades que estamos separando**, lo que confirma que la frontera es real.

## 2.10 Riesgo estructural

`CapabilityRegistry` (`provide`/`consume`, `CAPABILITY_CONTRACT_VERSION = 1`, puerta
`TRUSTED_SATELLITES`) está diseñado y guardado, pero
[sdk/capabilities.ts](packages/core/src/sdk/capabilities.ts) declara `LasagnaCapabilities`
**vacío y sin un solo usuario de primera parte**. Sería su primer ejercicio real.
**Mitigación**: audit en la tercera tanda, tras validar el molde dos veces.

## 2.11 Las etiquetas de estabilidad NO cambian

El README ya etiqueta **experimental** tanto los satélites empaquetados (`0.1.0`) como
*"the opt-in in-core features (quotas, webhooks, metrics, audit logs, branding, feature
flags, impersonation)"*. **La extracción es neutra en estabilidad**: nada se degrada ni se
promociona, así que `check-stability-versions` y `check-satellite-graduation` no deberían
pelear. El que sí pelea es `check-readme-counts` (cuenta literales `zero…ten`).

---

# Parte 3 — El approach

Contratos primero; los satélites importarán el contrato, no la librería. Y **la puerta de
superficie antes que los contratos**, para que las olas siguientes se verifiquen de verdad.

## 3.1 Forma del contrato

```
src/contracts/<x>.ts          interfaz propia, CERO imports de terceros
src/adapters/<x>_<lib>.ts     adaptador: ÚNICO fichero que importa la lib,
                              con import() perezoso + .catch(() => null)
```

Degradación por dominio (**F4**: cada fila entra en la matriz de `architecture.md`):

| Contrato | Sin la peer | Política | Justificación |
|---|---|---|---|
| `TenantTracer` | no-op | fail-open | Es lo que hoy da OTel sin provider; ahora explícito. Perder una traza no daña datos. |
| `TenantCache` | L1 en memoria, sin L2 ni bus | fail-open **con aviso en boot** | Un pod sigue correcto; multi-pod sin bus sirve datos rancios → hay que anunciarlo. |
| `TenantBreaker` | los `markers` ya existentes | fail-open | La vía de fast-fail ya es independiente; la protección se conserva. |
| `TenantQueue` | **falla en claro al primer `dispatch()`** | **fail-closed** | Perder jobs en silencio es peor que no arrancar. Mensaje con el `npm i`. |
| *(audit ausente)* | §2.6, tres capas | **fail-open, nunca silencioso** | Un bypass legítimo no se rompe por falta de auditoría; la ausencia se anuncia alto. |

## 3.2 Firmas

```ts
// src/contracts/tracing.ts — cero imports
export interface SpanRef { readonly traceId: string; readonly spanId: string }
export interface SpanLike {
  setAttribute(k: string, v: string | number | boolean): void
  addEvent(n: string, a?: Record<string, string | number | boolean>): void
  recordException(err: Error): void
  setStatus(s: { ok: boolean; message?: string }): void
  addLink(ref: SpanRef): void
  end(): void
}
export interface TenantTracer {
  withSpan<T>(n: string, a: Record<string, string|number|boolean>, fn: (s: SpanLike) => Promise<T>): Promise<T>
  setTenant(tenantId: string): void
  addEventOnActive(n: string, a?: Record<string, string|number|boolean>): void
}

// src/contracts/breaker.ts
export interface BreakerStats { failures: number; successes: number; fallbacks: number }
export interface TenantBreaker {
  fire(): Promise<void>
  open(): void; close(): void; shutdown(): void
  readonly opened: boolean; readonly halfOpen: boolean
  readonly stats: BreakerStats
  on(ev: 'open' | 'close' | 'halfOpen', h: () => void): void
}

// src/contracts/cache.ts
export interface TenantCache {
  getOrSet<T>(o: { key: string; factory: () => T | Promise<T>; ttl?: number }): Promise<T>
  get<T>(key: string): Promise<T | undefined>
  set(o: { key: string; value: unknown; ttl?: number }): Promise<void>
  delete(key: string): Promise<void>
  namespace(prefix: string): TenantCache
}

// src/contracts/queue.ts
export interface JobDispatchOptions { attempts?: number; delay?: number; jobId?: string; backoff?: … }
export interface TenantQueue {
  add(name: string, payload: Record<string, unknown>, opts?: JobDispatchOptions): Promise<void>
  getJobCounts(): Promise<Record<string, number>>
  close(): Promise<void>
}
export interface TenantWorkerOptions { concurrency: number; prefix: string; /* … */ }
```

Cada contrato declara su `CONTRACT_VERSION` (**F3**) y entra en `check-extension-contracts`.

`package.json` final de core:

```json
"dependencies": {},
"peerDependencies": { "…": "…", "luxon": "^3.4.4",
  "@opentelemetry/api": "^1.9.0", "bentocache": "^1.0.0",
  "bullmq": "^5.0.0", "opossum": "^9.0.0" },
"peerDependenciesMeta": {
  "@opentelemetry/api": { "optional": true }, "bentocache": { "optional": true },
  "bullmq": { "optional": true }, "opossum": { "optional": true } }
```

`luxon` **obligatoria** por §1.6.

## 3.3 Receta de extracción — las 13 casillas por paquete

| # | Casilla | Guarda |
|---|---|---|
| 1 | `package.json`: `deps: {}`, peer a core, `exports` `.`/`./provider`/`./commands` | molde `crypto`, `reporting` |
| 2 | Manifiesto `lasagnaSatellite`: `name`, `satelliteApi`, `pluginApiVersion`, `aliases`, `migrations`, **`migrationAliases`**, `minMergedCoverage`, `requires` | `sdk/manifest.ts` |
| 3 | Provider que implementa `ProviderInstaller` | `check-provider-lifecycle` |
| 4 | Config por `declare module` + `define<X>Config` + `MultitenancyConfigWith<X>` | `check-satellite-config-wiring` |
| 5 | Migraciones movidas + `migrationAliases` | `check-satellite-migrations`, `check-migration-order` |
| 6 | Árbol de tests (`npm run scaffold:tests`) + `<pkg>_guarantee_tree.spec.ts` | `satellite-test-kit` |
| 7 | `build:<x>` + cadena `build:all` en el [package.json](package.json) raíz | CI |
| 8 | Lockfile: `npm install --package-lock-only --legacy-peer-deps` | `check-lockfile-workspaces` |
| 9 | Entrada en `publish.yml` | `check-publish-coverage` |
| 10 | `docs/reference/stability.md` (+ *Was → Now*), página en `docs/guides/satellites/`, `docs/redirects.json` | `check-stability-versions`, `check-doc-paths` |
| 11 | `configure.ts`: fuera de `SATELLITE_BUNDLES`, dentro de `OFFICIAL_SATELLITE_ALIASES` | precedente billing/sso |
| 12 | **`api-extractor.<entry>.json` + golden por subpath exportado** | §1.5 + meta-guarda de la ola 1 |
| 13 | **Guards migrados** a `packages/<x>/src/isthmus/` con allowlist, y borrados de `ISTHMUS_REGISTRY` | §2.5, molde `ai`/`crypto` |

**Casillas de una sola vez, fáciles de olvidar:**

- [packages/core/stryker.conf.json](packages/core/stryker.conf.json) muta
  `src/services/quota_service.ts`, que se va. **Si no le sigue, el mutation testing apunta
  a un fichero inexistente y pasa vacío en verde.**
- `docs/architecture.md:441-442` (la frase "ship in core rather than as satellites") y el
  conteo de surfaces con `CONTRACT_VERSION`.
- **Filas nuevas en la matriz de políticas** (§3.1) y en el **registro de decisiones**:
  *"2026-08 · Core no lleva dependencias de runtime · Doble copia de un paquete singleton
  (OTel) pierde telemetría en silencio; luxon ya la exige lucid · Reversibilidad: Soft"* y
  *"2026-08 · Las ocho features in-core pasan a satélites · La doc ya las llamaba
  satélites; el código no lo era · Reversibilidad: Hard"*.
- `packages/admin` (`private: true`, sin `dependencies`) ya peer-declara
  `@adonisjs-lasagna/sso`: **ése es el molde** para que peer-declare los ocho, con su
  degradación de superficie REST cuando falten.
- `examples/api` y `apps/rental` deben instalar los ocho o el e2e pierde cobertura.
  **Gotcha conocido**: los tiers de integración/caos de AI **borran tablas del backoffice
  de la BD demo compartida**; tras cualquier churn de tablas hay que re-ejecutar
  `backoffice:setup` o todo responde 503.

## 3.4 Seams de reenganche (todos ya existen)

| Necesidad | Seam |
|---|---|
| Ciclo de vida | `ProviderInstaller` |
| Config tipada sin ensuciar el tipo de core | `SatelliteConfigRegistry` (`declare module`) |
| Dependencia blanda entre satélites | `CapabilityRegistry.provide/consume` + `LasagnaCapabilities` |
| Guards propios | `createGuardAudit` + `ISTHMUS_BUDGETS` en `/sdk` |
| Familias en el scrape Prometheus | [`health/satellite_metrics.ts`](packages/core/src/health/satellite_metrics.ts) |
| Check de doctor propio | registro explícito en `DoctorService` |
| Middleware propio | `TenantMiddlewareRegistry` |
| Transformadores / estrategias / destinos | `WebhookTransformerRegistry`, `EvaluationStrategyRegistry`, `AuditLogDestinationRegistry` |
| Primitivo WORM compartido | `WormLedgerWriter` en `/internal` — **se queda** (§2.7) |

---

# Parte 4 — Plan por olas

Cadencia por ítem: suite unitaria + `npm run gate -- <pkg>` + `npm run check`.
Por ola: `build:all && typecheck` + `lint` + `check-docs-code` + goldens.
**Panel adversarial de 5 lentes antes de CADA commit** (contar `result` contra `started`:
un panel con agentes muertos no es una puerta pasada).

## Ola 0 — `luxon` a peer *(sin cambio de código)*
Fuera de `dependencies`, `peerDependencies: { "luxon": "^3.4.4" }`, lockfile regenerado,
§1.6 como comentario junto a la declaración. **Rollback: una línea.**

## Ola 1 — Cerrar la puerta de superficie pública · cierra D4
**Va primero: sin ella, las olas 2-5 no tienen verificación real.**
1. `api-extractor.<entry>.json` + golden para los subpaths que exportan símbolos,
   empezando por **`/services`**.
2. **Meta-guarda `check-api-entry-coverage.mjs`**: cruza las claves de `exports` con los
   `api-extractor*.json` y **falla** si falta uno. Ships `--self-test`.
3. Al entrar `/services`, **la fuga de bentocache se hace visible** y queda como línea base.

> El golden de `/services` **encogerá drásticamente en la ola 5** cuando salgan los ocho
> satélites. Eso no es trabajo desperdiciado: **ese diff ES la prueba de la extracción**.

## Ola 2 — Contrato de trazas (OTel) · cierra D2
1. **RED primero**: spec con un `TracerProvider` real que afirme que un span de
   `TelemetryService` **llega al exportador**. Los devDeps `@opentelemetry/sdk-trace-base`
   y `context-async-hooks` ya están en el raíz. Hoy no existe.
2. `contracts/tracing.ts` + `adapters/tracing_otel.ts`; `telemetry_service.ts` delega;
   `resilience_service.ts:78` consume.
**Migrar**: `packages/ai` (`ai_chat_controller`, `stream_extension`, `routes`).

## Ola 3 — Contrato de breaker (opossum)
`contracts/breaker.ts` + `adapters/breaker_opossum.ts`; `getCircuit()` devuelve
`TenantBreaker`. Los `markers` y `#openRejection()` quedan **tal cual**.
**Migrar**: `ai` (4), `websockets`, `apps/rental`, `examples/api` (6).
**Red de seguridad**: `hardening/circuit_breaker*.spec.ts` y `satellite_db_down.spec.ts`
deben pasar **sin tocarse**.

## Ola 4 — Cache y cola · cierra D3, deja `dependencies: {}`
1. `contracts/cache.ts` + `adapters/cache_bentocache.ts`.
2. `contracts/queue.ts` + `adapters/queue_bullmq.ts`.
3. `dependencies: {}` + `peerDependenciesMeta`.
4. **Guarda `no_runtime_dependencies.spec.ts`** con test-control anti-inerte **y mutation
   test** (una guarda de una sesión anterior sólo pasó el suyo a la segunda).
5. **Extender `check-peer-ranges.mjs`** a las cuatro peers opcionales: ya deriva
   optional-vs-required del barrel y trae `--self-test`. Reutilizar, no duplicar.
**Migrar**: `ai/gateway/idempotency`, `reporting_dashboard_controller`, `sso_service`
(cache); `admin`, `ai/ingestion_queue`, `backup/clone_tenant`, `report_extension` (cola).

## Ola 5 — Extracción de satélites, cuatro tandas

**Tanda A — `metrics`, `feature-flags`, `branding`.** Los más contenidos. Validan las 13
casillas, incluida por primera vez la migración de guards (branding 4, metrics 1). Se
llevan `metric_recorded`, `metrics_flushed`, `rollup.ts`, `metricsFreshnessCheck`,
5 modelos, 6 comandos, 5 migraciones. `guard.metrics_endpoint` **se queda** (§2.5).

**Tanda B — `webhooks`, `quotas`.** Primero separar `rate_limiter.ts` (§2.9) como ítem
propio. Mueve `plans` al registro de config de satélite. **Resolver `billing.requires`
contra paquetes externos (§2.8)** + spec de billing sin quotas. Se lleva
`guard.webhook_url`, `quota_tracked`, `tenant_quota_exceeded`, `enforce_quota_middleware`,
`services/quota/`, `tenant_plan` **y la config de stryker**.
[check-quota-key-tenant-scoped.mjs](scripts/check-quota-key-tenant-scoped.mjs): **reapuntar,
no borrar**.

**Tanda C — `audit`.** **Aviso primero (§2.6)**: `audit.sink_unavailable`, distinción en el
catch, aviso en boot, `audit_availability_check`. Después: `audit` **provee** `audit:log`;
`scope_bypass_audit.ts:74-76` e `impersonation_service.ts:56-61` la **consumen**. Se lleva
`audit.scope_bypass` y la migración `widen_tenant_audit_logs_actor_id_to_text`.
**`WormLedgerWriter` y `create_worm_ledger_table` se quedan en core (§2.7).**

**Tanda D — `impersonation`, `compliance`.** Dependen de audit. `impersonation` no tiene
migración y ya está aparejado con audit en
[audit_wiring.ts:14-25](packages/core/src/providers/installers/audit_wiring.ts#L14-L25);
`tenant_anonymized` se va con compliance. Migrar la superficie de
`packages/admin/src/admin_controller.ts` (`:231`, `:261`, `:274`).

---

# Parte 5 — Puertas que se disparan

Una superficie pública nueva dispara **cinco** guardas a la vez, incluida una spec
`commands_documented` de la suite de **core**. Presupuestarlo por tanda.

De [scripts/check.mjs](scripts/check.mjs): `check-lockfile-workspaces` · `check-stub-render` ·
`check-migration-order` · `check-doc-paths` · `check-stability-versions` ·
`check-readme-links` · **`check-readme-counts`** · `check-satellite-graduation` ·
`check-extension-contracts` · `check-backoffice-isolation` · `check-no-hardcoded-backoffice` ·
`check-quota-key-tenant-scoped` · `check-abi-boot-assertion` · `check-plugin-permissions` ·
`check-provider-lifecycle` · `check-satellite-config-wiring` · **`check-peer-ranges`** ·
`check-publish-coverage` · `check-satellite-migrations` · `check-typecheck-covers-tests` ·
**`check-isthmus`** · **`check-no-silent-catch`**.

Fuera: `check-docs-code.mjs` (necesita `build:all`; **descarta TS2654**),
`check-api-report.mjs` y `npm run lint` (ambos con `--max-old-space-size=6144`), `knip:deps`.

**Puertas NUEVAS** (cada una con `--self-test`/test-control **y** mutation test):
`check-api-entry-coverage.mjs` (ola 1) · `no_runtime_dependencies.spec.ts` (ola 4) ·
spec de conteo de guards 23→23 (ola 5) · spec de reconciliación de migraciones por
satélite (ola 5) · spec de `billing` sin `quotas` (tanda B).

## Cobertura: umbrales por paquete desde el día 1, y un invariante que no se puede trampear

Re-baselinar core tras cada tanda es correcto en filosofía y doloroso en operación, y peor:
**invita a bajar un umbral cuando el código sólo se ha movido de sitio.** El mecanismo
mejor ya existe en el repo y sólo hay que aplicarlo con disciplina.

**El fenómeno real, que es contraintuitivo.** Los tests viajan con el código: al extraer
quotas, sus specs se van a `packages/quotas/tests/`. El riesgo no es "faltan tests", es que
**se marcha el código mejor cubierto**. `quota_service.ts` es uno de los dos ficheros que
[stryker.conf.json](packages/core/stryker.conf.json) muta, o sea de lo más probado de core:
al salir, **la media de lo que queda puede bajar sin que nada haya empeorado**. Ése es
exactamente el momento en que alguien baja el suelo "para que pase", y estaría enterrando
una regresión real bajo una que no lo es.

**Tres niveles, cada uno con su papel:**

| Nivel | Hoy | Política durante el plan |
|---|---|---|
| **Agregado** ([coverage-gate.mjs](scripts/coverage-gate.mjs) sobre el lcov fusionado, `81/78/78` desde el entorno en `ci.yml`) | existe | **Es el invariante que no se puede trampear y NUNCA baja.** Mover código entre paquetes no cambia el total fusionado: si el agregado cae, se han perdido tests, no movido. |
| **Por paquete** (`minMergedCoverage` en el manifiesto) | **todos los satélites lo declaran**; `ai` 60/60/60, `sso` 98/73/97 | Cada paquete nuevo arranca con su suelo **medido** en su primer run verde, no aspiracional. `ai` en 60 es el precedente de "paquete nuevo empieza bajo y sube". |
| **Unitario de core** (`.c8rc.json`, `67/86/75/67`) | existe | Sube o se queda. **Nunca baja para que pase una tanda.** |

**Casilla que falta y este plan añade**: **core es el único paquete sin
`minMergedCoverage`** (verificado: `null`). Mientras core encoge un 20-25 %, lo único que
lo sujeta es el agregado y el suelo unitario. Darle su propio `minMergedCoverage`, como
tienen los nueve satélites, cierra el hueco y hace la política uniforme.

**Regla operativa, en una línea**: si el agregado se mantiene y cada paquete cumple su
propio suelo, la tanda es correcta **aunque el porcentaje de core se mueva**. Si el
agregado baja, la tanda está mal — y la respuesta nunca es tocar un umbral.

**Gotchas del entorno**: los scans de `check` leen LÍNEAS, correrlos DESPUÉS del
formateador; `git commit -m @'…'@` en PowerShell no commitea (usar `-F fichero`);
`git add -p` es interactivo aquí; el golden de api-extractor es la única puerta que caza
un docblock huérfano; correr las suites de core y de los satélites en comandos separados.

---

# Parte 6 — Riesgos y reversión

| # | Riesgo | Prob. | Impacto | Mitigación |
|---|---|---|---|---|
| R1 | **Un bypass cross-tenant deja de auditarse en silencio** | alta si no se aborda | **crítico** | §2.6: tres capas + revisitar el allowlist de `no_silent_catch` |
| R2 | **Un guard de Isthmus desaparece de ambos registros** | media | **alto** | §2.5: spec de conteo 23→23; `check-isthmus` verde en los dos lados |
| R3 | **`billing.requires:["quotas"]` publica sin la tabla de planes** | media | **alto** | §2.8: resolver `requires` contra externos + spec de billing sin quotas |
| R4 | Mover `WormLedgerWriter` acopla crypto→audit | — | alto | §2.7: **se queda en core**. Decidido. |
| R5 | Frontera quotas/rate-limit mal trazada | media | alto | §2.9: separar `rate_limiter.ts` como ítem previo |
| R6 | `CapabilityRegistry` sin rodaje de primera parte | media | alto | Audit en la tanda C |
| R7 | Host que ya corrió migraciones las re-ejecuta | baja | alto | §2.4 + spec por satélite |
| R8 | **Se marcha el código mejor cubierto y alguien baja un umbral "para que pase"** | alta | medio | Parte 5: el **agregado** es el invariante y nunca baja; suelo medido por paquete; core estrena su `minMergedCoverage` |
| R9 | Stryker apunta a un fichero movido y pasa vacío | media | medio | §3.3 |
| R10 | BD demo compartida sin tablas tras el churn → 503 en e2e | alta | bajo | Re-ejecutar `backoffice:setup` tras cada tanda |
| R11 | Conflicto con la ronda 9 del satélite AI | media | medio | Rama propia |

**Reversión**: cada ola es un commit revertible. Olas 0-4 no mueven ficheros entre
paquetes y revierten limpio; la ola 5 sí (`git revert` del rango +
`npm install --package-lock-only`). **Por F1, ningún punto del plan escribe ni borra datos
de tenant**: las migraciones se reubican, no se re-ejecutan.

---

# Parte 7 — Verificación

```bash
# por ítem
npm run test -- --files <spec>
npm run gate -- core
npm run check                     # DESPUÉS del formateador

# por ola
npm run build:all && npm run typecheck
NODE_OPTIONS=--max-old-space-size=6144 npm run lint
node scripts/check-docs-code.mjs
node --max-old-space-size=6144 scripts/check-api-report.mjs
npm run knip:deps

# extremo a extremo
npm run test:integration
cd examples/api && npx tsx ace.ts backoffice:setup && npx tsx ace.ts test e2e
npm run test:fault
```

## Las seis pruebas que deciden el éxito

1. **Arranque desnudo** (ola 4): core **sin** las cuatro peers opcionales debe bootear,
   enrutar tenants y degradar según §3.1 — no `ERR_MODULE_NOT_FOUND`. En fault-injection.
2. **Span que llega al exportador** (D2, ola 2). **RED antes del arreglo.**
3. **Cobertura de entradas públicas** (D4, ola 1): `--self-test` verde y un subpath sin
   config debe **fallar** la puerta.
4. **Bypass sin audit sigue siendo visible** (R1, tanda C): con audit desinstalado, un
   `unscoped()` produce `audit.sink_unavailable` y `tenant:doctor` en amarillo.
   **Nunca silencio.**
5. **23 guards antes = 23 después** (R2), repartidos entre core y satélites.
6. **Reconciliación de migraciones** (R7): host con las migraciones aplicadas → instalar el
   satélite → `configure` no re-publica y `migration:run` es no-op.

## Definición de "hecho"

- `packages/core/package.json` con `dependencies: {}`, guarda y mutation test.
- Ningún tipo de tercero en **ningún** golden, y todo subpath exportado tiene uno.
- Los 8 satélites en `packages/`, con las 13 casillas cubiertas.
- Los 23 guards siguen existiendo, con conteo verificado por spec.
- El **agregado de cobertura** igual o mejor que al empezar, cada paquete sobre su propio
  suelo, y **ningún umbral bajado en todo el plan**.
- **Los ocho satélites se extrajeron usando sólo seams públicas.** Cualquier seam que
  hubiera que ampliar o inventar por el camino queda anotada: es exactamente lo que le
  faltaba a la plataforma para que un tercero construyera lo mismo.
- `docs/architecture.md` actualizado: la frase de `:441-442`, la matriz de políticas con
  sus filas nuevas, y **dos entradas nuevas en el registro de decisiones**.
- `docs/guides/satellites/index.md` describe lo que el código hace.
- Las seis pruebas en verde y `test:fault` sin regresión.

---

# No-objetivos (lo que se queda en core, explícitamente)

Enrutado y resolución de tenant, los tres modelos base y sus adapters, drivers de
aislamiento, `ConnectionLru`, `rate_limiter.ts`, el kernel del Isthmus con sus 16 guards de
núcleo (incluido `guard.metrics_endpoint`), `safe_fetch`, primitivas de sobre,
`readSecret`/`writeSecret`, **`WormLedgerWriter` y su migración**, `HealthService`,
`DoctorService` y sus checks de núcleo, `ResilienceService`, `CircuitBreakerService`,
`TenantQueueService`, el SDK de satélites y `/internal`.

**Tampoco se toca**: la numeración publicada (nada está publicado), las etiquetas de
estabilidad (§2.11), el comportamiento observable de ningún endpoint, la capa en la que
vive cualquier dato (**F1**), ni el trabajo en vuelo del satélite AI.
