# Revisión defensiva de contratos Soroban: D4 (PR #18)

- **SHA revisado:** `16df297a35709bf951c8d1676f054ffb2638357b` (rama `feat/week-4-d4-release`, [PR #18](https://github.com/viniciorm/culturago-stellar/pull/18))
- **Paridad de `contracts/`:** 0 archivos cambiados frente a `e1888f39`, la base de la campaña del 2026-11-15.
- **Fecha:** 2026-11-30
- **Dictamen:** **PARCIAL**. Esto no es una auditoría aprobada ni prueba que no haya vulnerabilidades.
- **Datos completos:** [`v2-d4-defensive-contract-review.json`](./v2-d4-defensive-contract-review.json)

## Salvaguardas

| Control | Resultado |
|---|---|
| Contrato operativo `CBKX6WIZ…YHYW6` | No se invocó |
| Entity registry Testnet `CBUUMXY7…JQGO` | Solo se leyó su WASM |
| Transacciones enviadas a contratos | 0 |
| Cuentas Friendbot | 2: las cuentas relay desechables que crea Kuyfi. La matriz enforcing no usó ninguna |
| DEV `CULTURAGO_ALLOW_TESTNET_MUTATIONS` | `false`, sin cambios |
| Secretos persistidos | 0 (búsqueda `S[A-Z2-7]{55}`) |

## Paridad de WASM (lectura en Testnet)

- Canario sintético `CBJKJVML…6YSZ`: SHA-256 `263e95ee…9f21`, 17 545 bytes. Es idéntico al WASM operativo.
- Entity registry `CBUUMXY7…JQGO`: SHA-256 `76f229bf…a941`, 13 346 bytes. Coincide con `testnet-manifest.json`.

## Kuyfi 0.2.0 (`2da32007`), modo simulate-only, semilla 42

| Corrida | Funciones | Hallazgos C/H/M/L | Envíos bloqueados | Exit | Motivo |
|---|---|---|---|---|---|
| Réplica de la campaña del 15-nov | 7 | 0/0/0/0 | 0 | 3 | 2 vectores no evaluados (`UNAUTHORIZED_ADDR_CALL` en link/unlink) |
| Ampliada | 17 | 0/0/0/0 | 0 | 3 | 7 no evaluados; `accept_admin_transfer` sin invocaciones |

En la corrida ampliada, Kuyfi no evaluó `UNAUTHORIZED_ADDR_CALL` en grant_issuer, grant_revoker, is_issuer_operator, link_issuer_operator y unlink_issuer_operator, ni `UNAUTHORIZED_CALL` y `SELF_CALL_ATTACK` en transfer_admin.

## Matriz enforcing propia (`simulateTransaction`, `authMode: enforce`)

Se corrió contra el canario sintético: 23 casos, **20 confirmados, 3 inconclusos y 0 inesperados**.

- **Lectura pública y verificación V2:** el canario verifica con el digest correcto y rechaza un digest alterado o un esquema distinto. `get_v2_scope` y `is_issuer_operator` responden lo esperado.
- **Alcance del emisor:** `link_issuer_operator` y `unlink_issuer_operator` rechazan sin firma y con firma ajena (`Error(Auth, InvalidAction)`). Esto cierra la brecha SEC-003 del 15-nov para esas funciones.
- **Administración:** `grant_issuer`, `grant_revoker`, `allow_hash_schema` y `transfer_admin` rechazan sin firma del admin. `accept_admin_transfer` falla con `#2200 NoPendingTransfer`.
- **Emisión V2:** `issue_credential_v2` rechaza a un operador vinculado sin firma y con firma falsificada.
- **Revocación:** `revoke_credential` rechaza a un operador vinculado sin firma y con firma falsificada.
- **Inconclusos (3):** con un firmante efímero válido, se esperaba rechazo por rol (`#1`) en emisión y revocación, y `#4 NotFound` en la revocación de un ID inexistente. Ninguno es una falla del contrato: el host rechazó antes, porque la cuenta efímera no existe en el ledger y no se fondeó para no mutar Testnet. Esos controles se cubren solo con pruebas nativas.

## Pruebas nativas (Soroban `Env`)

- `cargo test --locked --workspace`: credential **33/33** y entity **23/23**.
- `cargo clippy --locked --workspace --all-targets -- -D warnings`: sin advertencias.
- Cubren rol sin vínculo, vínculo sin rol, alcance no transferible entre emisores, roles emisor/revocador disjuntos, historial de revocación y reemisión V2, unicidad V2 (incluida la familia 103), autorización real sin mocks (`v2_requires_signature…`, `register_requires_operator_auth`) y expiración de la transferencia de admin.

## Hallazgos

| ID | Estado | Severidad | Resumen |
|---|---|---|---|
| SEC-001 | Sin cambios | Baja (host) | `crypto-bigint 0.5.5`, RUSTSEC-2026-0387. Solo en el host de pruebas; ausente del WASM |
| SEC-002 | Sin cambios | Info | `paste 1.0.15` sin mantenimiento. Solo en el host |
| SEC-003 | Cerrado parcialmente | Brecha de cobertura | La matriz enforcing cubre link/unlink/grant/transfer. Sigue sin evaluar `SELF_CALL_ATTACK` |
| SEC-004 | **Nuevo** | Baja, alcanzabilidad no determinada | `heapless 0.8.0`: 9 avisos *unsound* (RUSTSEC-2026-0574 a 0582). Llega por `soroban-sdk 26.1.1` → `stellar-strkey 0.0.16` y **está en el árbol wasm32v1-none**. La corrección depende de upstream |
| SEC-005 | Nuevo | Info (host) | `curve25519-dalek`, RUSTSEC-2026-0620 (backend AVX-512). Solo en el host |
| SEC-006 | Nuevo | Info | `chrono 0.4.45` sin mantenimiento. Solo en el host |
| OBS-001 | Diseño | Info | En `revoke_credential`, `NotFound` se evalúa antes que el rol, así que un firmante sin rol puede saber si un ID existe. No hay fuga material: los registros ya son públicos |

## Sin cubrir

1. Fuzzing de argumentos `BytesN<32>` y `Option<BytesN<32>>`: Kuyfi 0.2.0 no los admite.
2. Casos positivos de control en red (emisión, revocación o vínculo exitosos): las claves del canario se descartaron el 09-nov.
3. Rechazo por rol (`#1`) y orden `NotFound` en red: quedaron inconclusos, cubiertos solo con pruebas nativas.
4. `cultural-entity-registry` en red: no tiene canario sintético separado. Está cubierto con 23 pruebas nativas y paridad de WASM.
5. `SELF_CALL_ATTACK` de `transfer_admin`.
6. Scout: no está instalado.
7. Alcanzabilidad de `heapless` en el WASM desplegado (SEC-004).

## Reproducción

Los scripts aislados están fuera del repo, en el directorio scratch de la sesión:

- `run-kuyfi-campaigns.mjs`
- `run-enforcing-rpc-matrix.mjs`
- `supply-chain.mjs`
- `build-evidence.mjs`

La configuración de Kuyfi usa `limits.mode = "simulate-only"`, cuyo `CampaignServer.sendTransaction` lanza `SimulateOnlyViolation`.
