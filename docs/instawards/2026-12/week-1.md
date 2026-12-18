# Week 1 · D1 · Registro Soroban V2.1 y compatibilidad

*Programa Instawards Stellar Chile · Cohorte diciembre 2026 · Entregable D1*

## Resumen

CulturaGO implementó, probó y desplegó en Stellar Testnet una instancia nueva y aislada del registro `CulturalCredentialRegistry` V2.1 (`CCHDHMNFK6QORG4IQHTH37ETGHZKHIXTXHCRYLKP7JXQVMQ5U67PNF6Y`), habilitando el reemplazo atómico de credenciales de participación (`participant`, código `101`, `hash_schema = 2`) con vínculos persistentes bidireccionales mientras conserva intacta la verificación pública sin sesión de las tres credenciales de noviembre sobre su contrato V2 original (`CBKX6WIZ25IKKPHIDSTEPLLLMQMRK3DFO5UD3H5YZVXJZ452JNIYHYW6`).

- **Base de arranque (`main`):** [`98f4d1e0886cf2796d4bdae2b807b4274e12a58d`](https://github.com/viniciorm/culturago-stellar/commit/98f4d1e0886cf2796d4bdae2b807b4274e12a58d)
- **SHA del código de contrato desplegado:** `a68bb5e806118c26c9ee8fadf2f396011362eb7a`
- **Artefacto WASM V2.1 optimizado:** `19.715` bytes · SHA-256 `8ea974d87c0b47eb153f48a1b1473fcbf256942195b288448f1a66ee3346420d` (`rustc 1.92.0`, `Stellar CLI 28.1.0` local / `27.1.0` en CI; huella verificada en el footprint de instancia on-chain)

## Cambios

### Agregado

- Entrada `replace_credential(operator, original_id, successor_id, metadata_hash)` y consultas `get_successor(credential_id)` y `get_predecessor(credential_id)` en `contracts/cultural-credential-registry/src/lib.rs`, junto con el evento indexable `CredentialReplaced`.
- En una sola invocación atómica, `replace_credential` verifica rol `issuer`, firma del operador y vínculo activo `IssuerOperator` para el emisor del registro original, deriva `issuer_id`, `subject_id`, `event_id`, `credential_type` (`101`), `hash_schema` (`2`) y `V2Scope` desde la credencial original, emite la credencial corregida y persiste `Successor(original) -> successor` y `Predecessor(successor) -> original`.
- Suite ampliada de pruebas de contrato en `contracts/cultural-credential-registry/src/test.rs` cubriendo autorización por emisor (`Unauthorized`, `IssuerOperatorNotLinked` con rol global de otro emisor y ausencia de firma), reintento idempotente sin nuevo `token_id` ni eventos duplicados, rechazo de un segundo sucesor distinto (`AlreadyReplaced`), rechazo de reemplazo sobre credencial revocada (`AlreadyRevoked`), rechazo de revocación posterior sobre credencial ya reemplazada y preservación íntegra del estado ante cada operación rechazada.
- Ejecutor determinista y libre de exposición de semillas (`scripts/deploy-and-verify-d1-v21-testnet.mjs`) y respaldos JSON-RPC versionados en `docs/evidence/2026-12/`.

### Corregido

- Se consolidó `operator.require_auth()` una sola vez por marco de entrada en `replace_credential` (evitando doble solicitud de autorización al delegar en `issue_internal`).
- `verify_credential` ahora verifica que la credencial no tenga un vínculo `Successor` activo además de `!record.revoked`, de modo que una credencial reemplazada deja de validar como activa mientras conserva su registro histórico y su puntero al sucesor.

## Registro V2.1 y reemplazo atómico en Stellar Testnet

- **Contrato V2.1 desplegado (instancia separada):** [`CCHDHMNFK6QORG4IQHTH37ETGHZKHIXTXHCRYLKP7JXQVMQ5U67PNF6Y`](https://stellar.expert/explorer/testnet/contract/CCHDHMNFK6QORG4IQHTH37ETGHZKHIXTXHCRYLKP7JXQVMQ5U67PNF6Y)
- **Contrato V2 de noviembre preservado:** [`CBKX6WIZ25IKKPHIDSTEPLLLMQMRK3DFO5UD3H5YZVXJZ452JNIYHYW6`](https://stellar.expert/explorer/testnet/contract/CBKX6WIZ25IKKPHIDSTEPLLLMQMRK3DFO5UD3H5YZVXJZ452JNIYHYW6)
- **Emisor sintético configurado:** `Agrupación Danza Viva Sintética` (`d1000001-0000-4000-8000-000000000001`, `issuer_id = 52e41ff0dbdf47573f9743c586363426126b458ee8471cf32069abd87c9bb96f`)
- **Cuentas Testnet autorizadas (distintas):** Admin `GBXGC46MI24BK4A4MMCLBVOB5ZJHTLGN37EJWBJB26M2UTCRZKJMMTXL` · Operador vinculado `GA5PR7FSYR3U4UQEMAFHBZ5VASPIXZLUKCGCURP6V3SGIJJLW2XB7NGL` (`is_issuer_operator == true`)

### Transacciones confirmadas en Stellar Testnet

| Paso | Operación | Hash de transacción | Ledger | Enlace Stellar Expert |
|---|---|---|---:|---|
| 1 | `upload_contract_wasm` (`19.715` B) | `07d0af00d35537f8ac718f66856e192ad66024a906b0a341257e24a9406d534e` | `6263760` | [Ver tx](https://stellar.expert/explorer/testnet/tx/07d0af00d35537f8ac718f66856e192ad66024a906b0a341257e24a9406d534e) |
| 2 | `create_custom_contract` (V2.1) | `e05a7eda51c183dc460df810ee326087c40a51f0042dd816c3590489c77262c8` | `6263761` | [Ver tx](https://stellar.expert/explorer/testnet/tx/e05a7eda51c183dc460df810ee326087c40a51f0042dd816c3590489c77262c8) |
| 3 | `link_issuer_operator` (`issuer_id`, `operator`) | `5c31e9f6d42659205b972bba995e9b0637b46eb6c6991e57084f89002271ebd4` | `6263762` | [Ver tx](https://stellar.expert/explorer/testnet/tx/5c31e9f6d42659205b972bba995e9b0637b46eb6c6991e57084f89002271ebd4) |
| 4 | `issue_credential_v2` — Credencial sintética **A** (`cg2_dec26d1sintA0001`) | `21fef1e5c2abcab71aab7f26f91447b0a3cfdda9ffbb4aec32d4870b91dcefb0` | `6263763` | [Ver tx](https://stellar.expert/explorer/testnet/tx/21fef1e5c2abcab71aab7f26f91447b0a3cfdda9ffbb4aec32d4870b91dcefb0) |
| 5 | `replace_credential` — Reemplazo atómico **A → B** (`cg2_dec26d1sintB0002`) | `7936a5c7ff77ec5f00e166fdfd0cac551c0ea98a3ec6d7a52ce2cc66ffbe1284` | `6263764` | [Ver tx](https://stellar.expert/explorer/testnet/tx/7936a5c7ff77ec5f00e166fdfd0cac551c0ea98a3ec6d7a52ce2cc66ffbe1284) |

### Lectura RPC sin llaves de los registros A y B (`DEC26-D1-SINT-001`)

Participación sintética compartida: `d1261202-0000-4000-8000-000000000002` (`scope_id = c32180da9cac5c09d6dad1c71e0ca42080c04498ae22a0c44c22c8154800a466`, `subject_id = 4f07bd3e09d21c13371c9b98a9b17b0dc1fb315e7debe9d4b256ef673929b21b`, `event_id = 179112545d42764691704d2f496f57924fc18141c8ca9a5a19ca4d57c5e56cf7`).

| Campo leído en Soroban RPC | Credencial original **A** (`cg2_dec26d1sintA0001`) | Credencial corregida **B** (`cg2_dec26d1sintB0002`) |
|---|---|---|
| `credential_id` (32 B hex) | `0bcf261ec3ffdd717f5f0ab102db6f04776ed01e174d38e158079bcf743b017f` | `8dd306f1a663899d4c8d14e5aac7f105b9b04228790670025fc5fc41faa48a8e` |
| `token_id` / `issued_ledger` | `1` · ledger `6263763` | `2` · ledger `6263764` |
| `credential_type` / `hash_schema` | `101` (`participant`) · `2` | `101` (`participant`) · `2` |
| `get_v2_scope` | `c32180da9cac5c09d6dad1c71e0ca42080c04498ae22a0c44c22c8154800a466` | `c32180da9cac5c09d6dad1c71e0ca42080c04498ae22a0c44c22c8154800a466` |
| `metadata_hash` (SHA-256 JCS) | `873084959e076bdc33f4a547e014989505b1fe91ead8ef94deaadb0a89524add` | `38ad89e91470fa983d6efea1024290ae819e63a31d36786416656b228f10bb0e` |
| `revoked` | `false` | `false` |
| `get_successor` | `Some(8dd306f1...8a8e)` (**apunta a B**) | `None` |
| `get_predecessor` | `None` | `Some(0bcf261e...017f)` (**apunta a A**) |
| `verify_credential(..., 2)` | `false` *(antes del reemplazo: `true`)* | `true` |
| **Estado derivado en registro** | **Reemplazada (`replaced`)** | **Activa (`active`)** |

## Compatibilidad de noviembre tras el despliegue de V2.1

Verificación ejecutada en contexto de navegador limpio sin sesión (`0` cookies, `/api/auth/me` no autenticado) y contrastada por RPC directo contra el contrato V2 original (`CBKX6WIZ25IKKPHIDSTEPLLLMQMRK3DFO5UD3H5YZVXJZ452JNIYHYW6`) después del despliegue de V2.1:

| # | Ficha pública (sin sesión) | Hito / Código | HTTP | Contrato verificado en UI y RPC | Coincidencia digest (32/32 B) | Resultado visible de integridad |
|---|---|---|---:|---|---|---|
| 1 | [`cg2_5bjYVuqiWWw0JEWP`](https://dev.culturago.cl/credentials/cg2_5bjYVuqiWWw0JEWP) | D2 · `D1-SINT-003` (`token_id=1`, ledger `5887587`) | `200` | `CBKX6WIZ...JNIYHYW6` | `b6cb7b4e...77ac` == `b6cb7b4e...77ac` | `Integridad confirmada en Stellar Testnet` |
| 2 | [`cg2_qrxLiD7HACX_RFd7`](https://dev.culturago.cl/credentials/cg2_qrxLiD7HACX_RFd7) | D3 · `D3-SINT-001` (`token_id=2`, ledger `5940289`) | `200` | `CBKX6WIZ...JNIYHYW6` | `47091797...01e7` == `47091797...01e7` | `Integridad confirmada en Stellar Testnet` |
| 3 | [`cg2_bcNUtw-vqL9a_htS`](https://dev.culturago.cl/credentials/cg2_bcNUtw-vqL9a_htS) | D4 · `D4-SINT-001` (`token_id=3`, ledger `6027319`) | `200` | `CBKX6WIZ...JNIYHYW6` | `32cceb2c...b523` == `32cceb2c...b523` | `Integridad confirmada en Stellar Testnet` |

## Pruebas y reproducción

- **Contratos Soroban (`pnpm contracts:lint` y `pnpm contracts:test`):** `0` advertencias en `cargo fmt --check` y `clippy`; **`59/59` pruebas aprobadas** (`36` en `cultural-credential-registry` y `23` en `cultural-entity-registry`).
- **Compilación WASM (`pnpm contracts:build`):** `cultural_credential_registry.wasm` (`19.715` bytes, SHA-256 `8ea974d87c0b47eb153f48a1b1473fcbf256942195b288448f1a66ee3346420d`, `21` funciones exportadas).
- **Aplicación (`pnpm typecheck` y `pnpm lint --max-warnings=0`):** aprobados con `0` errores y `0` advertencias.

```bash
pnpm typecheck
pnpm lint --max-warnings=0
pnpm contracts:lint
pnpm contracts:test
pnpm contracts:build
# Prevalidación sin mutaciones en Testnet:
node scripts/deploy-and-verify-d1-v21-testnet.mjs
```

## Bloqueos y aprendizajes

1. **Autorización única por marco Soroban:** al invocar `issue_internal` desde `replace_credential`, una segunda llamada a `operator.require_auth()` en el mismo marco disparaba error de autorización duplicada en `soroban-sdk`; concentrar `require_auth()`, validación de rol `issuer` y vínculo `IssuerOperator` en la entrada pública resolvió el fallo manteniendo intacta la seguridad de `issue_credential` e `issue_credential_v2`.
2. **Semántica de `verify_credential` ante reemplazo:** conservar `revoked = false` en la credencial reemplazada distingue con precisión un reemplazo administrativo de una revocación disciplinaria o de invalidez total, pero exigía que `verify_credential` comprobara también la ausencia de `Successor(id)` para no reportar como activa una credencial ya sustituida.
3. **Aislamiento entre registros V2 y V2.1:** desplegar V2.1 como contrato independiente sin sobrescribir `NEXT_PUBLIC_CREDENTIAL_REGISTRY_CONTRACT_ID` permitió demostrar el reemplazo atómico en Testnet sin alterar la configuración ni las lecturas públicas en vivo de las tres credenciales de noviembre.

## Próximos pasos (Week 2 / D2)

Integrar revocación y reemplazo con preajustes en el flujo de `/organizer`, persistir cada operación antes del envío, reconciliar PostgreSQL únicamente tras confirmación y lectura concordante del registro V2.1, e incorporar sesiones demo aisladas, firmante dedicado, envíos serializados y cuotas por sesión y por día.

## Enlaces y evidencia

- **Pull Request D1 (PR #24):** https://github.com/viniciorm/culturago-stellar/pull/24
- **CI de la rama D1 (GitHub Actions):** https://github.com/viniciorm/culturago-stellar/actions/workflows/ci.yml?query=branch%3Afeat%2Finstawards-dec-d1-v21
- **Checklist del sprint:** [`checklist.md`](checklist.md)
- **Evidencia maestra de despliegue V2.1 y reemplazo A → B:** [`v21-d1-deployment-and-replacement.json`](../../evidence/2026-12/v21-d1-deployment-and-replacement.json)
- **Respaldo RPC transacción emisión A (ledger `6263763`):** [`v21-d1-rpc-tx-issue-a.json`](../../evidence/2026-12/v21-d1-rpc-tx-issue-a.json)
- **Respaldo RPC transacción reemplazo atómico A → B (ledger `6263764`):** [`v21-d1-rpc-tx-replace-a-to-b.json`](../../evidence/2026-12/v21-d1-rpc-tx-replace-a-to-b.json)
- **Lecturas RPC sin llaves de A, B y vínculos bidireccionales:** [`v21-d1-rpc-readback-a-and-b.json`](../../evidence/2026-12/v21-d1-rpc-readback-a-and-b.json)
- **Regresión sin sesión de las tres credenciales de noviembre:** [`v21-d1-november-v2-regression.json`](../../evidence/2026-12/v21-d1-november-v2-regression.json) · [`v2-d4-credential-matrix.md`](../../evidence/v2-d4-credential-matrix.md)
- **Carpeta Google Drive Week 1 (capturas y bitácora):** https://drive.google.com/drive/folders/1EC83REorwMGf1VLz7U4AaS-OwL9Xr-3o

## Envío en Stellar Passport

CulturaGO envió el changelog, el [video de la demo](https://drive.google.com/file/d/1XfdPb-Wu4o2kYtDWyweAyPNUmYrcmuZ0/view) y la [publicación en X](https://x.com/blakyto/status/2133311963354497056) el 16 de diciembre de 2026.
