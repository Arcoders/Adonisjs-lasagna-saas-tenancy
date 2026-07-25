# 07 Request integrity: binding a cached response to its operation (Wave 6)

Wave 6 closes a live defect, not a missing feature. Until it landed, `AiIdempotencyService.entryKey` derived the replay-cache key from `tenantId / principal / sessionId / headerKey` and nothing else. The request body was not in the key. A client that reused one `Idempotency-Key` with a different prompt received the first answer, with a 200 and a replay header. No error, no metric, no guard, nothing in the audit chain said the second question had been asked. It was indistinguishable from the feature working, which is what made it worth shipping first.

## 1. What already shipped

The cache itself was sound in every other respect. The key is an HMAC-SHA256 under an HKDF key derived from `APP_KEY`, so no raw scope component appears in a Redis key and a forged header cannot collide with another principal's entry. The per-tenant `epoch` segment is a real purge seam: bumping it makes every cached response unreachable at once, which is what makes GDPR erasure provable rather than best-effort. Every read fails open toward "no replay", so a Redis outage degrades to running the stream normally rather than taking the gateway down with its cache. A request with no resolvable principal gets no idempotency at all, so a cached answer is never shareable across unknown callers. A request carrying a tool confirmation suppresses the cache entirely, because a cached challenge frame would livelock the confirming retry.

All of that stands. What was missing was the one binding that makes "idempotent" mean what a client thinks it means.

## 2. The gap

`Idempotency-Key` is a promise about a *specific* operation: send it again with the same request and you get the same answer without paying twice. The scope MAC answered "who may share this answer". Nothing answered "what is this the answer to".

The consequences ranked worse than a wrong answer usually does, because of who hits it. HTTP retry layers commonly mint one key per logical user action and reuse it across the retry; a client that reuses it one step too widely gets another user's question answered with this user's cached text, silently. Within one 60-second TTL, a chat UI that keeps a key across two sends returns turn one's answer to turn two. There is no error to log and no counter to alert on.

## 3. The root-cause mitigation

### 3a. The operation MAC lives INSIDE the entry, never in the key

Two fixes were available and only one is correct.

Folding the operation into the entry key would have been a two-line change. It is the wrong one: it turns a violation into a cache **miss**. Both operations then run, both are charged, and the client keeps believing it has retry safety it does not have. The failure stays silent, it just changes shape.

So the key still covers the sharing scope, the operation MAC is stored as a required field inside the entry, and a mismatch **refuses**. A key-reuse violation must be observable, not dissolved.

```ts
export interface AiOperationDescriptor {
  readonly op: 'chat' | 'embedding' | 'retrieval'
  readonly model: string | undefined
  readonly maxTokens: number          // the RESOLVED cap, not the raw ask
  readonly messages: readonly { readonly role: string; readonly content: string }[]
  readonly retrieve: string | undefined
}

export function operationMac(opMacKey: Buffer, op: AiOperationDescriptor): string
```

The MAC is HMAC-SHA256 over a canonical **positional** array, the same discipline `canonicalAuditFields` uses in `ai_audit_writer.ts`: a field added later has to be a deliberate version bump rather than a silent hash change. It is keyed rather than a bare digest, so a stored value is not an offline-dictionary handle on a short prompt: `sha256("what is my account balance")` is guessable, `HMAC(k, ...)` is not.

The key is derived under its own frozen HKDF label (`op-mac-key`), expanded from the already-derived idempotency MAC key. Expanding from the existing 32-byte PRK rather than re-deriving from `APP_KEY` keeps the service at one constructor input and every call site at one wiring, and gives identical domain separation.

`maxTokens` is the **resolved** cap, not the raw ask. Two requests asking for 5000 and 9000 tokens against a ceiling of 1024 are the same operation and should share one answer; 100 and 500 are not.

### 3b. Fail posture

A conflict emits `guard.ai_idempotency_conflict` and throws `AIException('idempotency_key_reused')`: **422**, retryability `fatal`. 422 rather than 400 or 409 because the request is syntactically fine, the key just contradicts what it already stands for. Fatal because re-sending the identical pair is refused identically; the client's move is a fresh key, not a backoff.

The comparison is plain `===`, deliberately not `timingSafeEqual`. The attacker supplied the body this MAC is over, so they already know their own value. There is no secret to learn from the comparison time, and reaching for a constant-time compare here would be cargo cult.

A stored `v: 1` entry is a plain **miss**, never a conflict. Those entries carry no operation MAC, so they can never be proved to belong to the current ask. Treating them as conflicts would 422 honest retries for one TTL after every deploy; treating them as misses simply re-runs them. The cache is cold within `idempotencyTtlMs` (60s default), so no drain and no migration is needed.

### 3c. Config: none

There is no opt-out flag. An escape hatch from a defect fix is the defect with a flag on it.

## 4. The maintenance bomb, and how it is defused

The fix only holds while the descriptor covers everything a client can vary. The failure mode is quiet and slow: someone adds a client-controlled field to `parseChatBody` next year, forgets the descriptor, and silent replays come back with no test going red, because nothing in the suite knows the two are supposed to correspond.

`tests/@architecture/contracts/ai_operation_descriptor_total.spec.ts` makes the correspondence mechanical. It parses `ChatBody` and `AiOperationDescriptor` from source and asserts every body field is either bound into the MAC or listed in a `NOT_OPERATION_BOUND` allowlist with a written reason, refusing a placeholder reason and refusing a stale entry that names a field `ChatBody` no longer has. Same shape as the threat-matrix guard: you can always opt out, you just cannot do it by accident.

Today the allowlist has exactly one entry, `sessionId`, excused because it is already MACed into the entry KEY as part of the sharing scope, so a changed session moves the cache slot rather than conflicting within one.

**No new invariant scan.** Wave 6 adds none on purpose, and that absence is a decision rather than an oversight. Making `op` a required field of `CachedAiResponse` and the operation MAC a required positional on `lookup` means you cannot write the call without it: the compiler refuses. That is strictly stronger than a source scan, which can only observe what someone already wrote.

## 5. Blast radius

AI package only. No core change, no migration, no api-extractor regeneration, no `exports` or `typesVersions` change. One new `AIErrorCode` (`idempotency_key_reused`), which needs and has both a `STATUS_BY_CODE` and a `RETRYABILITY` entry, each a `Record<AIErrorCode, ...>` total over the union, so omission is a compile error rather than a silent default. One new guard registry entry.

## 6. Tests

| Slot | What it proves |
|---|---|
| `@guarantees/security/unit/security_idempotency_operation_binding.spec.ts` | **Flagship.** Same key, different messages: red replays, green refuses 422 with the provider never consulted. Plus per-field MAC divergence, message-order binding, the identical-ask regression, keyed-not-digest, and the v1 miss. |
| `@architecture/contracts/ai_operation_descriptor_total.spec.ts` | The anti-drift guard above. |
| `@guarantees/security/unit/security_ai_guard_emission_matrix.spec.ts` | The conflict trips exactly one `guard.ai_idempotency_conflict`, and an honest retry trips nothing. |
| `@guarantees/security/integration/security_idempotency_cache_real_redis.spec.ts` | The refusal holds on the real kernel cache stack, not just a Map double. |
| `examples/api/tests/@integration/e2e/ai/ai_idempotency_operation_binding.spec.ts` | 422 over real HTTP; the honest retry still replays; a fresh key runs normally. |

## 7. Honesty bound

The MAC covers the client-supplied request and nothing else. Three exclusions are real and stated rather than papered over:

- **RAG matches and memory turns resolve after the lookup.** A replay within the TTL can serve an answer built from a corpus that has since changed. Binding them would mean running retrieval before deciding whether to replay, which costs the embed on every cache hit.
- **The retrieval ACL and the tool registry are host-resolved, also after the lookup.** Both are host hooks that can throw; running them ahead of the replay would turn a cache hit into a refusal whenever the host's policy backend is down. The descriptor binds the client's retrieval *ask*, not the scope it resolves to.
- **Under a fail-open store outage no conflict is detectable at all.** The lookup degrades to "no replay", which is the safe direction for correctness, but it also means the 422 is not a guarantee, it is a detection. An operator who needs the refusal to be reliable must set the idempotency resilience policy to `fail-closed` and accept a 503 when Redis is down.

And the broadest one: this makes a reused key *observable*. It does not make a client's retry logic correct. A client that mints one key per user session rather than per operation now learns about it with a 422 instead of a wrong answer, which is the whole improvement, but the fix is still theirs to make.
