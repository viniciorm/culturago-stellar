# Revisión defensiva de contratos Soroban: D4 (PR #18)

- **SHA de código revisado:** `16df297a35709bf951c8d1676f054ffb2638357b` (rama `feat/week-4-d4-release`, [PR #18](https://github.com/viniciorm/culturago-stellar/pull/18))
- **Paridad de `contracts/`:** 0 archivos cambiados frente a `e1888f39`, base de la campaña del 2026-11-15.
- **Fecha:** 2026-11-30 (actualizado el 2026-12-01 con cierre estático/binario de `SEC-004` y preservación en repo de artefactos de campaña)
- **Dictamen:** **PARCIAL**. Esto no es una auditoría aprobada ni prueba que no haya vulnerabilidades.
- **Datos consolidados:** [`v2-d4-defensive-contract-review.json`](./v2-d4-defensive-contract-review.json)
- **Directorio de configuraciones, reportes crudos y análisis `SEC-004`:** [`./d4-defensive-campaign/`](./d4-defensive-campaign/README.md)

## Salvaguardas

| Control | Resultado |
|---|---|
| Contrato operativo `CBKX6WIZ…YHYW6` | No se invocó |
| Entity registry Testnet `CBUUMXY7…JQGO` | Solo se leyó su WASM |
| Transacciones enviadas a contratos | 0 |
| Cuentas Friendbot | 2: cuentas relay desechables creadas internamente por Kuyfi. La matriz enforcing no usó ninguna |
| DEV `CULTURAGO_ALLOW_TESTNET_MUTATIONS` | `false`, sin cambios |
| Secretos o rutas locales persistidos | 0 (verificado contra `S[A-Z2-7]{55}` y rutas de usuario) |

## Paridad de WASM (lectura en Testnet)

- Canario sintético `CBJKJVML…6YSZ`: SHA-256 `263e95eec2f6eaacff362267bd2cdd4c1c55bc4584dac044c9049e33b1cb9f21`, 17 545 bytes (`77` funciones definidas, `29` imports, `22` exports). Es idéntico byte a byte al WASM operativo (`CBKX6WIZ…YHYW6`).
- Entity registry `CBUUMXY7…JQGO`: SHA-256 `76f229bf36817460e7eff531e8cc8b7967d3d419365edc2d8bd630298443a941`, 13 346 bytes (`56` funciones definidas, `22` imports, `14` exports). Coincide con [`../manifests/testnet-manifest.json`](../manifests/testnet-manifest.json).

## Kuyfi 0.2.0 (`2da32007`), modo `simulate-only`, semilla 42

| Corrida | Configuración en repo | Reporte crudo en repo | Funciones | Hallazgos C/H/M/L | Envíos bloqueados | Exit | Motivo |
|---|---|---|---|---|---|---|---|
| Réplica 15-nov | [`kuyfi-replay-7fn.config.json`](./d4-defensive-campaign/kuyfi-replay-7fn.config.json) | [`kuyfi-replay-7fn.report.json`](./d4-defensive-campaign/kuyfi-replay-7fn.report.json) | 7 | 0/0/0/0 | 0 | 3 | 2 vectores no evaluados (`UNAUTHORIZED_ADDR_CALL` en link/unlink) |
| Ampliada | [`kuyfi-expanded-17fn.config.json`](./d4-defensive-campaign/kuyfi-expanded-17fn.config.json) | [`kuyfi-expanded-17fn.report.json`](./d4-defensive-campaign/kuyfi-expanded-17fn.report.json) | 17 | 0/0/0/0 | 0 | 3 | 7 no evaluados; `accept_admin_transfer` sin invocaciones |

Las bitácoras de consola están conservadas en [`kuyfi-replay-7fn.stdout.log`](./d4-defensive-campaign/kuyfi-replay-7fn.stdout.log) y [`kuyfi-expanded-17fn.stdout.log`](./d4-defensive-campaign/kuyfi-expanded-17fn.stdout.log).

## Matriz enforcing propia (`simulateTransaction`, `authMode: enforce`)

- **Artefacto conservado:** [`./d4-defensive-campaign/enforcing-rpc-matrix.json`](./d4-defensive-campaign/enforcing-rpc-matrix.json)
- **Script portable de reproducción:** [`../../scripts/run-d4-enforcing-rpc-matrix.mjs`](../../scripts/run-d4-enforcing-rpc-matrix.mjs)

Se corrió contra el canario sintético: 23 casos, **20 confirmados, 3 inconclusos y 0 inesperados**.

- **Lectura pública y verificación V2:** el canario verifica con el digest correcto y rechaza un digest alterado o un esquema distinto. `get_v2_scope` y `is_issuer_operator` responden lo esperado.
- **Alcance del emisor:** `link_issuer_operator` y `unlink_issuer_operator` rechazan sin firma y con firma ajena (`Error(Auth, InvalidAction)`). Cierra la brecha `SEC-003` del 15-nov para esas funciones.
- **Administración:** `grant_issuer`, `grant_revoker`, `allow_hash_schema` y `transfer_admin` rechazan sin firma del admin. `accept_admin_transfer` falla con `#2200 NoPendingTransfer`.
- **Emisión V2 y revocación:** `issue_credential_v2` y `revoke_credential` rechazan a un operador vinculado sin firma y con firma falsificada.
- **Inconclusos (3):** con un firmante efímero válido (`v2-03`, `rev-03`, `rev-04`), el host rechazó en etapa `Auth` antes de llegar a `ensure_role (#1)` o `NotFound (#4)` porque la cuenta efímera no existe en el ledger y no se fondeó para no mutar Testnet. Esos controles quedan cubiertos por las pruebas nativas.

## Pruebas nativas (Soroban `Env`) y cadena de suministro

- `cargo test --locked --workspace`: credential **33/33** y entity **23/23**.
- `cargo clippy --locked --workspace --all-targets -- -D warnings`: sin advertencias.
- Salida de auditoría conservada en [`./d4-defensive-campaign/rust-supply-chain.json`](./d4-defensive-campaign/rust-supply-chain.json).

## Análisis estático y binario de `SEC-004` (`heapless 0.8.0`)

- **Artefacto detallado:** [`./d4-defensive-campaign/sec-004-heapless-static-analysis.json`](./d4-defensive-campaign/sec-004-heapless-static-analysis.json)
- **Resultado:** **DETERMINADO — NO ALCANZABLE (ni compilado, ni inlineado, ni enlazado en WASM).**

Se comprobó en cuatro capas independientes:

1. **Exclusión condicional `#[cfg(not(target_family = "wasm"))]` en código fuente:** ni `contracts/` (`cultural-credential-registry`, `cultural-entity-registry`) ni `stellar-access 0.7.2` tienen referencias a `heapless` o `stellar_strkey` (`0` ocurrencias). `soroban-sdk 26.1.1` declara `stellar-strkey = "=0.0.16"` en `[dependencies]` general de su `Cargo.toml` (por eso aparece en `cargo tree --target wasm32v1-none`), pero sus únicas referencias (`src/address.rs` líneas 42–69 y `src/muxed_address.rs` líneas 59–90, dentro de `Debug::fmt`) están compiladas exclusivamente bajo `#[cfg(not(target_family = "wasm"))]`. En `wasm32v1-none`, `Debug::fmt` solo emite literales estáticos (`"Address(..)"` / `"MuxedAddress(..)"`).
2. **Disjunción de tipos y métodos dentro de `stellar-strkey 0.0.16`:** incluso en compilaciones nativas de host, `stellar-strkey 0.0.16` (`heapless` con `default-features = false`) importa únicamente `heapless::Vec<u8, N>` y `heapless::String<N>`, invocando `new`, `push`, `extend_from_slice`, `resize_default`, `from_slice`, `push_str` y `from_utf8_unchecked`. No importa ni invoca ninguno de los módulos/métodos afectados por `RUSTSEC-2026-0574`..`0582` (`SortedLinkedList`, `spsc::Spsc`, `IndexMap`, `Deque`, `HistoryBuf`, `vec::IntoIter::drop` ni `pool`). Adicionalmente, `RUSTSEC-2026-0579` afecta solo a `>=0.9.2, <0.9.4`, `wasm32v1-none` es monohilo y `[profile.release]` fija `panic = "abort"` sin unwinding.
3. **Tabla de símbolos WASM (`name`) y secciones DWARF (`debug=2`) sin `strip`:** al compilar ambos contratos para `wasm32v1-none` con el perfil `release` LTO manteniendo `strip = "none"` y `debug = 2`, sobreviven `108` funciones nombradas en `cultural-credential-registry` (`29` imports + `79` definidas) y `81` en `cultural-entity-registry` (`22` imports + `59` definidas). `0` símbolos y `0` cadenas DWARF (`.debug_info`/`.debug_str`/`.debug_line`, que sí registran unidades inlineadas de `soroban-sdk-26.1.1` y `stellar-access-0.7.2`) corresponden a `heapless`, `stellar-strkey` o `data-encoding`.
4. **Inspección de los binarios WASM desplegados en Testnet:** los binarios activos en `CBJKJVML...`/`CBKX6WIZ...` (`17 545` bytes, `77` funciones definidas tras `experimental_spec_shaking_v2` de `stellar-cli 30.0.1`) y `CBUUMXY7...` (`13 346` bytes, `56` funciones definidas) conservan exactamente los mismos imports y exports, un subconjunto estricto de funciones definidas y `0` ocurrencias de `heapless` o `strkey`.

## Hallazgos consolidados

| ID | Estado | Severidad | Resumen |
|---|---|---|---|
| SEC-001 | Sin cambios | Baja (host) | `crypto-bigint 0.5.5`, `RUSTSEC-2026-0387`. Solo en `soroban-env-host` de pruebas; ausente de `wasm32v1-none` |
| SEC-002 | Sin cambios | Info (host) | `paste 1.0.15` sin mantenimiento (`RUSTSEC-2024-0436`). Solo proc-macro en host |
| SEC-003 | Cerrado parcialmente | Brecha de cobertura | La matriz enforcing cubre `link`/`unlink`/`grant`/`transfer`. Sigue sin evaluar `SELF_CALL_ATTACK` en red |
| SEC-004 | **Determinado: no alcanzable** | Info (inerte en WASM) | `heapless 0.8.0` (`RUSTSEC-2026-0574`..`0582`): excluido en compilación WASM por `#[cfg(not(target_family = "wasm"))]` en `soroban-sdk 26.1.1`; `0` símbolos y `0` entradas DWARF en WASM; tipos afectados tampoco usados en host por `stellar-strkey 0.0.16` |
| SEC-005 | Nuevo | Info (host) | `curve25519-dalek`, `RUSTSEC-2026-0620` (backend AVX-512). Solo en `soroban-env-host` |
| SEC-006 | Nuevo | Info (host) | `chrono 0.4.45` sin mantenimiento (`RUSTSEC-2026-0543`). Solo herramientas de host |
| OBS-001 | Diseño | Info | En `revoke_credential`, `NotFound (#4)` se evalúa antes que `REVOKER_ROLE (#1)` tras `operator.require_auth()`. Sin fuga material porque `get_credential` es público |

## Sin cubrir

1. Fuzzing de argumentos `BytesN<32>` y `Option<BytesN<32>>` en `Kuyfi 0.2.0` (tipos no soportados por su esquema de configuración).
2. Casos positivos de control firmados en red sobre el canario (`CBJKJVML...`), cuyas claves `admin`/`operator` se descartaron el 2026-11-09.
3. Rechazo por rol (`#1`) y orden `NotFound` (`#4`) en red: inconclusos por cuenta efímera no fondeada, cubiertos mediante pruebas nativas Rust.
4. `cultural-entity-registry` en red: sin canario sintético separado; cubierto con `23/23` pruebas nativas, `clippy` y paridad de WASM en Testnet.
5. `SELF_CALL_ATTACK` de `transfer_admin` y caso positivo de `accept_admin_transfer` en red.
6. Analizador estático `Scout` (`coinfabrik/scout`), no instalado en el entorno.

## Reproducción

Ver instrucciones portables y artefactos versionados en [`./d4-defensive-campaign/README.md`](./d4-defensive-campaign/README.md) y el ejecutor [`../../scripts/run-d4-enforcing-rpc-matrix.mjs`](../../scripts/run-d4-enforcing-rpc-matrix.mjs).
