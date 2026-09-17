# Informe: Cross-tenant analytics en el admin y los límites del modelo de tres planos

**Proyecto**: Lasagna / sol
**Autor**: Arquitectura
**Clasificación**: Decisión arquitectónica, requiere aprobación antes de wave 2

> **Adjudicated.** See `design/sol-build/REVIEW-2026-09-16-cross-tenant.md` sections C.1 to C.6.
>
> This document was validated claim by claim on 2026-09-16 and it is not a live proposal. Ninety-seven
> of its claims were given a verdict; eighteen of those verdicts carry a refutation in whole or in part,
> and seven describe a design that had already changed before the report was read. Its central claim was
> confirmed and sharpened: the design had no legitimate way for a platform operator to read across
> tenants and no identity for whoever does, and on a host with the default row-level backstop no
> spelling read more than one tenant at all.
>
> Of the five numbered solutions in its conclusion, two are refuted with evidence, the fourth plane and
> the three query scopes; one is adopted in corrected form, the platform session, as `08-scope.md`'s
> SCP-05 with an engine route as `06-isolation.md`'s ISO-13; one was already decided on 2026-09-15, the
> row-level backstop by default, and was incomplete rather than wrong, since it had no door and no owner
> rule; and one already exists, the analytics satellite, which is the old tree's
> `@adonisjs-lasagna/reporting`.
>
> **Do not implement sections 2.3, 3.2, 3.3, 3.6 or appendix B as written.** Section 2.3's
> `Model.query({ scope })` was compiled against the real Lucid `BaseModel` and reopens every unscoped
> spelling ISO-02 removes. Section 3.6 names SCP-04, ISO-12 and ISO-13, and all three are live
> invariants in this repository with other meanings. Appendix B's stored `freshness` column goes stale
> with no write to say so. The classification line above, that this document requires approval before
> wave 2, is what it said when it was written; the approval happened, and the record this block names is
> its answer.

---

## Resumen ejecutivo

Dos problemas, una raíz común.

**Problema 1**: El diseño no tiene una forma legítima para que un operador de plataforma vea datos cross-tenant. Tiene dos escapes (`unscoped`, `acrossTenants`) que funcionan pero son anónimos, one-off, y sin identidad de actor. Esto hace que el admin se sienta como un hack aunque no lo sea, y hace que el diseño "pelee" con un caso de uso que es legítimo y común.

**Problema 2**: El modelo de tres planos (tenant / backoffice / central) es correcto como decomposición física, pero la implementación confunde tres cosas distintas: el plano físico, la posición de herencia, y el alcance de query. Esa confusión produce cuatro problemas concretos, uno de los cuales (Finding 1 del audit) es un P1.

**Raíz común**: El diseño no tiene un concepto de **identidad de operador**. Sin él, todo acceso cross-tenant es un escape. Con él, el acceso cross-tenant es una operación de primera clase con atribución, capabilities y horizonte.

**Recomendación principal**: Introducir `PlatformScope` como cuarto modo de scope, un satellite de analytics que materializa agregados en tablas compartidas, y separar en el vocabulario el plano físico (dónde vive el dato) del alcance lógico (cómo lo leo). Esto resuelve ambos problemas con un solo cambio conceptual, no con parches.

**Coste**: una wave adicional (o extensión de wave 3 y 10), tres decisiones que tomar antes de wave 2, y un rediseño parcial del vocabulario de planos que toca ISO-01 a ISO-03.

**Riesgo de no actuar**: el admin migra en wave 11 contra una API que no le sirve, y el plano backoffice sigue siendo débil en todos los drivers excepto `rowscope-pg` con RLS explícito. Los dos problemas se agravan mutuamente: el admin quiere leer cross-tenant, y el plano backoffice es donde vive el dato que quiere leer.

---

## Parte 1: El problema de cross-tenant analytics

### 1.1 El caso de uso, sin ambigüedad

Un operador de plataforma necesita ver:

- **Dashboard agregado**: "¿cuántos tenants activos tengo? ¿cuál es el MRR? ¿cuántos suspendidos esta semana?"
- **Comparación cross-tenant**: "¿cómo se comparan los 10 tenants más grandes por uso?"
- **Deep-dive por tenant**: "el tenant X reportó un problema, muéstrame sus últimas 50 acciones."
- **Análisis de incidente**: "el tenant Y experimentó latencia, ¿qué tenants más se vieron afectados?"
- **Compliance**: "¿qué tenants tienen datos en la jurisdicción Z? ¿cuándo fue el último borrado?"

Cada uno de estos casos tiene un requisito distinto:

| Caso | Cardinalidad | Latencia aceptable | Frecuencia |
|---|---|---|---|
| Dashboard | N tenants, agregado | 1-5 segundos | Cada carga de página |
| Comparación | 3-20 tenants, agregado | 100ms-1s | Bajo demanda |
| Deep-dive | 1 tenant, datos crudos | 100ms-1s | Por ticket de soporte |
| Incidente | 50-500 tenants, agregado | 5-30 segundos | Raro |
| Compliance | N tenants, filtrado | 1-10 segundos | Auditoría |

**Ninguno de estos requiere sub-100ms sobre el dato crudo.** Todos requieren N > 1. Y todos son legítimos.

### 1.2 Por qué el diseño actual no los cubre

El diseño tiene tres planos y dos escapes:

**Planos**:
- `TenantBaseModel`: dato aislado por schema.
- `BackofficeBaseModel`: dato compartido entre tenants.
- `CentralBaseModel`: dato de plataforma sin tenant.

**Escapes**:
- `unscoped(fn, { reason })`: cruza tenants, one-off, auditado, contado.
- `acrossTenants(reason)`: lee el backoffice sin filtro de tenant, contado.

**Lo que falta**: una forma de decir "yo, el operador, con estas capabilities, en esta sesión, por esta razón, viendo estos datos".

Los escapes existentes son **anónimos**. Cada llamada a `unscoped` es independiente. No hay sesión. No hay identidad. No hay capabilities. No hay horizonte.

Consecuencias:

1. **El audit no puede agrupar accesos relacionados.** Cada `unscoped` es una línea. Un dashboard que lee 100 tenants produce 100 líneas sin correlación.
2. **El principio de menor privilegio no se puede aplicar.** Cualquier código con acceso a `unscoped` puede leer cualquier cosa. No hay distinción entre "operador de soporte que ve tickets" y "operador financiero que ve MRR".
3. **No hay rendición de cuentas.** "¿Quién vio los datos del tenant X?" no tiene respuesta. Solo "se hizo un unscoped".
4. **El admin tiene que reinventar todo esto encima.** O peor, no lo hace y vive con accesos anónimos.

**El gap es de identidad, no de aislamiento.** El aislamiento está bien. Lo que falta es cómo se atribuye y se limita el acceso legítimo cross-tenant.

### 1.3 La solución: `PlatformScope`

Introducir un cuarto modo de scope, junto a `ActiveTenantScope`:

```ts
export type PlatformScope = {
  readonly kind: 'platform'
  readonly operator: OperatorId
  readonly capabilities: readonly PlatformCapability[]
  readonly reason: PlatformAccessReason
  readonly horizon: Timestamp
  readonly sessionId: SessionId
}
```

Se minta con:

```ts
tenancy.runAsPlatform(
  operator,
  { capabilities, reason },
  fn
)
```

**Diferencias con `unscoped`**:

| Aspecto | `unscoped` | `PlatformScope` |
|---|---|---|
| Duración | One-off | Sesión con horizonte |
| Identidad | Anónima | `OperatorId` |
| Capabilities | Ninguna | Lista cerrada |
| Correlación | Ninguna | `sessionId` agrupa todo |
| Audit | Una línea por bypass | Entrada + queries + salida |
| Revocable | No | Sí, cerrando la sesión |

**Diferencias con `tenancy.run(tenant)`**:

| Aspecto | `tenancy.run(tenant)` | `PlatformScope` |
|---|---|---|
| Alcance | Un tenant | Cross-tenant |
| Atribución | El tenant | El operador |
| Capabilities | Ninguna | Lista cerrada |
| Uso típico | Request de tenant | Admin de plataforma |

**Diferencias con impersonation**:

Impersonation es "actúa como el tenant". `PlatformScope` es "actúa como operador sobre tenants". Son ortogonales y se necesitan ambas.

### 1.4 El vocabulario de capabilities

Un vocabulario cerrado, abierto hacia fuera:

```ts
export const PLATFORM_CAPABILITIES = [
  'analytics:read',
  'analytics:compare',
  'tenant:list',
  'tenant:read',
  'tenant:support',
  'tenant:financial',
  'tenant:pii',
  'tenant:impersonate',
  'audit:read',
  'audit:cross-tenant',
] as const

export type PlatformCapability =
  | (typeof PLATFORM_CAPABILITIES)[number]
  | (string & {})
```

Cada capability tiene un significado concreto:

| Capability | Permite |
|---|---|
| `analytics:read` | Leer agregados del satellite de analytics |
| `analytics:compare` | Comparar agregados de N tenants |
| `tenant:list` | Listar tenants (sin ver datos) |
| `tenant:read` | Ver metadata del tenant (nombre, estado, plan) |
| `tenant:support` | Ver datos del tenant en modo soporte |
| `tenant:financial` | Ver datos financieros del tenant |
| `tenant:pii` | Ver PII del tenant |
| `tenant:impersonate` | Iniciar impersonation |
| `audit:read` | Leer audit chain del propio tenant |
| `audit:cross-tenant` | Leer audit chain de cualquier tenant |

**Regla**: cada capability tiene un dueño, una razón de existir, y una falsificación. Si no puedes escribir las tres, no es una capability.

### 1.5 El satellite de analytics

`PlatformScope` te da el **cómo**. El satellite te da el **dónde**.

**Por qué un satellite y no parte del kernel**:

Aplicando el membership test de `02-boundary.md`:

- **T1 (correctness floor)**: NO. Un agregado mal calculado no rompe el aislamiento entre tenants.
- **T2 (shared vocabulary)**: SÍ. El admin y el satellite deben estar de acuerdo en el shape del agregado.
- **T3 (kernel consumption)**: NO. El kernel no lee agregados.

**Verdict**: satellite, con un contrato en el kernel (`AnalyticsReadContract`), igual que metering.

**Qué hace**:

1. Consume eventos de tenant lifecycle, metering, audit.
2. Materializa agregados en el plano central (o en un schema `analytics.*`).
3. Expone una API de queries para el admin.
4. Tiene sus propios guards, sus propios doctor checks, sus propias migraciones.

**Qué NO hace**:

1. No lee datos crudos de tenants. Solo eventos.
2. No escribe en schemas de tenants.
3. No bloquea el write path.

**Qué garantiza**:

1. Los agregados son eventualmente consistentes (segundos-minutos).
2. Cada agregado tiene un `asOf` que dice cuándo se calculó.
3. Cada agregado tiene un `freshness` que dice si está stale.
4. Un agregado stale no se sirve como fresco.

### 1.6 Los tres modos del admin

**Modo 1: Dashboard agregado**

```ts
tenancy.runAsPlatform(operator, {
  capabilities: ['analytics:read'],
  reason: 'dashboard-view',
}, async () => {
  return AnalyticsTenantSummary.query()
    .orderBy('revenue', 'desc')
    .limit(100)
})
```

Lee del satellite. O(1). Auditado. Correlado por `sessionId`.

**Modo 2: Deep-dive por tenant**

```ts
tenancy.runAsPlatform(operator, {
  capabilities: ['tenant:read', 'tenant:support'],
  reason: 'support-ticket-12345',
}, async () => {
  return tenancy.runAsOperator(tenantId, operator, async () => {
    return Order.query()  // Lee el schema del tenant
  })
})
```

Entra al schema del tenant con atribución de operador. El aislamiento se respeta. El audit registra "operator X leyó Order for tenant Y".

**Modo 3: Comparación cross-tenant**

```ts
tenancy.runAsPlatform(operator, {
  capabilities: ['analytics:read', 'analytics:compare'],
  reason: 'incident-analysis-2026-09-15',
}, async () => {
  return Promise.all([
    AnalyticsTenantSummary.find(tenantA),
    AnalyticsTenantSummary.find(tenantB),
    AnalyticsTenantSummary.find(tenantC),
  ])
})
```

Lee del agregado. Compara. Auditado.

### 1.7 La integración con el audit chain

Cada sesión de plataforma produce una secuencia de eventos correlacionados:

```json
[
  {
    "seq": 12345,
    "action": "platform.scope.entered",
    "operator": "alice@lasagna.io",
    "capabilities": ["analytics:read"],
    "reason": "dashboard-view",
    "sessionId": "sess_abc123",
    "ts": "2026-09-15T10:00:00Z"
  },
  {
    "seq": 12346,
    "action": "analytics.tenant_summary.read",
    "operator": "alice@lasagna.io",
    "sessionId": "sess_abc123",
    "tenantIds": ["t1", "t2", "t3"],
    "ts": "2026-09-15T10:00:01Z"
  },
  {
    "seq": 12347,
    "action": "platform.scope.exited",
    "operator": "alice@lasagna.io",
    "sessionId": "sess_abc123",
    "durationMs": 1500,
    "ts": "2026-09-15T10:00:01Z"
  }
]
```

El compliance satellite lee esta secuencia. La pregunta "¿quién vio los datos del tenant X?" tiene respuesta: `SELECT * FROM audit WHERE sessionId IN (...) AND tenantIds CONTAINS X`.

### 1.8 Las cinco decisiones que tienes que tomar antes de wave 2

**Decisión 1: ¿Los agregados van en el plano central o en un schema de analytics?**

- **Opción A**: `backoffice.analytics_*` (plano central existente).
- **Opción B**: `analytics.*` (schema separado).

**Recomendación**: B. Razón: retención distinta (los agregados viven más), acceso distinto (el compliance officer no necesita ver `billing_customers`), y separación de concerns.

**Decisión 2: ¿Los agregados son on-write o on-read?**

- **Opción A**: On-write. Cada evento actualiza el agregado.
- **Opción B**: On-read. Cada read computa desde eventos.
- **Opción C**: Híbrido. On-write con ventana de refresh.

**Recomendación**: C. Un job que cada N segundos consolida eventos pendientes. Latencia segundos, no horas.

**Decisión 3: ¿Qué capabilities existen?**

**Recomendación**: empezar con menos. `analytics:read`, `tenant:read`, `tenant:impersonate`, `audit:read`. Las otras cuando aparezca la necesidad.

**Decisión 4: ¿`PlatformScope` reemplaza a `unscoped` o conviven?**

- **Opción A**: Reemplaza. `unscoped` se convierte en `runAsPlatform` con reason.
- **Opción B**: Conviven con propósitos distintos.

**Recomendación**: B. `unscoped` es "sweep legítimo, una vez, sin identidad". `PlatformScope` es "soy un operador, con permisos, en una sesión".

**Decisión 5: ¿El admin vive en `packages/admin` o es un satellite?**

**Recomendación**: `packages/admin` es una app, como `apps/rental`. Consume satellites pero no extiende el kernel.

### 1.9 Impacto en las olas

**Wave 3 (lifecycle)**: añade `SCP-04` (PlatformScope) como extensión de LIF-02.

**Wave 9-10**: añade el satellite de analytics. Ya no son siete, son ocho.

**Wave 11**: `packages/admin` migra con la API nueva.

**Wave nueva entre 9 y 10**: la del satellite de analytics, o dentro de la 9 como un submódulo.

---

## Parte 2: Dónde el modelo de tres planos se rompe

### 2.1 Recapitulación: por qué tres planos

| Plano | Naturaleza | Enforcement | Failure mode |
|---|---|---|---|
| Tenant | Dato de un tenant, aislado | PostgreSQL schema | Query al schema equivocado |
| Backoffice | Dato de un tenant, compartido | Tipo + scan | Query sin filtro de tenant |
| Central | Dato de plataforma, sin tenant | Ninguno | Query desde contexto tenant |

Eso es correcto. Cada plano tiene una naturaleza clara, un enforcement claro, y un failure mode claro.

**Alternativas y por qué son peores**:

- **Un solo plano**: pierdes schema wall, migraciones por tenant, backup por tenant, borrado por tenant.
- **Dos planos (tenant + central)**: colapsa backoffice en central. Central tiene dos naturalezas mezcladas. El tipo no puede distinguirlas.
- **Dos planos (tenant + backoffice)**: "dato de plataforma sin tenant" no tiene casa. Lo metes en backoffice con `tenant_id = null`. Es exactamente la familia R6 que el bundle existe para eliminar.

Así que tres planos es correcto. **Pero el diseño tiene cuatro problemas.**

### 2.2 Problema 1: La frontera backoffice/central es un juicio sin regla

El diseño da ejemplos, no una regla. Cada feature que tiene una parte per-tenant y una parte de plataforma tiene que decidir dos veces.

**Ejemplos del problema**:

| Dato | ¿Backoffice o central? | Por qué |
|---|---|---|
| `TenantPlan` (qué plan tiene cada tenant) | Backoffice | Tiene `tenant_id` |
| `PlanDefinition` (qué planes existen) | Central | No tiene `tenant_id` |
| `TenantMetric` (las métricas de un tenant) | Backoffice | Tiene `tenant_id` |
| `MetricDefinition` (qué métricas existen) | Central | No tiene `tenant_id` |
| Feature flag asignada | Backoffice | Tiene `tenant_id` |
| Feature flag definida | Central | No tiene `tenant_id` |

La regla real es: "si tiene `tenant_id`, backoffice; si no, central". Pero **no se dice en ningún sitio**. Se deduce de los ejemplos.

**Consecuencias**:

1. Un ingeniero nuevo no tiene regla. Adivina.
2. Una tabla con `tenant_id` nullable es ambigua (audit Finding 18).
3. Una tabla con jerarquía de tenants no tiene lugar claro.
4. La distinción es de **tipo**, no de **ubicación física**. Podrían vivir en el mismo schema.

**Impacto**: drift. Nadie revisa una tabla para lo que **no** tiene. Un `tenant_id` olvidado es un bug silencioso.

**Solución propuesta**: escribir la regla en `02-boundary.md`:

> Una tabla vive en el plano central si y solo si no tiene columna `tenant_id` (nullable o no) y su ausencia es por diseño. Una tabla vive en el plano backoffice si y solo si tiene columna `tenant_id` y es per-tenant o per-tenant-opcional. Una tabla con `tenant_id` nullable tiene que declarar la semántica del null: "sin tenant" (central disfrazado) o "todos los tenants" (backoffice con default).

### 2.3 Problema 2: El plano es propiedad del modelo, no de la query

Este es el problema profundo, y es la raíz del Finding 1 del audit.

**El diseño actual**:

- El plano es una propiedad de la **herencia**.
- Una clase extiende `TenantBaseModel` o `BackofficeBaseModel` o `CentralBaseModel`.
- El plano se decide en tiempo de **autoría del modelo**.

**El problema**: la mayoría de los datos no tienen un solo modo de query.

**Ejemplo concreto**:

`TenantMetric` vive en backoffice (para que el dashboard vea todos los tenants). Pero:

- Un tenant también quiere ver **sus** métricas. Es un query filtrado.
- Un operador quiere ver **todas** las métricas. Es un acceso cross-tenant legítimo.
- Un job quiere agregar métricas de un tenant. Es un query filtrado en background.

El modelo actual resuelve esto con:
- `acrossTenants` para el operador.
- `forTenant(scope)` para el tenant.
- `tenancy.run(tenant)` para el job.

Funciona. Pero es **un escape más un filtro**, no un modo.

**Si el plano fuera una propiedad de la query, no del modelo**:

```ts
// El modelo declara dónde vive físicamente el dato
class TenantMetric extends BaseModel {
  static plane = 'backoffice' as const
}

// La query declara qué alcance lógico quiere
TenantMetric.query({ scope: 'own' })      // Solo el tenant activo
TenantMetric.query({ scope: 'specific', tenantId })  // Un tenant concreto
TenantMetric.query({ scope: 'all' })      // Todos (requiere PlatformScope)
```

El adapter verifica que la combinación es legal.

**Ventajas**:
- Separa "dónde vive" de "cómo lo leo".
- El operador no necesita un escape; usa `scope: 'all'` con `PlatformScope`.
- El tenant usa `scope: 'own'` sin escape.
- El job usa `scope: 'specific'` sin escape.

**Desventajas**:
- Es un rediseño, no un fix.
- Requiere cambiar ISO-01 a ISO-03.
- Añade un parámetro a cada query.
- El diseño actual es defendible.

**Recomendación**: **considerar en serio**. El coste de cambiar ISO-01 a ISO-03 en wave 2 es alto, pero el coste de no cambiarlo es que cada query cross-tenant es un escape, incluyendo los legítimos.

### 2.4 Problema 3: El plano se hereda, y en AdonisJS 7 no se puede

**El hecho**: Lucid v7 usa schema classes que `extends BaseModel`. Verificado en audit sección R.

**El conflicto**: una clase no puede extender dos bases.

```ts
// Generado por Lucid v7
export class CustomerSchema extends BaseModel {
  // ...
}

// Lo que sol quiere
export class Customer extends BackofficeBaseModel {
  // ...
}

// Imposible: Customer no puede extender ambos
```

**El audit lo arregla** (Finding 4): el plano se convierte en un `static plane` leído por un adapter. Las tres base classes se mantienen como conveniencias que setean el static. Un mixin es la forma por defecto.

```ts
// Forma 1: base class (para modelos que no usan schema classes)
class Customer extends BackofficeBaseModel {
  // BackofficeBaseModel setea static plane = 'backoffice'
}

// Forma 2: mixin (para modelos que usan schema classes)
class Customer extends compose(CustomerSchema, BackofficePlane) {
  // BackofficePlane setea static plane = 'backoffice'
}
```

**Esto es correcto**. Pero significa que el "modelo de tres base classes" **no sobrevive**. El "modelo de tres planos" sí.

**La distinción que el diseño no hace**:

- **Modelo de tres planos**: una idea. Dónde vive el dato.
- **Modelo de tres base classes**: un mecanismo. Cómo se declara el plano.

El diseño trata las dos como una. No lo son. El plano sobrevive, las base classes no.

### 2.5 Problema 4: Tres planos × cuatro drivers = doce historias de enforcement

**La matriz actual**:

| Driver | Tenant plane | Backoffice plane | Central plane |
|---|---|---|---|
| `schema-pg` | Schema wall | Tipo + scan (débil) | Ninguno |
| `database-pg` | Database wall | Tipo + scan (débil) | Ninguno |
| `rowscope-pg` | Row predicate (débil sin GUC) | Row predicate | Ninguno |
| `sqlite-memory` | Ninguno | Ninguno | Ninguno |

**El problema**: el plano backoffice es débil en **todos** los drivers. Eso es el Finding 1 del audit.

**La solución del audit**: hacer el RLS backstop el default, no opt-in.

| Driver | Tenant plane | Backoffice plane | Central plane |
|---|---|---|---|
| `schema-pg` | Schema wall | Schema + RLS | Ninguno |
| `database-pg` | Database wall | Database + RLS | Ninguno |
| `rowscope-pg` | Row predicate + RLS | Row predicate + RLS | Ninguno |
| `sqlite-memory` | Ninguno | Ninguno | Ninguno |

**Mucho mejor**. Pero el modelo tiene que decirlo explícitamente.

**Lo que falta en el diseño**:

1. Una tabla que diga qué enforcement tiene cada plano en cada driver.
2. Una regla que diga cuándo un plano puede ser débil (nunca en producción).
3. Un gate que verifique que la combinación driver × plano es legal.

### 2.6 El caso que el modelo no cubre: jerarquía de tenants

**El escenario**:

- Agencia → cliente → usuario final.
- Grupos de tenants.
- Tenant relationships.

**El problema**: el diseño asume que un row pertenece a exactamente un tenant.

**Dos opciones**:

**Opción A: Flatten**. Cada sub-tenant es un tenant. Cross-sub-tenant queries son cross-tenant.

- **Ventaja**: el modelo actual funciona.
- **Desventaja**: no puedes ver "todos los sub-tenants de la agencia X" sin un escape.

**Opción B: Nest**. `tenant_id` es el tenant raíz, y el sub-scoping es una columna.

- **Ventaja**: queries jerárquicas naturales.
- **Desventaja**: el plano backoffice tiene que cargar el sub-scoping. Nuevo vocabulario. Nuevo enforcement.

**El diseño no address ninguna.** No es un defecto si no lo necesitas. Es un gap real si lo necesitas.

**Y tú probablemente lo necesitas**, porque el admin que quiere ver analytics cross-tenant también quiere ver jerarquía.

**Recomendación**: decidir **antes de wave 2**. Si está fuera, escribirlo como decisión. Si está dentro, necesita un cuarto plano o un sub-campo.

---

## Parte 3: La arquitectura unificada

### 3.1 Cómo se conectan los dos problemas

Los dos problemas tienen la misma raíz: **el diseño trata el cross-tenant como un escape, no como un modo**.

- Cross-tenant analytics: el admin quiere ver datos cross-tenant. Es un escape (`acrossTenants`).
- Cross-tenant queries en general: cualquier operador quiere ver datos cross-tenant. Es un escape (`unscoped`).

**La solución unificada**: introducir el modo cross-tenant como concepto de primera clase.

- `PlatformScope` para la sesión del operador.
- `scope: 'all'` como alcance de query.
- El satellite de analytics para los agregados.
- El audit chain para la atribución.

### 3.2 La arquitectura target

**Cuatro planos físicos** (era tres):

| Plano | Naturaleza | Enforcement | Uso típico |
|---|---|---|---|
| Tenant | Dato aislado | Schema/DB wall | Órdenes, clientes |
| Backoffice | Dato compartido entre tenants | Schema + RLS | Métricas, feature flags |
| Central | Dato de plataforma | Ninguno | Plan definitions |
| Analytics | Agregados materializados | Schema + RLS | Dashboards |

**Cuatro modos de scope** (era dos):

| Scope | Alcance | Identidad | Uso típico |
|---|---|---|---|
| `ActiveTenantScope` | Un tenant | El tenant | Request de tenant |
| `PlatformScope` | Cross-tenant | El operador | Admin de plataforma |
| `OperatorOnTenantScope` | Un tenant | El operador | Deep-dive de soporte |
| `UnscopedScope` | Cross-tenant | Anónimo | Sweep legítimo |

**Tres alcances de query** (era uno):

| Alcance | Requiere | Uso |
|---|---|---|
| `scope: 'own'` | `ActiveTenantScope` | Query normal del tenant |
| `scope: 'specific'` | `ActiveTenantScope` con `tenantId` | Job para un tenant concreto |
| `scope: 'all'` | `PlatformScope` con `analytics:read` | Admin |

### 3.3 El adapter

Un solo adapter, que verifica la combinación:

```ts
class TenantAdapter {
  modelConstructorClient(model, options) {
    const scope = TenantContextResolver.current()
    const requestedScope = options?.scope ?? 'own'
    const plane = model.plane

    // Verifica que la combinación es legal
    assertCombination(plane, requestedScope, scope)

    // Aplica el enforcement correcto
    if (plane === 'tenant' && requestedScope === 'own') {
      return this.tenantConnection(scope.tenantId)
    }
    if (plane === 'backoffice' && requestedScope === 'own') {
      return this.backofficeConnection({ tenantId: scope.tenantId })
    }
    if (plane === 'backoffice' && requestedScope === 'all') {
      return this.backofficeConnection({ operator: scope.operator })
    }
    // ...
  }
}
```

**`assertCombination` es la clave**:

```ts
const LEGAL_COMBINATIONS: Record<
  Plane,
  Record<RequestedScope, RequiredScopeKind>
> = {
  tenant: {
    own: 'active-tenant',
    specific: 'active-tenant',
    all: 'platform',
  },
  backoffice: {
    own: 'active-tenant',
    specific: 'active-tenant',
    all: 'platform',
  },
  central: {
    own: 'none',
    specific: 'none',
    all: 'none',
  },
  analytics: {
    own: 'active-tenant',
    specific: 'active-tenant',
    all: 'platform',
  },
}
```

Cada combinación es un `Record` sobre un array cerrado. Añadir un plano o un alcance es un error de compilación hasta que se añada la entrada.

### 3.4 El audit chain

Cada modo de scope produce eventos distinguibles:

| Scope | Acción | Firma |
|---|---|---|
| `ActiveTenantScope` | `tenant.scope.entered` | `{ tenantId, entryKind }` |
| `PlatformScope` | `platform.scope.entered` | `{ operator, capabilities, reason }` |
| `OperatorOnTenantScope` | `operator.tenant.entered` | `{ operator, tenantId, reason }` |
| `UnscopedScope` | `unscoped.entered` | `{ reason }` |

Cada query cross-tenant produce un evento correlacionado por `sessionId`.

### 3.5 La migración

**Fase 1 (wave 0b)**: decisión escrita. Confirmar los cuatro planos, los cuatro scopes, los tres alcances.

**Fase 2 (wave 2)**: implementar `PlatformScope`, `OperatorOnTenantScope`, `scope: 'own' | 'specific' | 'all'`, `assertCombination`.

**Fase 3 (wave 3)**: integrar `PlatformScope` con lifecycle. `LIF-02` mint del `PlatformScope`.

**Fase 4 (wave 4)**: integrar con isolation. `ISO-01` a `ISO-03` con los cuatro planos y los tres alcances.

**Fase 5 (wave 9-10)**: satellite de analytics.

**Fase 6 (wave 11)**: `packages/admin` migra.

### 3.6 Los invariantes nuevos

**SCP-04. Una sesión de operador es un scope con identidad, capabilities y horizonte.**
Mecanismo: `tenancy.runAsPlatform(operator, { capabilities, reason }, fn)` con brand privado. Toda query bajo él queda atribuida al operador en el audit chain. Falsificador: si puedes construir un `PlatformScope` sin `operator`, o sin `capabilities`, o sin `reason`, el brand no está funcionando.

**ISO-12. La combinación de plano físico y alcance lógico es legal o no compila.**
Mecanismo: `Record<Plane, Record<RequestedScope, RequiredScopeKind>>`. Falsificador: si puedes hacer `TenantMetric.query({ scope: 'all' })` sin `PlatformScope`, el adapter no está verificando.

**ISO-13. El plano backoffice tiene RLS por defecto en todos los drivers excepto `sqlite-memory`.**
Mecanismo: la migración de RLS se instala en `configure` a menos que el host la decline con un flag. Falsificador: si un host `schema-pg` sin bundle puede leer cross-tenant sin RLS, el default no se aplicó.

**ANL-01. Cada agregado del satellite de analytics declara su frescura y su procedencia.**
Mecanismo: `AnalyticsAggregate` con `asOf: Timestamp` y `freshness: 'fresh' | 'stale' | 'unknown'`. Falsificador: si puedes leer un agregado sin saber cuándo se calculó, el tipo no lo fuerza.

**ANL-02. Cada query del satellite de analytics está atribuida a un `PlatformScope`.**
Mecanismo: `AnalyticsReadContract.query(scope, params)`. Falsificador: si puedes leer un agregado sin `PlatformScope` activo, el contrato no lo fuerza.

### 3.7 El coste

**Desarrollo**: 2-3 semanas adicionales en wave 2, 1-2 en wave 3, 1-2 en wave 4, 2-3 en wave 9-10. Total: 6-10 semanas adicionales.

**Riesgo**: el cambio a ISO-01 a ISO-03 toca 117 sitios. Es el cambio más caro del bundle.

**Beneficio**: el admin migra contra una API que sirve. El plano backoffice tiene RLS por defecto. El audit chain captura quién miró a quién. Los cuatro problemas del modelo se resuelven.

### 3.8 El impacto en el "codebase que no te miente"

El objetivo del bundle es "un codebase que no te miente y no te permite mentirte a ti mismo".

Con la arquitectura actual:

- Un `unscoped` sin identidad es una mentira por omisión. "No sé quién lo hizo".
- Un `acrossTenants` sin capabilities es una mentira por permisividad. "Cualquiera puede".
- Un `TenantMetric.query()` sin alcance es una mentira por ambigüedad. "¿Qué estoy leyendo?".

Con la arquitectura target:

- `PlatformScope` con `operator` es la verdad. "Alice, con `analytics:read`, por `dashboard-view`".
- `assertCombination` es la verdad. "Esta combinación es legal o no compila".
- `scope: 'all'` es la verdad. "Estoy leyendo todos los tenants, y el tipo lo dice".

**La diferencia es que el código deja de mentir.** No puedes hacer cross-tenant sin declararlo. No puedes leer agregados sin saber su frescura. No puedes ignorar capabilities.

Eso es el objetivo del bundle. Y la arquitectura actual no lo cumple para cross-tenant analytics. La arquitectura target sí.

---

## Apéndices

### Apéndice A: Checklist de decisiones

Antes de wave 2, confirmar:

- [ ] ¿Cuántos planos físicos hay? (3 o 4)
- [ ] ¿Cuántos modos de scope hay? (2, 3 o 4)
- [ ] ¿Cuántos alcances de query hay? (1, 2 o 3)
- [ ] ¿Los agregados van en `central` o en `analytics`?
- [ ] ¿Los agregados son on-write, on-read o híbrido?
- [ ] ¿Qué capabilities existen en `PLATFORM_CAPABILITIES`?
- [ ] ¿`unscoped` y `PlatformScope` conviven?
- [ ] ¿El RLS backstop es default o opt-in?
- [ ] ¿La jerarquía de tenants está dentro o fuera?
- [ ] ¿`packages/admin` es una app o un satellite?

### Apéndice B: Code snippets

**`PlatformScope`**:

```ts
export type PlatformScope = {
  readonly kind: 'platform'
  readonly operator: OperatorId
  readonly capabilities: readonly PlatformCapability[]
  readonly reason: PlatformAccessReason
  readonly horizon: Timestamp
  readonly sessionId: SessionId
}
```

**`tenancy.runAsPlatform`**:

```ts
export async function runAsPlatform<T>(
  operator: OperatorId,
  options: {
    capabilities: readonly PlatformCapability[]
    reason: PlatformAccessReason
    horizon?: Duration
  },
  fn: (scope: PlatformScope) => Promise<T>,
): Promise<T>
```

**`assertCombination`**:

```ts
export function assertCombination(
  plane: Plane,
  requestedScope: RequestedScope,
  activeScope: ActiveScope,
): void
```

**`AnalyticsTenantSummary`**:

```ts
export class AnalyticsTenantSummary extends BaseModel {
  static plane = 'analytics' as const

  declare tenantId: TenantId
  declare asOf: Timestamp
  declare freshness: 'fresh' | 'stale' | 'unknown'
  declare revenue: number
  declare activeUsers: number
  declare lastActivity: Timestamp
}
```

### Apéndice C: Referencias al audit

- **Finding 1**: plano backoffice débil en todos los drivers.
- **Finding 2**: transaction bypass.
- **Finding 4**: Lucid v7 schema classes.
- **Finding 18**: `tenant_id` nullable.
- **Finding 26**: pool defects carried across.

### Apéndice D: Qué NO hacer

1. **No uses `acrossTenants` sin `PlatformScope`.**
2. **No pongas los agregados en el schema del tenant.**
3. **No hagas que el admin entre directamente a los schemas de los tenants sin atribución.**
4. **No conviertas `PlatformScope` en un superusuario.**
5. **No hagas que el admin sea "el tenant 0".**
6. **No confundas plano físico con alcance lógico.**
7. **No confundas herencia con declaración.**
8. **No dejes la frontera backoffice/central sin regla escrita.**
9. **No dejes la jerarquía de tenants sin decisión.**
10. **No implementes sin aprobar las diez decisiones del apéndice A.**

---

## Conclusión

El diseño de sol es correcto en su tesis (los tres planos), incompleto en su implementación (la confusión plano/herencia/alcance), y ciego a un caso de uso legítimo (cross-tenant analytics con identidad).

La solución unificada es:

1. **`PlatformScope`** como cuarto modo de scope.
2. **Un cuarto plano `analytics`** para agregados.
3. **Tres alcances de query** (`own`, `specific`, `all`) verificados por el adapter.
4. **RLS backstop por defecto** en el plano backoffice.
5. **Un satellite de analytics** que materializa agregados.

Esto resuelve los dos problemas con un solo cambio conceptual. No son parches. Son la arquitectura que el kernel necesita de todas formas.

**Beneficio**: el codebase deja de mentir.

**Recomendación**: aprobar las diez decisiones del apéndice A antes de wave 2. Implementar en wave 2 y wave 3. Satellite de analytics en wave 9-10. Admin migra en wave 11.

**Falsificador del informe**: si después de implementar todo esto, el admin puede leer cross-tenant sin `PlatformScope`, o el plano backoffice puede leerse sin RLS, o la jerarquía de tenants no tiene lugar, el informe está equivocado y hay que revisar.
