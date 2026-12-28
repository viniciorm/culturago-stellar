# Week 3 · D3 · QR público y verificación independiente en Stellar

*Programa Instawards Stellar Chile · Cohorte diciembre 2026 · Entregable D3*

## Resumen

CulturaGO implementó, probó y desplegó en `https://dev.culturago.cl` el flujo público sin sesión de consulta por código QR y validador V2 / V2.1 (`/#verify-section`, `/verify`, `/credentials/[publicId]` y `/api/verify/[credentialId]`), leyendo directamente el almacenamiento persistente de Soroban en Stellar Testnet sin requerir login, wallet, passkey ni llaves de firma. Reutilizando los tres registros confirmados en D2 sobre el contrato V2.1 (`CCHDHMNFK6QORG4IQHTH37ETGHZKHIXTXHCRYLKP7JXQVMQ5U67PNF6Y`), el evaluador verifica la misma historia de extremo a extremo: **`A2` (`cg2_z19XOEQQXDwR-SRu`) figura `Activa`**, **`B1` (`cg2_t92YVjjT6w6HK56U`) figura `Revocada` conservando su huella SHA-256 íntegra (`32/32 bytes`)**, y **al abrir el QR original de `A1` (`cg2_-5piGh6w7-LrIjGr`) se muestra `Reemplazada` junto con el enlace directo a `B1` y el estado `Revocada` de `B1` confirmado mediante su propia lectura independiente en Soroban**, distinguiendo visualmente qué estado corresponde a cada credencial. Ante fallos de consulta a Stellar RPC, la interfaz alerta explícitamente que no fue posible confirmar el estado en Stellar (cubriendo también el fallo parcial donde se confirma el reemplazo de `A1` pero queda pendiente de verificación el estado actual de `B1`). Se entrega además la CLI de solo lectura (`pnpm verify:stellar` / `scripts/verify-credential-stellar-cli.mjs`) y la [guía RPC ejecutable](independent-verification-guide.md), preservando intacta la verificación sin sesión de las tres credenciales V2 de noviembre contra su contrato original (`CBKX6WIZ25IKKPHIDSTEPLLLMQMRK3DFO5UD3H5YZVXJZ452JNIYHYW6`).

- **Base de arranque del sprint (`main` D1):** [`98f4d1e0886cf2796d4bdae2b807b4274e12a58d`](https://github.com/viniciorm/culturago-stellar/commit/98f4d1e0886cf2796d4bdae2b807b4274e12a58d)
- **Base `main` actualizada de la rama D3 (tras merge de D2):** [`903d98b34ae79bc38d19868b36f5aa3db8884bba`](https://github.com/viniciorm/culturago-stellar/commit/903d98b34ae79bc38d19868b36f5aa3db8884bba)
- **SHA de aplicación desplegado y verificado en DEV (`https://dev.culturago.cl`):** `518bca32812309764df99fada35f9063d012ee31`
- **Contrato Soroban V2.1 (Testnet):** [`CCHDHMNFK6QORG4IQHTH37ETGHZKHIXTXHCRYLKP7JXQVMQ5U67PNF6Y`](https://stellar.expert/explorer/testnet/contract/CCHDHMNFK6QORG4IQHTH37ETGHZKHIXTXHCRYLKP7JXQVMQ5U67PNF6Y)
- **Contrato Soroban V2 de noviembre preservado (Testnet):** [`CBKX6WIZ25IKKPHIDSTEPLLLMQMRK3DFO5UD3H5YZVXJZ452JNIYHYW6`](https://stellar.expert/explorer/testnet/contract/CBKX6WIZ25IKKPHIDSTEPLLLMQMRK3DFO5UD3H5YZVXJZ452JNIYHYW6)

## Cambios

### Agregado

- **Validador público unificado V2 / V2.1 (`src/domain/credentials/publicValidator.ts`, `src/app/verify/page.tsx`, `src/app/page.tsx`, `src/app/verify/[credentialId]/page.tsx`, `src/app/credencial/[credentialCode]/page.tsx`, `src/app/api/verify/[credentialId]/route.ts`):** acepta códigos `cg2_...` tanto V2 como V2.1, URLs completas o relativas de códigos QR y códigos heredados V1 desde ventana privada (`0` cookies, sin login, wallet ni passkey), redirigiendo de manera transparente a la ficha pública y exponiendo además la respuesta JSON estructurada de solo lectura en `/api/verify/[credentialId]`.
- **Lectura Soroban V2.1 de ciclo de vida, linaje y separación ortogonal entre integridad y vigencia (`src/infrastructure/credentials/v2/publicVerification.ts`, `src/infrastructure/credentials/v2/CredentialV2Service.ts`, `src/infrastructure/stellar/SorobanStellarGateway.ts`):**
  - Consulta sin llaves el almacenamiento persistente de Soroban (`get_credential` y `get_v2_scope` en V2 y V2.1; más `get_successor` y `get_predecessor` exclusivamente en contratos V2.1 para no invocar métodos inexistentes en el contrato V2 de noviembre).
  - Evalúa en dos dimensiones independientes **(1) Vigencia en Stellar** (`Activa`, `Revocada`, `Reemplazada`, `Sin confirmar en Stellar`) y **(2) Integridad de la huella SHA-256** (`Huella íntegra (coincide 32/32 bytes)`, `La huella no coincide con Stellar`, `Sin verificar en Stellar`), demostrando explícitamente que una credencial revocada o reemplazada conserva una huella histórica íntegra salvo alteración del contenido.
  - Cuando `get_successor(A1)` devuelve un sucesor `B1`, ejecuta una lectura RPC independiente del registro de `B1` en Soroban (`get_credential(B1)`, `get_v2_scope(B1)`, `get_predecessor(B1)`, `get_successor(B1)`) y recalcula la huella de `B1` para confirmar en la misma ficha de `A1` el estado actual de `B1` (`Revocada` en ledger `6353976`).
- **Ficha pública con distinción visual por credencial y avisos de Stellar no disponible (`src/app/credentials/[publicId]/page.tsx`):**
  - Muestra en el encabezado las tarjetas separadas **`1. Vigencia en Stellar (<public_id>)`** y **`2. Integridad de huella (<public_id>)`**.
  - Renderiza el panel **`Trazabilidad de reemplazo en Stellar (dos credenciales distintas)`** con tarjeta izquierda para el QR original consultado (`A1` · `Reemplazada`) y tarjeta derecha diferenciada por color e identificador para la sucesora vinculada (`B1` · `Revocada`, con enlace directo a `/credentials/cg2_t92YVjjT6w6HK56U`), así como aviso de procedencia `get_predecessor` al abrir `B1`.
  - Muestra alerta explícita cuando falla la consulta a Stellar RPC (`No se pudo confirmar el estado en Stellar en este momento`) y cubre el fallo parcial en que `A1` responde y falla la lectura RPC de `B1` (`Reemplazo confirmado · estado actual de la sucesora pendiente de verificación`), con reproducción controlada en DEV mediante `?demo=unavailable` y `?demo=successor-unavailable` acotada estrictamente a credenciales sintéticas.
- **CLI de verificación independiente sin llaves y guía RPC ejecutable (`scripts/verify-credential-stellar-cli.mjs`, `docs/instawards/2026-12/independent-verification-guide.md`, `docs/evidence/2026-12/v21-d3-canonical-payloads.json`):** comando `pnpm verify:stellar` que recalcula `credential_id` y `metadata_hash` bajo RFC 8785 (JCS) + separador de dominio `CULTURAGO\0culturago.credential.v2\0`, consulta Soroban Testnet RPC con la cuenta pública nula de simulación (`GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF`), sigue automáticamente `A1 → B1` y verifica los 6 casos de referencia (`A2`, `A1 → B1`, `B1` y las 3 credenciales V2 de noviembre) tanto contra DEV en vivo como 100 % offline de DEV usando el paquete de payloads versionados.
- **Pruebas automatizadas y verificador de recorrido QR sin sesión (`tests/infrastructure/credential-v21-public-d3.test.tsx`, `tests/domain/public-validator.test.ts`, `scripts/verify-d3-v21-public-qr.mjs`):** cubre validador V2/V2.1, estados `Activa` / `Revocada` / `Reemplazada`, ortogonalidad integridad/vigencia, indisponibilidad RPC total y parcial, generación/matriz exacta de QR (`docs/evidence/2026-12/qr/`) y capturas sin sesión en DEV.

### Corregido

- **Eliminación del cortocircuito local en credenciales con `status = 'revoked'`:** anteriormente `verifyPresentedCredentialV2` devolvía `revoked` desde PostgreSQL sin consultar Soroban cuando la fila local estaba marcada `revoked`, impidiendo confirmar `revoked == true` y `metadata_hash` en cadena o detectar indisponibilidad de Stellar RPC al abrir `B1`. Ahora toda credencial con operación de anclaje confirmada consulta siempre el almacenamiento persistente de Soroban.
- **Generación de QR desacoplada de latencia RPC (`src/app/api/credentials/[publicId]/qr/route.ts`) y estado V2.1 en PDF (`src/infrastructure/credentials/v2/pdfCertificate.ts`):** el endpoint de imagen QR valida existencia mediante `credentialExistsByPublicId` sin bloquear la carga del QR cuando Stellar RPC no está disponible, y el certificado PDF refleja con exactitud `REEMPLAZADA EN STELLAR` y `REVOCADA EN STELLAR (LEDGER ...)`.

## URLs públicas y códigos QR en DEV (sin sesión · `0` cookies)

Validador público sin sesión:
- **Validador dedicado:** https://dev.culturago.cl/verify
- **Validador en portada:** https://dev.culturago.cl/#verify-section

### Tres casos V2.1 heredados de D2 (`CCHDHMNFK6QORG4IQHTH37ETGHZKHIXTXHCRYLKP7JXQVMQ5U67PNF6Y`)

| Caso (historia D2 → D3) | Ficha pública (destino real del QR) | QR (SVG / PNG) y JSON público | Transacciones confirmadas (Testnet) | Vigencia confirmada en Soroban | Integridad de huella (`32/32 B`) |
|---|---|---|---|---|---|
| **A1 · Original reemplazada** (`cg2_-5piGh6w7-LrIjGr`) | [Abrir ficha A1](https://dev.culturago.cl/credentials/cg2_-5piGh6w7-LrIjGr) | [QR SVG](https://dev.culturago.cl/api/credentials/cg2_-5piGh6w7-LrIjGr/qr) · [QR PNG](https://dev.culturago.cl/api/credentials/cg2_-5piGh6w7-LrIjGr/qr?format=png) · [JSON](https://dev.culturago.cl/api/verify/cg2_-5piGh6w7-LrIjGr) | Emisión: [`76aa070a...`](https://stellar.expert/explorer/testnet/tx/76aa070aacfbab9281f41863628bcdabea48ee461a20327000c3dce80e900d56) (ledger `6353973`) · Reemplazo A1→B1: [`76f349a5...`](https://stellar.expert/explorer/testnet/tx/76f349a5f9bfd127052ebca17ae036e31fbf2a0ab415610bc0ac771c1cb2a19a) (ledger `6353975`) | **`Reemplazada`** (`get_successor` → [`cg2_t92YVjjT6w6HK56U`](https://dev.culturago.cl/credentials/cg2_t92YVjjT6w6HK56U), cuyo estado propio confirmado en la misma ficha es **`Revocada`** en ledger `6353976`) | **`Huella íntegra`** (`d5f56f29...b18b` == Soroban) |
| **B1 · Sucesora revocada** (`cg2_t92YVjjT6w6HK56U`) | [Abrir ficha B1](https://dev.culturago.cl/credentials/cg2_t92YVjjT6w6HK56U) | [QR SVG](https://dev.culturago.cl/api/credentials/cg2_t92YVjjT6w6HK56U/qr) · [QR PNG](https://dev.culturago.cl/api/credentials/cg2_t92YVjjT6w6HK56U/qr?format=png) · [JSON](https://dev.culturago.cl/api/verify/cg2_t92YVjjT6w6HK56U) | Emisión por reemplazo: [`76f349a5...`](https://stellar.expert/explorer/testnet/tx/76f349a5f9bfd127052ebca17ae036e31fbf2a0ab415610bc0ac771c1cb2a19a) (ledger `6353975`) · Revocación: [`bb6545ad...`](https://stellar.expert/explorer/testnet/tx/bb6545ad09e7cb876069ffc457e508fe15afbd0052134d520c83a8b7a10b4e22) (ledger `6353976`) | **`Revocada`** (`revoked = true`, ledger `6353976`, `reason_hash = ba21f45c...5252`, `get_predecessor` → `A1`) | **`Huella íntegra`** (`e0ade9da...c949` == Soroban) |
| **A2 · Credencial activa** (`cg2_z19XOEQQXDwR-SRu`) | [Abrir ficha A2](https://dev.culturago.cl/credentials/cg2_z19XOEQQXDwR-SRu) | [QR SVG](https://dev.culturago.cl/api/credentials/cg2_z19XOEQQXDwR-SRu/qr) · [QR PNG](https://dev.culturago.cl/api/credentials/cg2_z19XOEQQXDwR-SRu/qr?format=png) · [JSON](https://dev.culturago.cl/api/verify/cg2_z19XOEQQXDwR-SRu) | Emisión: [`1d56e340...`](https://stellar.expert/explorer/testnet/tx/1d56e3404531ae4e68532a0c3d15ae6b1aa22837c4d36444219051f6085b2e95) (ledger `6353974`) | **`Activa`** (`revoked = false`, `get_successor = None`, `verify_credential = true`) | **`Huella íntegra`** (`5efb878d...2943` == Soroban) |

### URLs reproducibles de aviso por Stellar no disponible (DEV · sin sesión)

- **Indisponibilidad total de Stellar RPC:** https://dev.culturago.cl/credentials/cg2_z19XOEQQXDwR-SRu?demo=unavailable  
  Muestra el aviso destacado *«No se pudo confirmar el estado en Stellar en este momento»*, vigencia `Sin confirmar en Stellar` e integridad `Sin verificar en Stellar`.
- **Fallo parcial RPC (lectura de `A1` exitosa y lectura de sucesora `B1` fallida):** https://dev.culturago.cl/credentials/cg2_-5piGh6w7-LrIjGr?demo=successor-unavailable  
  Lee `A1` en Stellar Testnet confirmando `Reemplazada` y el vínculo `get_successor` hacia `B1`, mientras informa en la tarjeta de `B1`: *«Reemplazo confirmado · estado actual de la sucesora pendiente de verificación»*.

## Compatibilidad sin sesión de las tres credenciales V2 de noviembre

Verificada en contexto limpio (`0` cookies) tanto desde el validador público como abriendo cada ficha directamente contra su contrato V2 original (`CBKX6WIZ25IKKPHIDSTEPLLLMQMRK3DFO5UD3H5YZVXJZ452JNIYHYW6`):

| # | Ficha pública (sin sesión) | Hito / Ledger | HTTP | Registro / Contrato verificado | Huella recalculada == Soroban (`32/32 B`) | Vigencia e integridad visibles |
|---|---|---|---:|---|---|---|
| 1 | [`cg2_5bjYVuqiWWw0JEWP`](https://dev.culturago.cl/credentials/cg2_5bjYVuqiWWw0JEWP) | Nov D2 · `5887587` | `200` | `Registro V2` · `CBKX6WIZ...JNIYHYW6` | `b6cb7b4e2eb15aedd2c5142dfc5c176947fa924df541bd0d9cdf811cd18177ac` | `Activa` · `Huella íntegra (coincide 32/32 bytes)` |
| 2 | [`cg2_qrxLiD7HACX_RFd7`](https://dev.culturago.cl/credentials/cg2_qrxLiD7HACX_RFd7) | Nov D3 · `5940289` | `200` | `Registro V2` · `CBKX6WIZ...JNIYHYW6` | `4709179726d359a6cc041594836c22eb812884da940fcf77bc786bf0a74701e7` | `Activa` · `Huella íntegra (coincide 32/32 bytes)` |
| 3 | [`cg2_bcNUtw-vqL9a_htS`](https://dev.culturago.cl/credentials/cg2_bcNUtw-vqL9a_htS) | Nov D4 · `6027319` | `200` | `Registro V2` · `CBKX6WIZ...JNIYHYW6` | `32cceb2cdfeebf5f821a11c65f4251da6ae25cedd1096f35c6a3cef27c42b523` | `Activa` · `Huella íntegra (coincide 32/32 bytes)` |

## Verificación independiente sin llaves de firma

Documentación completa, fórmulas de derivación y comandos `stellar contract invoke` / `node:crypto` en [`independent-verification-guide.md`](independent-verification-guide.md):

```bash
# 1. Suite completa D3 (A2 activa, A1 -> B1 reemplazada con sucesora revocada, B1 revocada + 3 credenciales V2 de noviembre)
pnpm verify:stellar -- --suite d3

# 2. Verificación 100 % independiente del servidor web DEV (solo payloads canónicos versionados + RPC público de Stellar Testnet)
pnpm verify:stellar -- --payload-file docs/evidence/2026-12/v21-d3-canonical-payloads.json --suite d3

# 3. Verificación individual del QR original A1 y seguimiento automático de A1 -> B1
pnpm verify:stellar -- https://dev.culturago.cl/credentials/cg2_-5piGh6w7-LrIjGr

# 4. Reproducción en CLI del aviso de Stellar RPC no disponible (total y parcial en B1)
pnpm verify:stellar -- cg2_z19XOEQQXDwR-SRu --payload-file docs/evidence/2026-12/v21-d3-canonical-payloads.json --rpc-url http://127.0.0.1:1
pnpm verify:stellar -- cg2_-5piGh6w7-LrIjGr --payload-file docs/evidence/2026-12/v21-d3-canonical-payloads.json --successor-rpc-url http://127.0.0.1:1
```

## Guía para la grabación de la demo de D3 (≤ 3 minutos, ventana privada sin sesión)

1. **Qué QR abrir primero:** abrir una ventana de incógnito limpia (`0` cookies) y escanear o abrir **primero el QR original de `A1`** (`https://dev.culturago.cl/credentials/cg2_-5piGh6w7-LrIjGr`, o ingresar `cg2_-5piGh6w7-LrIjGr` en `https://dev.culturago.cl/verify`). Esto conecta inmediatamente con la historia de D2: aunque una copia en PDF o QR de `A1` siga circulando fuera del sistema, cualquier tercero comprueba al instante qué ocurrió con ella en Stellar.
2. **Dónde se ven en la misma ficha el reemplazo de `A1` y la revocación de `B1` (`v21-d3-paso-02-qr-a1-reemplazada-y-b1-revocada.png`):**
   - En el bloque superior **`Verificación pública de credencial`**, la tarjeta **`1. Vigencia en Stellar (cg2_-5piGh6w7-LrIjGr)`** muestra la píldora índigo **`Reemplazada`** (*sustituida en Soroban en el ledger 6353975*) y la tarjeta **`2. Integridad de huella`** muestra en verde **`Huella íntegra (coincide 32/32 bytes)`**.
   - Justo debajo, sin necesidad de hacer scroll largo, la sección **`Trazabilidad de reemplazo en Stellar (dos credenciales distintas)`** muestra lado a lado:
     - **Columna izquierda (`Credencial de este QR (original)`):** `cg2_-5piGh6w7-LrIjGr` con etiqueta **`Reemplazada`** (ledger `6353973` → reemplazada en ledger `6353975`).
     - **Columna derecha (`Credencial sucesora (lectura propia en Soroban)`):** `cg2_t92YVjjT6w6HK56U` con etiqueta roja **`Revocada`** (*emitida en el ledger 6353975 y revocada en el ledger 6353976*), su propia integridad **`Huella íntegra (coincide 32/32 bytes)`** y el enlace **`Abrir ficha de cg2_t92YVjjT6w6HK56U →`**.
3. **Recorrido completo sugerido tras mostrar `A1`:**
   - Hacer clic en **`Abrir ficha de cg2_t92YVjjT6w6HK56U →`** (`v21-d3-paso-03-qr-b1-revocada-huella-integra.png`) para mostrar la ficha propia de `B1` (`Revocada` + `Huella íntegra` + vínculo inverso `get_predecessor` hacia `A1`).
   - Abrir el QR de **`A2`** (`https://dev.culturago.cl/credentials/cg2_z19XOEQQXDwR-SRu`, `v21-d3-paso-04-qr-a2-activa-confirmada.png`) para contrastar una credencial V2.1 **`Activa`**.
   - Mostrar brevemente el aviso de indisponibilidad (`?demo=unavailable` y `?demo=successor-unavailable`, pasos `05` y `06`), una ficha V2 de noviembre (`cg2_bcNUtw-vqL9a_htS`, paso `07`) y en terminal la salida `6/6` de `pnpm verify:stellar -- --suite d3`.

## Pruebas automatizadas

- **Integración D3 V2/V2.1 (`tests/infrastructure/credential-v21-public-d3.test.tsx`, `4/4` aprobadas contra PostgreSQL real):** valida consulta sin sesión ni llaves de `A2` (`Activa`), compatibilidad ABI con el contrato V2 de noviembre (verificando que jamás se invoquen `get_successor`/`get_predecessor` sobre `CBKX6WIZ...`), evaluación ortogonal en `B1` (`Revocada` con `Huella íntegra` vs `Revocada` con `La huella no coincide` al alterar un campo cubierto), trazabilidad completa en `A1` (`Reemplazada` → `B1` `Revocada`), indisponibilidad primaria de Stellar RPC en `A2`/`B1`/`A1`, fallo parcial donde `A1` confirma reemplazo y falla la lectura de `B1`, y enrutamiento del validador público `/verify`.
- **Validador y paridad criptográfica de CLI (`tests/domain/public-validator.test.ts`, `3/3` aprobadas):** comprueba resolución de códigos V2, V2.1, URLs QR y códigos V1, paridad exacta de 32 bytes entre la CLI y `src/domain/credentials/v2.ts` en los 6 vectores reales (`A2`, `A1`, `B1` y noviembre D2–D4), y manejo limpio de fallo RPC en la CLI.
- **Suite global del repositorio:** `48` suites activas aprobadas (`354` pruebas aprobadas, `0` fallos), `59/59` pruebas Rust de contratos Soroban aprobadas, `pnpm typecheck`, `pnpm lint --max-warnings=0` y `pnpm build` en verde.

```bash
pnpm typecheck
pnpm lint --max-warnings=0
pnpm test
pnpm contracts:test
pnpm verify:stellar -- --payload-file docs/evidence/2026-12/v21-d3-canonical-payloads.json --suite d3
# Prevalidación sin mutaciones del verificador QR en DEV:
node scripts/verify-d3-v21-public-qr.mjs
```

## Bloqueos y aprendizajes

1. **Separación de ABI de lectura entre contratos V2 (noviembre) y V2.1 (diciembre):** la instancia V2 desplegada en noviembre (`CBKX6WIZ...`) no exporta `get_successor` ni `get_predecessor`. Enrutar las lecturas de linaje únicamente cuando la credencial pertenece a un registro V2.1 (`registry_contract_id` / `CCHDHMNF...`) permitió leer el linaje completo en V2.1 sin generar errores de simulación ni tráfico innecesario sobre el contrato histórico de noviembre.
2. **Eliminación de confianza implícita en `status = 'revoked'` local durante fallos de red:** devolver `revoked` desde PostgreSQL antes de consultar Soroban impedía tanto comprobar la huella de `B1` contra el contrato como alertar cuando Stellar RPC no estaba disponible. Consultar siempre el almacenamiento persistente de Soroban para todo registro anclado garantizó coherencia entre vigencia on-chain, integridad de 32 bytes y avisos de indisponibilidad.
3. **Resiliencia ante fallos parciales en cadenas de reemplazo (`A1 → B1`):** aislar la lectura RPC de `B1` respecto de la lectura primaria de `A1` evita descartar un reemplazo ya demostrado por `get_successor(A1)` cuando falla únicamente la segunda consulta, comunicando con exactitud qué parte del linaje quedó confirmada en Stellar y qué parte sigue pendiente de verificación.

## Próximos pasos (Week 4 / D4)

Habilitar entradas visibles de demostración autoservicio en inicio y `/organizer` sin código de invitación ni passkey, ejecutar y grabar en sesión limpia el recorrido integrado completo (emitir `A`, reemplazar por `B`, revocar `B`, verificar el QR original de `A` sin sesión y comprobar aislamiento desde una segunda sesión más avisos de cuota e indisponibilidad RPC), revalidar las tres credenciales de noviembre y publicar la matriz final de release y devlog del sprint.

## Enlaces y evidencia

- **Pull Request D3 (PR #28):** https://github.com/viniciorm/culturago-stellar/pull/28
- **CI de la rama D3 (GitHub Actions):** https://github.com/viniciorm/culturago-stellar/actions/workflows/ci.yml?query=branch%3Afeat%2Finstawards-dec-d3-public-verification
- **Entorno DEV desplegado (validador y fichas públicas):** https://dev.culturago.cl/verify
- **Checklist del sprint:** [`checklist.md`](checklist.md)
- **Guía ejecutable de verificación independiente (CLI + RPC + recálculo de huella):** [`independent-verification-guide.md`](independent-verification-guide.md)
- **Evidencia maestra de recorrido QR sin sesión en DEV:** [`v21-d3-public-qr-verification.json`](../../evidence/2026-12/v21-d3-public-qr-verification.json)
- **Lecturas RPC sin llaves y comparación de huellas (`6/6` credenciales V2.1 + V2):** [`v21-d3-rpc-readbacks-and-digests.json`](../../evidence/2026-12/v21-d3-rpc-readbacks-and-digests.json)
- **Payloads canónicos públicos versionados para verificación offline de DEV:** [`v21-d3-canonical-payloads.json`](../../evidence/2026-12/v21-d3-canonical-payloads.json)
- **Ejemplos de códigos QR verificados (`A1`, `B1`, `A2` en SVG y PNG):** [`docs/evidence/2026-12/qr/`](../../evidence/2026-12/qr/)
- **Carpeta Google Drive Week 3 (changelog, bitácora, QR, evidencias y capturas):** https://drive.google.com/drive/folders/10xHPNSae6T8RAwp8lBcvFeNcLd4-VTac

## Estado de envío en Stellar Passport

- **Submit deliverable (Changelog D3 con evidencia):** Documento [`week-3.md`](week-3.md), guía independiente y respaldos listos en repositorio y Google Drive; **pendiente de envío manual en Stellar Passport** tras fusión del PR.
- **Submit video (Demo pública ≤ 3 min):** Fichas públicas, QR y secuencia de grabación listos en `https://dev.culturago.cl`; **pendiente de grabación, subtítulos EN y envío en Stellar Passport**.
- **Submit social proof (Post bilingüe ES/EN en X):** **Pendiente de publicación en X y envío en Stellar Passport**.

## Envío a Stellar Passport

El 28 de diciembre de 2026, CulturaGO confirmó que envió el changelog, el [video de la demo](https://drive.google.com/file/d/1TxYPb_UaDjGYPtAhXnp1zYq1GFwp38o2/view) y la [publicación bilingüe en X](https://x.com/blakyto/status/2137661772152582156).
