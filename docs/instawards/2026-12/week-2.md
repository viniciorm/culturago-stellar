# Week 2 · D2 · Flujo del organizador, reconciliación y controles de demo

*Programa Instawards Stellar Chile · Cohorte diciembre 2026 · Entregable D2*

## Resumen

CulturaGO implementó, probó y desplegó en `https://dev.culturago.cl/organizer` el flujo del organizador sobre el registro Soroban V2.1 (`CCHDHMNFK6QORG4IQHTH37ETGHZKHIXTXHCRYLKP7JXQVMQ5U67PNF6Y`, reutilizado desde D1 sin redespliegue), permitiendo emitir credenciales sintéticas aisladas por sesión, seleccionar una credencial activa con sincronización estricta entre selector visible y estado enviado, reemplazarla atómicamente mediante preajustes cerrados (`replace_credential`) o revocarla con motivos predefinidos (`revoke_credential`), reconciliando PostgreSQL únicamente después de confirmación en ledger y lectura concordante del contrato, bajo controles activos de demo (sesiones aisladas, firmante dedicado de Testnet, envíos serializados y cuotas por sesión y por día). Las tres credenciales de noviembre continúan verificándose sin sesión contra su contrato V2 original (`CBKX6WIZ25IKKPHIDSTEPLLLMQMRK3DFO5UD3H5YZVXJZ452JNIYHYW6`).

- **Base de arranque del sprint (`main` D1):** [`98f4d1e0886cf2796d4bdae2b807b4274e12a58d`](https://github.com/viniciorm/culturago-stellar/commit/98f4d1e0886cf2796d4bdae2b807b4274e12a58d)
- **Base `main` actualizada de la rama D2:** [`9dbf580f2c163d6ab1ec13153c628d27da9c66a0`](https://github.com/viniciorm/culturago-stellar/commit/9dbf580f2c163d6ab1ec13153c628d27da9c66a0)
- **SHA desplegado y verificado en DEV (`https://dev.culturago.cl/organizer`):** `b9c832ffa5dbf7ad11b4ac8d9ec9d6947975f345`
- **Contrato Soroban V2.1 reutilizado (Testnet):** [`CCHDHMNFK6QORG4IQHTH37ETGHZKHIXTXHCRYLKP7JXQVMQ5U67PNF6Y`](https://stellar.expert/explorer/testnet/contract/CCHDHMNFK6QORG4IQHTH37ETGHZKHIXTXHCRYLKP7JXQVMQ5U67PNF6Y)
- **Contrato Soroban V2 de noviembre preservado (Testnet):** [`CBKX6WIZ25IKKPHIDSTEPLLLMQMRK3DFO5UD3H5YZVXJZ452JNIYHYW6`](https://stellar.expert/explorer/testnet/contract/CBKX6WIZ25IKKPHIDSTEPLLLMQMRK3DFO5UD3H5YZVXJZ452JNIYHYW6)

## Cambios

### Agregado

- **Flujo V2.1 del organizador (`src/app/organizer/OrganizerV21LifecyclePanel.tsx`, `src/app/organizer/credential-v21-actions.ts`, `src/app/organizer/page.tsx`):** interfaz estructurada en tres bloques explícitos — **(1) Credencial seleccionada** (ID público, presentación, modalidad/categoría y digest SHA-256), **(2) Acción a ejecutar** (reemplazo atómico con 3 preajustes cerrados o revocación con 3 motivos predefinidos, sin campos de texto libre hacia Soroban) y **(3) Resultado confirmado** (fase, ledger, hash de transacción con enlace a Stellar Expert, estado PostgreSQL y verificación byte a byte de digests y vínculos `get_successor` / `get_predecessor`), más tabla de linaje de la sesión.
- **Catálogo cerrado de preajustes V2.1 (`src/domain/credentials/v21PresetCatalog.ts`, `src/domain/credentials/v21Presets.ts`):** preajustes deterministas de reemplazo (`preset_solo_pro_category`, `preset_group_ensemble_mode`, `preset_artistic_honor_mention`) y de revocación (`revocation_duplicate_registration`, `revocation_attendance_rectification`, `revocation_synthetic_demo_cleanup`) con derivación de `reason_hash` de 32 bytes y rechazo explícito de texto arbitrario.
- **Reconciliación outbox-first PostgreSQL ↔ Stellar (`src/infrastructure/credentials/v21/CredentialV21LifecycleService.ts`, `src/infrastructure/stellar/SorobanStellarGateway.ts`, `src/infrastructure/stellar/PostgreSQLOperationStore.ts`):** extensión del gateway existente con `replaceCredentialV21`, `revokeCredentialV2` y `verifyReplacementV21`. Cada operación se persiste en `stellar_operations` con su plan durable (`intent.context` e `intent.expected.contractId`) **antes** del envío a la red; `credentials` solo transiciona a `issued`, `replaced` o `revoked` después de que la transacción confirma en ledger y la lectura posterior del contrato coincide en los 32 bytes de huella y vínculos.
- **Migración idempotente `database/migrations/0015_credential_v21_lifecycle_and_demo_controls.sql`:** estado `'replaced'` en `credential_status`, tipo `'replace_credential'` en `operation_kind`, tabla `demo_organizer_sessions`, columnas `demo_session_id` y linaje V2.1 (`registry_contract_id`, `replaced_by_credential_id`, `replaces_credential_id`, `replaced_at`, `replaced_ledger`, `replacement_preset_id`) e índices únicos parciales `uq_credentials_replaces_single_successor` y `uq_credentials_replaced_by_single_target` que garantizan a nivel de esquema un único sucesor por credencial reemplazada.
- **Controles de demo (`src/infrastructure/credentials/v21/DemoControlsService.ts`):** aprovisionamiento de sesiones sintéticas aisladas (`DEMO-XXXXXX`) con evento y participaciones exclusivas por sesión vinculadas al emisor sintético `Agrupación Danza Viva Sintética` (`d1000001-0000-4000-8000-000000000001`); validación de firmante dedicado de Testnet (`GA5PR7FSYR3U4UQEMAFHBZ5VASPIXZLUKCGCURP6V3SGIJJLW2XB7NGL`, separado del admin `GBXGC46MI24BK4A4MMCLBVOB5ZJHTLGN37EJWBJB26M2UTCRZKJMMTXL` y bloqueado fuera de Testnet); serialización de envíos en dos niveles (cola FIFO en proceso + `pg_advisory_lock(20261202, hashtext(signer))`); y cuotas transaccionales de escritura por sesión (`5` en DEV) y por día UTC (`40` en DEV).
- **Suite de pruebas e instrumento de recorrido reproducible:** pruebas de integración y UI en `tests/infrastructure/credential-v21-organizer-d2.test.tsx` y `tests/infrastructure/demo-controls-v21.test.ts`, junto con el verificador Playwright + RPC sin exposición de secretos `scripts/verify-d2-v21-dev-walkthrough.mjs` y respaldos versionados en `docs/evidence/2026-12/`.

### Corregido

- **Eliminación de la deriva entre selector visible y estado interno del formulario (hallazgo de noviembre):** tanto en `OrganizerV21LifecyclePanel.tsx` como en `IssueCredentialV2Form.tsx`, la opción seleccionada ya no depende de un `useState` estático inicializado una sola vez; se normaliza en cada render frente al conjunto elegible actual, el envío compara `FormData`, `HTMLSelectElement.value` y estado React antes de invocar la acción, y el servidor valida además `expectedOriginalDigest` contra la fila activa en PostgreSQL.
- **Convivencia concurrente V2 / V2.1 en `StellarWorker` y monotonicidad de `confirmed`:** `SorobanStellarGateway` ahora persiste el `contractId` objetivo dentro de `intent.expected.contractId` y enruta `readbackSpecFor` / `readbackMatches` a dicho contrato (evitando que el worker en segundo plano consulte el contrato V2 de noviembre al reconciliar operaciones V2.1 en vuelo), mientras `PostgreSQLOperationStore.save()` impide degradar una fila ya `confirmed`.
- **Generaciones de idempotencia tras revocación:** `issueSyntheticCredentialV21` distingue cadenas previas terminadas en `revoked` (`issue_v21:<participationId>:r<N>`) de operaciones de emisión interrumpidas sin fila local, evitando etiquetas falsas de reintento tras revocar un sucesor.

## Evidencia reproducible en DEV y Stellar Testnet

- **Panel en vivo:** https://dev.culturago.cl/organizer
- **Sesión aislada 1 (recorrido de escritura):** `DEMO-52B86D` (`4 / 5` escrituras usadas · `1` restante)
- **Sesión aislada 2 (prueba de aislamiento en contexto limpio):** `DEMO-995CFC` (`0 / 5` escrituras usadas · `0` credenciales de `DEMO-52B86D` visibles o mutables)
- **Firmante dedicado de Testnet:** `GA5PR7FSYR3U4UQEMAFHBZ5VASPIXZLUKCGCURP6V3SGIJJLW2XB7NGL` (`is_issuer_operator == true` para `52e41ff0dbdf47573f9743c586363426126b458ee8471cf32069abd87c9bb96f`)

### Transacciones confirmadas en Stellar Testnet (`CCHDHMNF...PNF6Y`)

| Paso | Operación desde `/organizer` | Credencial(es) | Hash de transacción | Ledger | Stellar Expert |
|---|---|---|---|---:|---|
| 1 | `issue_credential_v2` (emisión sintética **A1**) | `cg2_-5piGh6w7-LrIjGr` | `76aa070aacfbab9281f41863628bcdabea48ee461a20327000c3dce80e900d56` | `6353973` | [Ver tx](https://stellar.expert/explorer/testnet/tx/76aa070aacfbab9281f41863628bcdabea48ee461a20327000c3dce80e900d56) |
| 2 | `issue_credential_v2` (emisión sintética **A2**) | `cg2_z19XOEQQXDwR-SRu` | `1d56e3404531ae4e68532a0c3d15ae6b1aa22837c4d36444219051f6085b2e95` | `6353974` | [Ver tx](https://stellar.expert/explorer/testnet/tx/1d56e3404531ae4e68532a0c3d15ae6b1aa22837c4d36444219051f6085b2e95) |
| 3 | `replace_credential` (reemplazo atómico **A1 → B1**, `preset_solo_pro_category`) | `cg2_-5piGh6w7-LrIjGr` → `cg2_t92YVjjT6w6HK56U` | `76f349a5f9bfd127052ebca17ae036e31fbf2a0ab415610bc0ac771c1cb2a19a` | `6353975` | [Ver tx](https://stellar.expert/explorer/testnet/tx/76f349a5f9bfd127052ebca17ae036e31fbf2a0ab415610bc0ac771c1cb2a19a) |
| 4 | `revoke_credential` (revocación de **B1**, `revocation_attendance_rectification`) | `cg2_t92YVjjT6w6HK56U` | `bb6545ad09e7cb876069ffc457e508fe15afbd0052134d520c83a8b7a10b4e22` | `6353976` | [Ver tx](https://stellar.expert/explorer/testnet/tx/bb6545ad09e7cb876069ffc457e508fe15afbd0052134d520c83a8b7a10b4e22) |

### Lecturas RPC sin llaves del contrato V2.1 tras el recorrido

| Campo leído en Soroban RPC | Original reemplazada **A1** (`cg2_-5piGh6w7-LrIjGr`) | Sucesora revocada **B1** (`cg2_t92YVjjT6w6HK56U`) | Credencial activa **A2** (`cg2_z19XOEQQXDwR-SRu`) |
|---|---|---|---|
| `credential_id` (32 B hex) | `7a72736cb572c484...bcb18881` | `7d6a4a4e9eb859e9...3726fb92` | `edce1e3e0a7b096d...a2dadbba` |
| `token_id` / `issued_ledger` | `11` · ledger `6353973` | `13` · ledger `6353975` | `12` · ledger `6353974` |
| `get_v2_scope` | `d6b9372fc3946ca4...cddb1e1f` | `d6b9372fc3946ca4...cddb1e1f` *(mismo scope)* | `e559d8c6adbc4e82...b6f159f8` |
| `metadata_hash` (32/32 B == PG) | `d5f56f298bfeb948...aab3b18b` | `e0ade9da1b07ba2d...9edbc949` | `5efb878d7328ee41...e3182943` |
| `revoked` / `revoked_ledger` | `false` · `null` | `true` · ledger `6353976` | `false` · `null` |
| `revoked_reason_hash` | `None` | `Some(ba21f45c3bbf06a9...676865252)` | `None` |
| `get_successor` | `Some(7d6a4a4e...fb92)` (**apunta a B1**) | `None` | `None` |
| `get_predecessor` | `None` | `Some(7a72736c...8881)` (**apunta a A1**) | `None` |
| `verify_credential(..., 2)` | `false` | `false` | `true` |

### Estado reconciliado en PostgreSQL DEV (`culturago_dev`)

Respaldo completo en [`v21-d2-postgres-reconciliation.json`](../../evidence/2026-12/v21-d2-postgres-reconciliation.json):

- **`stellar_operations` (4 operaciones efectivas, todas `phase = confirmed`, `error_code = null`):**
  1. `f72cd158-a165-4c0d-ad87-b1780418689c` (`issue_credential`, `issue_v21:8d399a9a-e5ce-4c59-be7b-acc95e417d3d`, ledger `6353973`).
  2. `8e31a638-a47b-4570-89b4-7b7f40bd0f0d` (`issue_credential`, `issue_v21:df7f38e0-c92e-476e-8c3a-496fb1f46af0`, ledger `6353974`).
  3. `37da4103-9c31-4514-a5fa-13f1b48e8f87` (`replace_credential`, `replace_v21:cg2_-5piGh6w7-LrIjGr`, ledger `6353975`).
  4. `e0183c44-0e5a-4fdf-b117-4d582ae009c0` (`revoke_credential`, `revoke_v21:cg2_t92YVjjT6w6HK56U`, ledger `6353976`).
- **`credentials` en `DEMO-52B86D`:**
  - `cg2_-5piGh6w7-LrIjGr`: `status = replaced`, `replaced_by_public_id = cg2_t92YVjjT6w6HK56U`, `replaced_ledger = 6353975`, `replacement_preset_id = preset_solo_pro_category`.
  - `cg2_t92YVjjT6w6HK56U`: `status = revoked`, `replaces_public_id = cg2_-5piGh6w7-LrIjGr`, `issued_ledger = 6353975`, `revoked_ledger = 6353976`, `revoked_reason_hash = ba21f45c...65252`.
  - `cg2_z19XOEQQXDwR-SRu`: `status = issued`, `issued_ledger = 6353974`.
- **Cuotas en `demo_organizer_sessions` y `rate_budget_windows`:** `DEMO-52B86D.write_count = 4` (límite `5`), `DEMO-995CFC.write_count = 0` (límite `5`), `demo_daily_writes:2026-12-20.count = 15` (límite `40`).

### Secuencia pantalla por pantalla para grabación de demo (≤ 3 minutos)

Las capturas numeradas se encuentran en la carpeta `Week 2 — D2 Organizador y controles de demo` de Google Drive:

1. **Paso 1 — Entrada sin sesión previa (`v21-d2-paso-01-organizer-inicio-sesion-demo.png`):** al abrir `https://dev.culturago.cl/organizer` sin cookies se muestra la tarjeta *Modo Demostración Controlada (Stellar Testnet · V2.1)* con el contrato `CCHDHMNF...PNF6Y` y el botón **«Iniciar sesión demo sintética aislada»**.
2. **Paso 2 — Sesión aislada y controles activos (`v21-d2-paso-02-sesion-1-aislada-y-cuotas.png`):** se activa la insignia `Sesión aislada: DEMO-52B86D`, mostrando contrato V2.1, firmante dedicado `GA5PR7FS...7NGL`, cuota por sesión (`0 / 5 usadas · 5 restantes`), cuota diaria UTC y las tres participaciones sintéticas exclusivas de esa sesión.
3. **Paso 3 — Emisión sintética V2.1 confirmada (`v21-d2-paso-03-emision-sintetica-v21-confirmada.png`):** tras emitir dos credenciales (`cg2_-5piGh6w7-LrIjGr` en ledger `6353973` y `cg2_z19XOEQQXDwR-SRu` en ledger `6353974`), aparece el bloque verde de confirmación con digest `32/32 B`, enlace a Stellar Expert y ambas filas `Activa (issued)` en la tabla inferior.
4. **Paso 4 — Sincronización del selector y preajuste de reemplazo (`v21-d2-paso-04-selector-y-preajuste-reemplazo.png`):** al elegir `cg2_-5piGh6w7-LrIjGr` en el selector `1. Credencial sintética activa seleccionada`, la tarjeta de resumen, el digest SHA-256 (`d5f56f29...`) y la etiqueta del botón de envío reflejan exactamente esa misma credencial junto al preajuste cerrado *Corrección de categoría: Solista Profesional* (sin texto libre).
5. **Paso 5 — Reemplazo atómico A1 → B1 confirmado (`v21-d2-paso-05-reemplazo-atomico-a1-a-b1-confirmado.png`):** el bloque `3. Resultado confirmado` muestra `Reemplazo atómico confirmado (cg2_-5piGh6w7-LrIjGr → cg2_t92YVjjT6w6HK56U)` en `Ledger 6353975`, lado a lado el estado `replaced` con `get_successor` verificado (`32/32 bytes`) y el sucesor `issued` con `get_predecessor` verificado (`32/32 bytes`), mientras el selector superior pasa automáticamente al sucesor activo `cg2_t92YVjjT6w6HK56U`.
6. **Paso 6 — Revocación del sucesor B1 y tabla de linaje (`v21-d2-paso-06-revocacion-confirmada-y-tabla-linaje.png`):** al seleccionar `Revocar credencial` con el motivo predefinido `[ATTENDANCE_RECTIFICATION] Rectificación de asistencia confirmada en acta`, se confirma en `Ledger 6353976` (`revoked == true`, `reason_hash = ba21f45c...65252`), la cuota por sesión marca `4 / 5 usadas · 1 restantes` y la tabla exhibe simultáneamente los tres estados: `Activa (issued)`, `Reemplazada (replaced)` (`→ cg2_t92YVjjT6w6HK56U`) y `Revocada (revoked)` (`← cg2_-5piGh6w7-LrIjGr`).
7. **Paso 7 — Segunda sesión limpia y aislamiento de propiedad (`v21-d2-paso-07-sesion-2-aislamiento-propiedad.png`):** en una ventana de incógnito independiente se inicia `Sesión aislada: DEMO-995CFC` con cuota propia `0 / 5 usadas` y `0` credenciales de `DEMO-52B86D` visibles o seleccionables.

## Compatibilidad sin sesión de las tres credenciales de noviembre

Revalidada en contexto limpio (`0` cookies) tras el despliegue y las operaciones V2.1 de D2:

| # | Ficha pública (sin sesión) | Hito | HTTP | Contrato verificado | Digest `32/32 B` | Estado visible |
|---|---|---|---:|---|---|---|
| 1 | [`cg2_5bjYVuqiWWw0JEWP`](https://dev.culturago.cl/credentials/cg2_5bjYVuqiWWw0JEWP) | Nov D2 (ledger `5887587`) | `200` | `CBKX6WIZ...JNIYHYW6` | `b6cb7b4e...77ac` | `Integridad confirmada en Stellar Testnet` |
| 2 | [`cg2_qrxLiD7HACX_RFd7`](https://dev.culturago.cl/credentials/cg2_qrxLiD7HACX_RFd7) | Nov D3 (ledger `5940289`) | `200` | `CBKX6WIZ...JNIYHYW6` | `47091797...01e7` | `Integridad confirmada en Stellar Testnet` |
| 3 | [`cg2_bcNUtw-vqL9a_htS`](https://dev.culturago.cl/credentials/cg2_bcNUtw-vqL9a_htS) | Nov D4 (ledger `6027319`) | `200` | `CBKX6WIZ...JNIYHYW6` | `32cceb2c...b523` | `Integridad confirmada en Stellar Testnet` |

## Pruebas de reintento, propiedad, serialización y cuotas

- **Integración D2 (`tests/infrastructure/credential-v21-organizer-d2.test.tsx`, `6/6` aprobadas contra PostgreSQL real):**
  1. *Flujo UI y sincronización de selector:* verifica que opción visible en `<select>`, tarjeta de resumen, `FormData` y payload recibido por el servidor coincidan en emisión, selección entre múltiples credenciales, reemplazo con preajuste y revocación, y que un digest desfasado sea rechazado (`INVALID_STATE_TRANSITION`).
  2. *Reconciliación outbox-first y reintento tras interrupción:* simula caída entre la confirmación en Soroban y el `COMMIT` local en PostgreSQL tanto en emisión como en reemplazo y revocación; comprueba que antes del reintento la operación ya figura `confirmed` en `stellar_operations` sin mutar prematuramente `credentials`, y que al reintentar queda **una sola operación efectiva**, **`0` reenvíos duplicados a Stellar**, **`0` cargos dobles de cuota** y, en reemplazo, **un único sucesor** (`COUNT(*) = 1`).
  3. *Aislamiento de propiedad entre dos sesiones:* comprueba con dos sesiones independientes (`Sesión A` y `Sesión B`) que `Sesión B` no lista las credenciales de `Sesión A` y recibe `UNAUTHORIZED` al intentar emitir sobre participaciones de `A` o reemplazar/revocar credenciales de `A`, dejando intacto el estado en PostgreSQL y Soroban.
  4. *Firmante dedicado y envíos serializados:* lanza escrituras concurrentes entre sesiones compartiendo el firmante dedicado y comprueba exclusión mutua estricta (`maxConcurrentInsideSignerLock === 1`, `transport.maxConcurrentSubmits === 1`).
  5. *Cuotas por sesión y por día:* verifica rechazo con `RATE_LIMITED` al superar el límite por sesión (`2/2`) y al alcanzar el tope diario global (`3/3`) incluso desde una tercera sesión nueva (`0/10`), haciendo rollback sin desfasar contadores.
  6. *Concurrencia dual-contract del `StellarWorker`:* comprueba que un worker configurado con el contrato V2 de noviembre reconcilie operaciones V2.1 contra `expected.contractId` (`CCHDHMNF...`) y nunca degrade una operación ya `confirmed`.
- **Guardrails de firmante y preajustes (`tests/infrastructure/demo-controls-v21.test.ts`, `3/3` aprobadas):** valida rechazo de texto libre fuera del catálogo, rechazo de red `mainnet` y exigencia de separación entre cuenta `admin` y firmante dedicado de demo.
- **Suite completa del repositorio:** `46` suites activas aprobadas (`347` pruebas aprobadas, `0` fallos), `59/59` pruebas Rust de contratos Soroban aprobadas, `pnpm typecheck`, `pnpm lint --max-warnings=0` y `pnpm build` en verde.

```bash
pnpm typecheck
pnpm lint --max-warnings=0
pnpm test
pnpm contracts:lint
pnpm contracts:test
# Prevalidación sin mutaciones del recorrido D2:
node scripts/verify-d2-v21-dev-walkthrough.mjs
```

## Bloqueos y aprendizajes

1. **Techo de comisión simulada por extensión de TTL (`500.000` ledgers) en Soroban Testnet:** `CulturalCredentialRegistry` extiende el TTL de instancia y entradas persistentes a `500.000` ledgers (`TTL_EXTEND_TO`), por lo que la simulación RPC de `issue_credential_v2` en Testnet calcula un costo de recursos cercano a `446,96M` stroops (`~44,7 XLM`), superando un tope conservador inicial de `10 XLM`; ajustar `STELLAR_MAX_FEE_STROKES=1000000000` (`100 XLM` en Testnet sobre el firmante dedicado fondeado con Friendbot) y devolver errores de dominio estructurados desde las Server Actions de producción permitió operar y diagnosticar sin opacidad.
2. **Condición de carrera dual-contract en `StellarWorker`:** al convivir dos contratos en el mismo entorno (`CBKX6WIZ...` para noviembre y `CCHDHMNF...` para diciembre V2.1), el worker periódico que reclama filas en fase `confirming` necesitaba conocer el `contractId` específico de cada operación; persistir `expected.contractId` en `stellar_operations` y blindar `PostgreSQLOperationStore.save()` para que `confirmed` sea monotónico eliminó falsos `READBACK_MISMATCH`.
3. **Inmutabilidad en predicados de índices parciales con nuevos valores de `ENUM` en PostgreSQL:** PostgreSQL prohíbe referenciar directamente un literal recién añadido con `ALTER TYPE ... ADD VALUE` dentro de la misma transacción y rechaza conversiones `status::text` (`STABLE`) en predicados de índices únicos; expresar el invariante con columnas y operadores inmutables (`status != 'revoked' AND replaced_at IS NULL`) mantuvo la migración `0015` transaccional e idempotente.

## Próximos pasos (Week 3 / D3)

Actualizar la ficha pública `/credentials/[publicId]` para resolver sin sesión tanto credenciales V2 como V2.1 (mostrando estados `activo`, `revocado` y `reemplazado` con enlace y estado confirmado del sucesor), probar y documentar el aviso explícito ante RPC no disponible, y publicar ejemplos reproducibles con CLI / guía RPC de verificación independiente.

## Enlaces y evidencia

- **Pull Request D2 (PR #27):** https://github.com/viniciorm/culturago-stellar/pull/27
- **CI de la rama D2 (GitHub Actions):** https://github.com/viniciorm/culturago-stellar/actions/workflows/ci.yml?query=branch%3Afeat%2Finstawards-dec-d2-organizer-controls
- **Entorno DEV desplegado:** https://dev.culturago.cl/organizer
- **Checklist del sprint:** [`checklist.md`](checklist.md)
- **Evidencia maestra del recorrido en DEV y Testnet:** [`v21-d2-organizer-walkthrough.json`](../../evidence/2026-12/v21-d2-organizer-walkthrough.json)
- **Respaldo RPC `getTransaction` (4 transacciones, ledgers `6353973`–`6353976`):** [`v21-d2-rpc-transactions.json`](../../evidence/2026-12/v21-d2-rpc-transactions.json)
- **Respaldo RPC `simulateTransaction` (`get_credential`, `get_v2_scope`, `get_successor`, `get_predecessor`, `verify_credential`):** [`v21-d2-rpc-readbacks.json`](../../evidence/2026-12/v21-d2-rpc-readbacks.json)
- **Estado reconciliado exportado desde PostgreSQL DEV (`culturago_dev`):** [`v21-d2-postgres-reconciliation.json`](../../evidence/2026-12/v21-d2-postgres-reconciliation.json)
- **Carpeta Google Drive Week 2 (changelog, evidencias, capturas y bitácora):** https://drive.google.com/drive/folders/1yZSf1tdOyZYbUvDEy2ob25GXyfGoS_5-

## Estado de envío en Stellar Passport

- **Submit deliverable (Changelog D2 con evidencia):** Documento [`week-2.md`](week-2.md) y respaldos listos en repositorio y Google Drive; **pendiente de envío manual en Stellar Passport** tras fusión del PR.
- **Submit video (Demo pública ≤ 3 min):** Entorno DEV (`https://dev.culturago.cl/organizer`), capturas de referencia y guion paso a paso listos; **pendiente de grabación, subtítulos EN y envío en Stellar Passport**.
- **Submit social proof (Post bilingüe ES/EN en X):** **Pendiente de publicación en X y envío en Stellar Passport**.
