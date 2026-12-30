# Instawards diciembre 2026 · Checklist de entrega

Base de GitHub al arranque: `98f4d1e0886cf2796d4bdae2b807b4274e12a58d`.
El SHA desplegado y la verificación pública se registran por separado. La
[matriz de noviembre](../../evidence/v2-d4-credential-matrix.md) conserva los
tres QR, el contrato V2 original, las transacciones y los ledgers de referencia.

## SOW · Aceptación técnica

### D1 · Registro Soroban V2.1 y compatibilidad · 27 h

- [x] Registrar la base de código del sprint (`98f4d1e0886cf2796d4bdae2b807b4274e12a58d`).
- [x] Compilar el WASM V2.1 (`19.715` bytes, SHA-256 `8ea974d87c0b47eb153f48a1b1473fcbf256942195b288448f1a66ee3346420d`) y ejecutar las pruebas locales de reemplazo para `participant` (`59/59` pruebas de contratos aprobadas: `36` en `cultural-credential-registry` y `23` en `cultural-entity-registry`).
- [x] Vincular el operador (`GA5PR7FSYR3U4UQEMAFHBZ5VASPIXZLUKCGCURP6V3SGIJJLW2XB7NGL`) al emisor de demo (`Agrupación Danza Viva Sintética`, `d1000001-0000-4000-8000-000000000001`) en la nueva instancia de Testnet (tx `5c31e9f6d42659205b972bba995e9b0637b46eb6c6991e57084f89002271ebd4`, ledger `6263762`).
- [x] Probar autorización del emisor, reintento idempotente, rechazo de reemplazo tras revocación y de dos sucesores distintos para el mismo original, verificando preservación de estado tras cada rechazo.
- [x] Desplegar una nueva instancia en Stellar Testnet (`CCHDHMNFK6QORG4IQHTH37ETGHZKHIXTXHCRYLKP7JXQVMQ5U67PNF6Y`, tx `e05a7eda51c183dc460df810ee326087c40a51f0042dd816c3590489c77262c8`, ledger `6263761`). Guardar dirección, SHA (`a68bb5e806118c26c9ee8fadf2f396011362eb7a`) y huella WASM (`8ea974d87c0b47eb153f48a1b1473fcbf256942195b288448f1a66ee3346420d`).
- [x] Confirmar una transacción que sustituya A (`cg2_dec26d1sintA0001`, emitida en tx `21fef1e5c2abcab71aab7f26f91447b0a3cfdda9ffbb4aec32d4870b91dcefb0`, ledger `6263763`) por B (`cg2_dec26d1sintB0002`) para la misma participación de forma atómica (tx `7936a5c7ff77ec5f00e166fdfd0cac551c0ea98a3ec6d7a52ce2cc66ffbe1284`, ledger `6263764`). Guardar hash, ledger y lecturas RPC de ambos registros y sus vínculos (`docs/evidence/2026-12/`).
- [x] Verificar, sin sesión, los tres QR de noviembre con el registro V2 original (`CBKX6WIZ25IKKPHIDSTEPLLLMQMRK3DFO5UD3H5YZVXJZ452JNIYHYW6`) después del despliegue de V2.1 y registrar las URL y resultados (`docs/evidence/2026-12/v21-d1-november-v2-regression.json`).

### D2 · Organizador, reconciliación y controles de demo · 39 h

- [x] Revocar y reemplazar con datos predefinidos desde el organizador (`https://dev.culturago.cl/organizer`, sincronización estricta entre selector visible, tarjeta de resumen, `FormData` y `expectedOriginalDigest`; reemplazo atómico `cg2_-5piGh6w7-LrIjGr` → `cg2_t92YVjjT6w6HK56U` en tx `76f349a5f9bfd127052ebca17ae036e31fbf2a0ab415610bc0ac771c1cb2a19a`, ledger `6353975`; revocación de `cg2_t92YVjjT6w6HK56U` en tx `bb6545ad09e7cb876069ffc457e508fe15afbd0052134d520c83a8b7a10b4e22`, ledger `6353976`).
- [x] Registrar antes de enviar y actualizar PostgreSQL tras confirmación y lectura concordante. Probar reintentos, una operación efectiva y un solo sucesor (`stellar_operations` outbox-first con `expected.contractId`, índices únicos parciales `uq_credentials_replaces_single_successor` / `uq_credentials_replaced_by_single_target` y pruebas de interrupción en `tests/infrastructure/credential-v21-organizer-d2.test.tsx`).
- [x] Aislar sesiones y datos sintéticos, usar firmante Testnet dedicado, serializar envíos y aplicar cuotas por sesión y por día (`demo_organizer_sessions`, firmante dedicado `GA5PR7FSYR3U4UQEMAFHBZ5VASPIXZLUKCGCURP6V3SGIJJLW2XB7NGL` distinto del admin, mutex FIFO + `pg_advisory_lock` y cuotas atómicas `5/sesión` y `40/día` verificadas en `tests/infrastructure/credential-v21-organizer-d2.test.tsx` y `tests/infrastructure/demo-controls-v21.test.ts`).
- [x] Guardar recorrido, transacciones confirmadas y pruebas de propiedad y cuotas ([`week-2.md`](week-2.md), [`v21-d2-organizer-walkthrough.json`](../../evidence/2026-12/v21-d2-organizer-walkthrough.json), [`v21-d2-rpc-transactions.json`](../../evidence/2026-12/v21-d2-rpc-transactions.json), [`v21-d2-rpc-readbacks.json`](../../evidence/2026-12/v21-d2-rpc-readbacks.json), [`v21-d2-postgres-reconciliation.json`](../../evidence/2026-12/v21-d2-postgres-reconciliation.json) y carpeta Week 2 en Drive).

### D3 · QR público y verificación independiente · 24 h

- [x] Abrir V2 y V2.1 sin sesión. Mostrar activo, revocado y reemplazado, incluido el vínculo y estado confirmado del sucesor (`https://dev.culturago.cl/verify` y destinos QR sin sesión `0` cookies: `A2` [`cg2_z19XOEQQXDwR-SRu`](https://dev.culturago.cl/credentials/cg2_z19XOEQQXDwR-SRu) `Activa`; `B1` [`cg2_t92YVjjT6w6HK56U`](https://dev.culturago.cl/credentials/cg2_t92YVjjT6w6HK56U) `Revocada` en ledger `6353976` con `Huella íntegra 32/32 B`; `A1` [`cg2_-5piGh6w7-LrIjGr`](https://dev.culturago.cl/credentials/cg2_-5piGh6w7-LrIjGr) `Reemplazada` en ledger `6353975` con enlace a `B1` y estado `Revocada` de `B1` confirmado por lectura propia en Soroban; 3 credenciales V2 de noviembre intactas sobre `CBKX6WIZ25IKKPHIDSTEPLLLMQMRK3DFO5UD3H5YZVXJZ452JNIYHYW6`).
- [x] Publicar ejemplos y CLI de lectura o guía RPC que reproduzca estados, vínculos y comparación de huellas (`pnpm verify:stellar` / [`scripts/verify-credential-stellar-cli.mjs`](../../../scripts/verify-credential-stellar-cli.mjs), [`independent-verification-guide.md`](independent-verification-guide.md), [`v21-d3-canonical-payloads.json`](../../evidence/2026-12/v21-d3-canonical-payloads.json), [`v21-d3-rpc-readbacks-and-digests.json`](../../evidence/2026-12/v21-d3-rpc-readbacks-and-digests.json) y códigos QR SVG/PNG en [`docs/evidence/2026-12/qr/`](../../evidence/2026-12/qr/)).
- [x] Probar y documentar el aviso de RPC no disponible (indisponibilidad primaria `?demo=unavailable` y fallo parcial de lectura de sucesora `?demo=successor-unavailable` preservando el reemplazo confirmado de `A1`, cubiertos con pruebas reproducibles en `tests/infrastructure/credential-v21-public-d3.test.tsx`, `tests/domain/public-validator.test.ts` y [`v21-d3-public-qr-verification.json`](../../evidence/2026-12/v21-d3-public-qr-verification.json)).

### D4 · Demo autoservicio y release · 30 h

- [x] Desplegar en DEV. Entradas visibles en inicio y organizador sin invitación ni passkey (`https://dev.culturago.cl` y `https://dev.culturago.cl/organizer`, SHA `cb35527879e6a0e2c4791b7aaec040951b016c01`, verificadas en escritorio `1440x900` y móvil `390x844` con `0` cookies y `0` campos previos).
- [x] Ejecutar en sesión limpia: emitir A, reemplazar por B, revocar B y abrir QR de A sin sesión. Mostrar que B fue revocada y que otra sesión no puede modificar A ni B (`DEMO-8EE92C`: emisión de `A` [`cg2__aM_RPMxuPg0q8Q8`](https://dev.culturago.cl/credentials/cg2__aM_RPMxuPg0q8Q8) en ledger `6494371` con QR original guardado, reemplazo atómico `A → B` [`cg2_P1iYa8ja2hxctE0s`](https://dev.culturago.cl/credentials/cg2_P1iYa8ja2hxctE0s) en ledger `6494373`, revocación de `B` en ledger `6494374`, apertura sin sesión del QR de `A` mostrando `A` `Reemplazada` y `B` `Revocada`; `DEMO-A2C9F0`: rechazo `UNAUTHORIZED` sobre `A`, `B` y la credencial activa de control `C` [`cg2_DQgs39w2x47ugtkZ`](https://dev.culturago.cl/credentials/cg2_DQgs39w2x47ugtkZ) conservando estado y cuota `0/5`).
- [x] Mostrar avisos de cuota y RPC no disponible. Revalidar los tres QR de noviembre (aviso `5/5` en `DEMO-8EE92C` tras emitir `D` `cg2_BE-aDowgJhgHgl-W` en ledger `6494379` y rechazo `RATE_LIMITED` en 6.º intento; avisos simulados `?demo=unavailable` y `?demo=successor-unavailable`; `3/3` credenciales V2 de noviembre activas e íntegras `32/32 B` sobre `CBKX6WIZ25IKKPHIDSTEPLLLMQMRK3DFO5UD3H5YZVXJZ452JNIYHYW6`).
- [x] Publicar URL, recorrido grabado, changelog y matriz con fichas, transacciones, RPC guardado y pruebas PostgreSQL y Soroban ([`week-4.md`](week-4.md), [`v21-d4-release-matrix.md`](../../evidence/2026-12/v21-d4-release-matrix.md), [`v21-d4-self-service-release-evidence.json`](../../evidence/2026-12/v21-d4-self-service-release-evidence.json), [`v21-d4-rpc-transactions.json`](../../evidence/2026-12/v21-d4-rpc-transactions.json), [`v21-d4-rpc-readbacks.json`](../../evidence/2026-12/v21-d4-rpc-readbacks.json), [`v21-d4-postgres-reconciliation.json`](../../evidence/2026-12/v21-d4-postgres-reconciliation.json), `49` suites / `357` pruebas app+PG, `59/59` pruebas Soroban y recorrido horizontal base en [Drive Week 4](https://drive.google.com/drive/folders/1_RDkn4w-tAHDDL2efg0YvzdCYO5NZPou)).

## Stellar Passport · Entregas semanales

| Semana | Submit deliverable | Submit video | Submit social proof |
|---|---|---|---|
| D1 · enviado el 16-12-2026 | ☑ [Changelog D1](week-1.md) | ☑ [Demo pública](https://drive.google.com/file/d/1XfdPb-Wu4o2kYtDWyweAyPNUmYrcmuZ0/view) | ☑ [Post en X](https://x.com/blakyto/status/2133311963354497056) |
| D2 · cierre técnico 20-12-2026 | ☐ [Changelog D2 listo (pendiente envío en Passport)](week-2.md) | ☐ [Demo pública publicada en Drive (pendiente envío en Passport)](https://drive.google.com/file/d/1lC3mO6yUzKhxzT4VC0bHRZStzFbUPy0v/view) | ☐ Post público en X (ES/EN, pendiente de publicación y envío) |
| D3 · envío confirmado por CulturaGO | ☑ [Changelog D3](week-3.md) | ☑ [Video D3](https://drive.google.com/file/d/1TxYPb_UaDjGYPtAhXnp1zYq1GFwp38o2/view) | ☑ [Post bilingüe en X](https://x.com/blakyto/status/2137661772152582156) |
| D4 · cierre técnico 28-12-2026 | ☐ [Changelog D4 y matriz listos (pendiente envío en Passport)](week-4.md) | ☐ [Recorrido horizontal base en Drive (pendiente narración LibreCue, subtítulos EN y envío)](https://drive.google.com/drive/folders/1_RDkn4w-tAHDDL2efg0YvzdCYO5NZPou) | ☐ Post público en X (ES/EN, pendiente de publicación y envío) |

Por semana: guardar PR, SHA, CI, bitácora, capturas y evidencia aplicable. Demo
con narración ES y subtítulos EN. Post ES/EN con menciones de la guía y
#CulturaGO. Abrir enlaces sin sesión antes de enviar y guardar la constancia de
Passport. La captura anterior mostraba tarjetas disponibles y sprint en lectura.
Confirmar habilitación y fechas en Passport. Cierres internos propuestos:
18, 24 y 31 de diciembre y 8 de enero, hora de Chile.

## Cierre y tareas adicionales

- [ ] Devlog de 800–1.500 palabras con proceso, obstáculos, Stellar, resultados y próximos pasos. Markdown en GitHub y versión con marca y descarga en Pages.
- [ ] Closing Form. Validar el enlace de diciembre antes de enviar: el identificador visible coincidía con noviembre. Guardar texto, listado de adjuntos y confirmación.
- [ ] Instawards #2 — Customer Acquisition Plan. Usar la plantilla de Passport. Definir segmento inicial, canales, metas y métricas a 3–6 meses e hipótesis de precios.
- [ ] Mainnet Readiness Plan genérico. Confirmar si aplica y revisar sus instrucciones.
- [ ] Instawards #3 — Mainnet Readiness Plan. Confirmar aplicabilidad de la tarjeta rotulada para tercera participación.
- [ ] Discord. Comprobar pertenencia y registrar según Passport.
- [x] Kit de marca de la guía. Reutilizar logos SVG/PNG claros y oscuros, colores y tipografías. Actualizar capturas, descripciones y enlaces.
- [x] Dejar constancia del siguiente paso del SOW: postulación a SCF Build Award ([`week-4.md`](week-4.md) y [`v21-d4-release-matrix.md`](../../evidence/2026-12/v21-d4-release-matrix.md)).

## Evidencia de compatibilidad de noviembre · 15 de diciembre

Tanto al arranque como después del despliegue de V2.1 (`CCHDHMNFK6QORG4IQHTH37ETGHZKHIXTXHCRYLKP7JXQVMQ5U67PNF6Y`), las tres fichas de noviembre devolvieron HTTP 200 sin sesión (`0` cookies), coincidieron en los 32 bytes de huella frente al contrato V2 original (`CBKX6WIZ25IKKPHIDSTEPLLLMQMRK3DFO5UD3H5YZVXJZ452JNIYHYW6`) y mostraron «Integridad confirmada en Stellar Testnet». Al arranque, la segunda ficha agotó el tiempo en el primer intento y respondió al repetir la consulta; en la verificación posterior al despliegue de V2.1 las tres fichas respondieron en el primer intento (`attempts = 1`).

- [D2 · `cg2_5bjYVuqiWWw0JEWP` · ledger 5887587](https://dev.culturago.cl/credentials/cg2_5bjYVuqiWWw0JEWP)
- [D3 · `cg2_qrxLiD7HACX_RFd7` · ledger 5940289](https://dev.culturago.cl/credentials/cg2_qrxLiD7HACX_RFd7)
- [D4 · `cg2_bcNUtw-vqL9a_htS` · ledger 6027319](https://dev.culturago.cl/credentials/cg2_bcNUtw-vqL9a_htS)

## Fuentes

- [Guía para participantes de Instawards Chile](https://bastianstudio.notion.site/Gu-a-para-participantes-de-Instawards-Chile-3fe3206352c681029cb2ea32345a17b5)
- SOW de diciembre y tarjetas del sprint en Stellar Passport.
- [Cierre de noviembre en Airtable](../airtable-closeout.md)
