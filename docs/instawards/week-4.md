# Week 4 · Release MVP y evidencia técnica

*Programa Instawards Stellar Chile · Entregable D4*

## Resumen

CulturaGO integró en `main` y desplegó en `https://dev.culturago.cl` el release del MVP (`a31bdbc91ea56d430fcd7e530b948974ad0038a6`), consolidando emisión autorizada con evidencia vinculada, proyección en el pasaporte cultural, anclaje en Stellar Testnet y verificación pública de integridad sin sesión para las tres credenciales sintéticas del sprint.

## Cambios

### Agregado

- Trazabilidad directa entre el SHA de Git y la imagen OCI desplegada en DEV (`org.opencontainers.image.revision` y `CULTURAGO_BUILD_SHA`).
- Pruebas focalizadas de transporte Soroban para distinguir entradas persistentes archivadas (Protocol 23+) frente a ausencia real (`scvVoid`) en `readback()` e inspección sin transmisión de `buildRestoreXdr()`.
- Emisión en vivo desde `/organizer` y anclaje en Stellar Testnet de la tercera credencial sintética (`D4-SINT-001` → `cg2_bcNUtw-vqL9a_htS`, ledger `6027319`), respaldos RPC de las tres transacciones confirmadas (`D2`, `D3` y `D4`) y paquete versionado de revisión defensiva de contratos Soroban (`Kuyfi 0.2.0` en `simulate-only`, matriz RPC en modo `enforce` y cierre estático/binario de `SEC-004`).

### Corregido

- `SdkSorobanTransport.buildRestoreXdr()` ahora ensambla la operación de restauración usando exclusivamente `sim.restorePreamble.transactionData` y `minResourceFee` en lugar del footprint de la invocación principal.

## Meta y resultado

La meta de Week 4 era integrar el release final en DEV, ejecutar la regresión completa con PostgreSQL real, gateway y contratos, cerrar los seguimientos técnicos de D3 y completar la matriz de tres credenciales verificables en Stellar Testnet dentro de la ventana elegible del sprint:

- El release integrado quedó fusionado en `main` (`a31bdbc91ea56d430fcd7e530b948974ad0038a6`), aprobó su CI posterior al merge y quedó desplegado y saludable en `https://dev.culturago.cl` (imagen `sha256:02b6d8b1ecc28dca69c0ba3814e16b39fa2f475ee19d16b713a591892eea5990`).
- A partir de la bitácora operativa de Week 1 (`W1-LOG-001` y `W1-LOG-003`), quedaron registrados el inicio operativo del sprint (`2026-11-16`, ventana de hasta 30 días hasta `2026-12-15`) y el commit base V2 (`e1888f39aca361f2be102a71a0257a428e8c7faa` / `main` `87a4afb80bb6a55fc3a9ca1adf4f6235c4294358`), confirmando que las tres emisiones (`2026-11-23`, `2026-11-26` y `2026-12-01`) caen dentro de esa ventana.
- Se emitió en vivo desde `/organizer` la tercera credencial sintética (`D4-SINT-001` → `cg2_bcNUtw-vqL9a_htS`, `token_id = 3`, ledger `6027319`), se verificó sin sesión el pasaporte público junto con las tres fichas individuales y se restableció `CULTURAGO_ALLOW_TESTNET_MUTATIONS=false` en DEV al finalizar.

## Matriz de credenciales en Stellar Testnet

- **Contrato operativo V2:** `CBKX6WIZ25IKKPHIDSTEPLLLMQMRK3DFO5UD3H5YZVXJZ452JNIYHYW6` (`issue_credential_v2`, `familyCode = 101`, `hash_schema = 2`, WASM SHA-256 `263e95eec2f6eaacff362267bd2cdd4c1c55bc4584dac044c9049e33b1cb9f21`).
- **Esquema y huella:** `culturago.credential.v2` · `SHA-256("CULTURAGO\0culturago.credential.v2\0" + RFC8785_JCS(payload))`.
- **Exclusiones:** las emisiones simuladas de D1 y los canaries previos al sprint en `CBJKJVML...` (ledgers `5645791` y `5645800`, del `2026-11-09`) no se contabilizan; las vistas `?demo=mismatch` y `?demo=unavailable` corresponden a variantes de demostración de la verificación pública.

| # | ID público y código | Naturaleza | Ficha pública y pasaporte (sin sesión) | Contrato | Transacción confirmada y ledger | Digest recalculado (SHA-256) | Digest leído de Testnet | Resultado público visible |
|---|---|---|---|---|---|---|---|---|
| **1** | `cg2_5bjYVuqiWWw0JEWP` (`D1-SINT-003`, `token_id=1`) | Sintética (`2026-11-23T19:19:31Z`) | [Ficha](https://dev.culturago.cl/credentials/cg2_5bjYVuqiWWw0JEWP) · [Pasaporte](https://dev.culturago.cl/p/camila-danzante-sintetica) | `CBKX6WIZ...JNIYHYW6` | [`a11f5c4c...1073f1`](https://stellar.expert/explorer/testnet/tx/a11f5c4c81ae80db6fb7b9d6f73290fb3cb82085606568ce25954f35db1073f1) · Ledger **`5887587`** | `b6cb7b4e2eb15aedd2c5142dfc5c176947fa924df541bd0d9cdf811cd18177ac` | `b6cb7b4e2eb15aedd2c5142dfc5c176947fa924df541bd0d9cdf811cd18177ac` | `Integridad confirmada en Stellar Testnet` |
| **2** | `cg2_qrxLiD7HACX_RFd7` (`D3-SINT-001`, `token_id=2`) | Sintética (`2026-11-26T20:31:26Z`) | [Ficha](https://dev.culturago.cl/credentials/cg2_qrxLiD7HACX_RFd7) · [Pasaporte](https://dev.culturago.cl/p/camila-danzante-sintetica) | `CBKX6WIZ...JNIYHYW6` | [`50b9132c...e5654a`](https://stellar.expert/explorer/testnet/tx/50b9132ce5adfe4f699814e332067863756d45efc7e3f5b511736bd6c1e5654a) · Ledger **`5940289`** | `4709179726d359a6cc041594836c22eb812884da940fcf77bc786bf0a74701e7` | `4709179726d359a6cc041594836c22eb812884da940fcf77bc786bf0a74701e7` | `Integridad confirmada en Stellar Testnet` |
| **3** | `cg2_bcNUtw-vqL9a_htS` (`D4-SINT-001`, `token_id=3`) | Sintética (`2026-12-01T21:24:00Z`) | [Ficha](https://dev.culturago.cl/credentials/cg2_bcNUtw-vqL9a_htS) · [Pasaporte](https://dev.culturago.cl/p/camila-danzante-sintetica) | `CBKX6WIZ...JNIYHYW6` | [`02a703cc...a7e8d9`](https://stellar.expert/explorer/testnet/tx/02a703ccc1a35b5491abe2d4f9ae9c9960e8f46822e70cc76daf987ea0a7e8d9) · Ledger **`6027319`** | `32cceb2cdfeebf5f821a11c65f4251da6ae25cedd1096f35c6a3cef27c42b523` | `32cceb2cdfeebf5f821a11c65f4251da6ae25cedd1096f35c6a3cef27c42b523` | `Integridad confirmada en Stellar Testnet` |

## Regresión y reproducción

Resultados comprobados sobre el SHA de release `a31bdbc91ea56d430fcd7e530b948974ad0038a6`:

- **Aplicación y PostgreSQL 17 real (`pnpm test`):** `44` suites aprobadas (`2` omitidas), **`338` pruebas aprobadas** y `3` omitidas (`it.skipIf(isPersistenceConfigured())`, reservadas para validar el fallo controlado sin `DATABASE_URL`).
  - *Emisión autorizada y proyección:* `credential-v2-vertical-d1.test.tsx`, `credential-v2-vertical-d2.test.tsx`, `credential-v2-service.test.ts` y `passport-v2-projection.test.tsx`.
  - *Rechazo por falta de autorización y evidencia ajena:* `credential-v2-service.test.ts` (operadores y admins globales fuera del alcance `issuer_operators`, participaciones de otro sujeto/evento, relaciones inactivas o inexistentes).
  - *Ficha pública, payload alterado y fallos de red:* `credential-v2-vertical-d3.test.tsx` (coincidencia de 32 bytes sin sesión, divergencia entre vista y payload, alteración de campo cubierto, separación entre ausencia válida e indisponibilidad RPC, revocación) y `sdk-soroban-transport.test.ts` (`7/7`).
- **Contratos Soroban (`pnpm contracts:lint` y `pnpm contracts:test`):** `0` advertencias en `clippy` y **`56/56` pruebas aprobadas** (`33` en `cultural-credential-registry` y `23` en `cultural-entity-registry`).

```bash
# Reproducción local contra PostgreSQL de pruebas aislado
export DATABASE_URL="postgresql://postgres:test@127.0.0.1:5433/culturago_test"
pnpm install --frozen-lockfile
pnpm migrate
pnpm typecheck
pnpm lint --max-warnings=0
pnpm test
pnpm contracts:lint
pnpm contracts:test
```

## Limitaciones

- **Alcance sintético y de un emisor:** las demostraciones en DEV y Stellar Testnet usan datos sintéticos etiquetados para una organización emisora y la familia `participant` (`101`); no constituyen prueba de adopción real ni despliegue en Mainnet.
- **Guardrail de mutaciones en DEV:** DEV permanece en modo lectura sin secretos de firma en reposo (`CULTURAGO_ALLOW_TESTNET_MUTATIONS=false`); las mutaciones y el presupuesto de tarifa (`STELLAR_MAX_FEE_STROKES`) se habilitaron únicamente durante la ventana controlada de emisión de `D4-SINT-001`.
- **Revisión defensiva parcial de contratos:** la campaña con `Kuyfi 0.2.0` (`simulate-only`), la matriz RPC `enforce` (`20/23` confirmados, `3` inconclusos sin fondeo en red) y el cierre estático/binario de `SEC-004` (`heapless 0.8.0` no alcanzable en WASM) cubren invariantes clave sin hallazgos críticos/altos/medios, pero tienen cobertura **parcial** (sin fuzzing de `BytesN<32>` en Kuyfi, sin canario separado para `cultural-entity-registry` y sin `Scout`), por lo que no equivalen a una auditoría formal aprobada.
- **Metadato de archivado en `@stellar/stellar-sdk@16.2.0`:** `readback()` distingue una entrada persistente archivada recuperada en simulación frente a ausencia (`scvVoid`), pero el SDK `16.2.0` no expone `archivedSorobanEntries` en respuestas de simulación exitosa.
- **Dependencia de aplicación a evaluar por separado:** `next@16.4.1` mantiene pendiente en cambio independiente la revisión del aviso moderado `GHSA-mfr8-8qww-v76h`.

## Bloqueos y aprendizajes

Inspeccionar el XDR ensamblado sin transmitir transacciones permitió detectar y corregir en `buildRestoreXdr()` el uso del footprint de invocación en lugar del preámbulo de restauración. Durante la emisión en vivo de `D4-SINT-001`, el tope preventivo por defecto de tarifa (`STELLAR_MAX_FEE_STROKES=500000`) frenó la simulación inicial ante el costo real de renta y extensión de TTL en Soroban (`~27,98M` stroops) sin llegar a firmar ni duplicar transacciones en red; ajustar ese parámetro en runtime permitió completar el anclaje y luego restablecer DEV en modo lectura sin llaves.

## Próximos pasos

Editar y publicar la demostración grabada de punta a punta (hasta 3 minutos) junto con el post semanal en X para dejar público este changelog en `main`, coordinar la sesión piloto opcional con consentimiento explícito y abordar los requisitos previos de arquitectura y auditoría antes de evaluar un paso a Mainnet.

## Enlaces y evidencia

- **Release integrado en `main` (PR #18):** https://github.com/viniciorm/culturago-stellar/pull/18
- **SHA desplegado en DEV (`main`):** [`a31bdbc91ea56d430fcd7e530b948974ad0038a6`](https://github.com/viniciorm/culturago-stellar/commit/a31bdbc91ea56d430fcd7e530b948974ad0038a6) *(imagen OCI `sha256:02b6d8b1ecc28dca69c0ba3814e16b39fa2f475ee19d16b713a591892eea5990`)*
- **CI del release en `main`:** https://github.com/viniciorm/culturago-stellar/actions/runs/46698716614
- **Entorno DEV:** https://dev.culturago.cl
- **Pasaporte público en DEV:** https://dev.culturago.cl/p/camila-danzante-sintetica
- **Fichas verificables sin sesión en DEV:** [`cg2_5bjYVuqiWWw0JEWP` (D2)](https://dev.culturago.cl/credentials/cg2_5bjYVuqiWWw0JEWP) · [`cg2_qrxLiD7HACX_RFd7` (D3)](https://dev.culturago.cl/credentials/cg2_qrxLiD7HACX_RFd7) · [`cg2_bcNUtw-vqL9a_htS` (D4)](https://dev.culturago.cl/credentials/cg2_bcNUtw-vqL9a_htS)
- **Transacciones confirmadas en Stellar Testnet:** [`a11f5c4c...1073f1` (ledger 5887587)](https://stellar.expert/explorer/testnet/tx/a11f5c4c81ae80db6fb7b9d6f73290fb3cb82085606568ce25954f35db1073f1) · [`50b9132c...e5654a` (ledger 5940289)](https://stellar.expert/explorer/testnet/tx/50b9132ce5adfe4f699814e332067863756d45efc7e3f5b511736bd6c1e5654a) · [`02a703cc...a7e8d9` (ledger 6027319)](https://stellar.expert/explorer/testnet/tx/02a703ccc1a35b5491abe2d4f9ae9c9960e8f46822e70cc76daf987ea0a7e8d9)
- **Matriz y respaldos RPC de credenciales:** [`v2-d4-credential-matrix.md`](../evidence/v2-d4-credential-matrix.md) · [`v2-d4-rpc-tx-d2-5887587.json`](../evidence/v2-d4-rpc-tx-d2-5887587.json) · [`v2-d4-rpc-tx-d3-5940289.json`](../evidence/v2-d4-rpc-tx-d3-5940289.json) · [`v2-d4-rpc-tx-d4-6027319.json`](../evidence/v2-d4-rpc-tx-d4-6027319.json)
- **Diagnósticos D3 y revisión defensiva de contratos:** [`v2-d4-d3-followup-diagnostics.json`](../evidence/v2-d4-d3-followup-diagnostics.json) · [`v2-d4-defensive-contract-review.md`](../evidence/v2-d4-defensive-contract-review.md)
- **Verificación de despliegue y regresión del release D4:** [`v2-d4-release-verification.json`](../evidence/v2-d4-release-verification.json)
- **Video demo D4 (≤ 3:00):** *pendiente de edición y enlace público antes de publicar en `main`*.
- **Post semanal en X:** *pendiente de publicación y enlace directo antes de publicar en `main`*.
