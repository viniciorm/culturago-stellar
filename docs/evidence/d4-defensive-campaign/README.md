# Artefactos y configuración de campaña defensiva D4

Este directorio conserva en el repositorio las configuraciones exactas, reportes crudos saneados, salidas de auditoría de dependencias y el análisis estático/binario de `SEC-004` correspondientes a la revisión defensiva del [PR #18](https://github.com/viniciorm/culturago-stellar/pull/18) (`SHA` de código `16df297a35709bf951c8d1676f054ffb2638357b`).

## Contenido versionado

| Archivo | Descripción |
|---|---|
| [`kuyfi-replay-7fn.config.json`](./kuyfi-replay-7fn.config.json) | Configuración `simulate-only` (`seed: 42`, `maxVectors: 100`) que replica las 7 funciones de la campaña del 2026-11-15 sobre el canario sintético `CBJKJVML...` |
| [`kuyfi-replay-7fn.report.json`](./kuyfi-replay-7fn.report.json) | Reporte crudo generado por `Kuyfi 0.2.0` (`kyf-20261130T171414Z-6db73ad0`, `0` hallazgos, `blockedSends: 0`, `exit 3` por 2 vectores `NOT_EVALUATED`) |
| [`kuyfi-replay-7fn.stdout.log`](./kuyfi-replay-7fn.stdout.log) | Bitácora de consola de la réplica de 7 funciones |
| [`kuyfi-expanded-17fn.config.json`](./kuyfi-expanded-17fn.config.json) | Configuración `simulate-only` (`seed: 42`, `maxVectors: 250`) ampliada a las 17 funciones invocables de `cultural-credential-registry` con contexto público de roles y `knownValues` |
| [`kuyfi-expanded-17fn.report.json`](./kuyfi-expanded-17fn.report.json) | Reporte crudo generado por `Kuyfi 0.2.0` (`kyf-20261130T171709Z-803d07ce`, `103` vectores ejecutados, `0` hallazgos, `blockedSends: 0`, `exit 3` por 7 vectores `NOT_EVALUATED`) |
| [`kuyfi-expanded-17fn.stdout.log`](./kuyfi-expanded-17fn.stdout.log) | Bitácora de consola de la campaña ampliada de 17 funciones |
| [`enforcing-rpc-matrix.json`](./enforcing-rpc-matrix.json) | Resultados de los 23 casos `simulateTransaction` con `authMode: "enforce"` sobre `CBJKJVML...` (`0` transacciones emitidas, `0` llamadas a Friendbot) |
| [`rust-supply-chain.json`](./rust-supply-chain.json) | Salida estructurada de `cargo audit --file contracts/Cargo.lock --json` y verificación de grafos `cargo tree` |
| [`sec-004-heapless-static-analysis.json`](./sec-004-heapless-static-analysis.json) | Evidencia completa en 4 capas (código fuente, alcance de `stellar-strkey`, símbolos WASM sin `strip` + DWARF `debug=2`, e inspección de binarios desplegados en Testnet) que demuestra que `SEC-004` (`heapless 0.8.0`) **no es alcanzable ni se enlaza en WASM** |

## Comandos portables de reproducción

> **Regla operativa:** Nunca ejecutar campañas contra el contrato operativo de credenciales (`CBKX6WIZ25IKKPHIDSTEPLLLMQMRK3DFO5UD3H5YZVXJZ452JNIYHYW6`). Mantener siempre `limits.mode = "simulate-only"` sobre el canario sintético aislado (`CBJKJVMLTOMSSSEK6YIF6K4PO2LNABDZH3ZQZGD5D4TC62YRWEXX6YSZ`).

### 1. Campañas `Kuyfi 0.2.0` (`2da3200780f83aee626e90c441f312d1f847e5c4`)

```bash
# En un directorio temporal aislado, con kuyfi v0.2.0 compilado:
kuyfi CBJKJVMLTOMSSSEK6YIF6K4PO2LNABDZH3ZQZGD5D4TC62YRWEXX6YSZ \
  --json \
  --config docs/evidence/d4-defensive-campaign/kuyfi-replay-7fn.config.json

kuyfi CBJKJVMLTOMSSSEK6YIF6K4PO2LNABDZH3ZQZGD5D4TC62YRWEXX6YSZ \
  --json \
  --config docs/evidence/d4-defensive-campaign/kuyfi-expanded-17fn.config.json
```

### 2. Matriz RPC en modo `enforce` (0 broadcasts, 0 Friendbot)

```bash
node scripts/run-d4-enforcing-rpc-matrix.mjs \
  --out /tmp/enforcing-rpc-matrix.repro.json
```

### 3. Pruebas nativas Soroban, `clippy` y auditoría de dependencias

```bash
cargo test --locked --workspace --manifest-path contracts/Cargo.toml
cargo clippy --locked --workspace --all-targets --manifest-path contracts/Cargo.toml -- -D warnings
cargo audit --file contracts/Cargo.lock --json
cargo tree --manifest-path contracts/Cargo.toml --locked --edges normal --target wasm32v1-none
```

### 4. Compilación WASM sin `strip` + DWARF para verificar ausencia de `heapless` y `stellar_strkey`

```bash
SOROBAN_SDK_BUILD_SYSTEM_SUPPORTS_SPEC_SHAKING_V2=1 \
  cargo build --locked --workspace --manifest-path contracts/Cargo.toml \
  --target wasm32v1-none --release \
  --target-dir /tmp/culturago-wasm-unstripped \
  --config 'profile.release.strip="none"' \
  --config 'profile.release.debug=2'
```
