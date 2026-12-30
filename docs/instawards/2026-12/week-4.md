# Week 4 · D4 · Self-Service Testnet Demo and Release Evidence

*Programa Instawards Stellar Chile · Cohorte diciembre 2026 · Entregable D4 (30 h)*

## Resumen

CulturaGO desplegó en `https://dev.culturago.cl` la experiencia completa de demostración autoservicio sobre Stellar Testnet y el registro Soroban V2.1 (`CCHDHMNFK6QORG4IQHTH37ETGHZKHIXTXHCRYLKP7JXQVMQ5U67PNF6Y`), permitiendo que cualquier evaluador externo descubra dónde empezar tanto desde la portada (`/`) como desde `/organizer` —en escritorio y móvil, sin código de invitación, passkey ni asistencia del equipo—, inicie una sesión sintética aislada, emita una credencial `A` guardando su código QR original en ese instante, reemplace atómicamente `A` por `B`, revoque `B` y abra el QR original guardado de `A` sin sesión para comprobar en vivo desde Soroban que `A` figura **`Reemplazada`** y `B` figura **`Revocada`**. Se verificaron además el aislamiento estricto frente a una segunda sesión sintética independiente usando una credencial activa de control (`C`) para distinguir rechazos de pertenencia (`UNAUTHORIZED`) frente a rechazos por estado revocado (`INVALID_STATE_TRANSITION`), la preservación de estado y cuotas, el aviso y bloqueo por cuota agotada (`5/5` → `RATE_LIMITED`), los avisos de Stellar RPC no disponible y la compatibilidad intacta (`3/3`) de las credenciales V2 de noviembre sobre su contrato original (`CBKX6WIZ25IKKPHIDSTEPLLLMQMRK3DFO5UD3H5YZVXJZ452JNIYHYW6`).

- **URL de inicio para el evaluador:** https://dev.culturago.cl *(también directo en https://dev.culturago.cl/organizer)*
- **Pull Request D4 (`PR #30`):** https://github.com/viniciorm/culturago-stellar/pull/30
- **Base de arranque del sprint (`main` D1):** [`98f4d1e0886cf2796d4bdae2b807b4274e12a58d`](https://github.com/viniciorm/culturago-stellar/commit/98f4d1e0886cf2796d4bdae2b807b4274e12a58d)
- **Base `main` actualizada de la rama D4 (tras merge de PR #28 y PR #29):** [`72fcd652c666fc79a708b2813527d40fdaf86bb6`](https://github.com/viniciorm/culturago-stellar/commit/72fcd652c666fc79a708b2813527d40fdaf86bb6)
- **SHA de código desplegado y verificado en DEV (`culturago-app-dev`):** `cb35527879e6a0e2c4791b7aaec040951b016c01` *(imagen OCI `sha256:d61e1ef8e614e654b919c5674cfd1d31243a307eb9d42e70e243b9aa9ecb1b68`; producción en `:3080` intacta)*
- **Contrato Soroban V2.1 (Testnet):** [`CCHDHMNFK6QORG4IQHTH37ETGHZKHIXTXHCRYLKP7JXQVMQ5U67PNF6Y`](https://stellar.expert/explorer/testnet/contract/CCHDHMNFK6QORG4IQHTH37ETGHZKHIXTXHCRYLKP7JXQVMQ5U67PNF6Y)
- **Contrato Soroban V2 de noviembre preservado (Testnet):** [`CBKX6WIZ25IKKPHIDSTEPLLLMQMRK3DFO5UD3H5YZVXJZ452JNIYHYW6`](https://stellar.expert/explorer/testnet/contract/CBKX6WIZ25IKKPHIDSTEPLLLMQMRK3DFO5UD3H5YZVXJZ452JNIYHYW6)

## Cambios

### Agregado

- **Descubrimiento autoservicio en portada (`/`), navegación global, `/organizer` y `/login` (`src/domain/credentials/demoEntry.ts`, `src/components/PublicLayout.tsx`, `src/app/page.tsx`, `src/app/organizer/page.tsx`, `src/app/login/LoginClient.tsx`):**
  - Píldora **`Demo Testnet`** en el encabezado oficial, CTA primario **`Probar Demo Testnet (Sin invitación)`** en el hero y tarjeta guiada de 3 pasos **`¿Evaluando CulturaGO? Empieza aquí el recorrido en Stellar Testnet`** en la portada (`/`), con botón de inicio inmediato en 1 clic (`Iniciar sesión de demo ahora`) y acceso a `/organizer` y `/verify`.
  - Pantalla de entrada autoservicio en `/organizer` rediseñada bajo el kit de identidad visual oficial de CulturaGO (`PublicLayout`, `BrandLogo`, `BrandIsotipo`, espectro Violeta–Coral–Turquesa), con `0` campos de formulario previos, sin código de invitación ni passkey, más llamada informativa en `/login` para redirigir evaluadores hacia `/organizer`.
  - Visibilidad acotada estrictamente a entornos DEV / sesiones demo habilitadas sobre Testnet (`isSelfServiceDemoEntryVisible`), permaneciendo oculta en compilaciones de producción.
- **Vista previa y descarga inmediata del QR original al emitir (`src/app/organizer/OrganizerV21LifecyclePanel.tsx`):** la tarjeta de emisión confirmada (`Paso A`) renderiza al instante el código QR original de la credencial recién anclada junto con botones para descargar el QR en PNG o SVG y abrir su destino público `/credentials/[publicId]` antes de reemplazarla, además de enlaces rápidos `Ficha ↗` y `QR PNG` en cada fila de la tabla de linaje de la sesión.
- **Verificador en servidor de aislamiento entre sesiones y preservación de cuota (`src/app/organizer/OrganizerV21LifecyclePanel.tsx`, `src/app/organizer/credential-v21-actions.ts`):** bloque desplegable en `/organizer` que invoca las Server Actions reales de reemplazo y revocación sobre cualquier `cg2_...` ingresado y devuelve el código de dominio del servidor (`UNAUTHORIZED`, `INVALID_STATE_TRANSITION` o `RATE_LIMITED`) junto con el contador actualizado de cuota de la sesión desde PostgreSQL.
- **Suite D4 en CLI independiente, pruebas e instrumento de recorrido grabado (`scripts/verify-credential-stellar-cli.mjs`, `scripts/verify-d4-v21-self-service-release.mjs`, `tests/infrastructure/self-service-demo-d4.test.tsx`):** opción `--suite d4` en `pnpm verify:stellar` (`7/7` credenciales verificadas), suite automatizada de descubrimiento/recorrido/aislamiento y ejecutor Playwright que captura capturas en escritorio/móvil, recorrido horizontal 16:9 (`1280x720`, `.webm` y `.mp4`) y respaldos RPC/canónicos en `docs/evidence/2026-12/`.

### Corregido

- **Responsividad móvil (`390x844`) en encabezado público y `/organizer`:** el encabezado de `PublicLayout` se organiza en dos filas limpias en pantallas estrechas evitando el solapamiento entre el logotipo `CulturaGO` y los enlaces de navegación, y los identificadores de 56 caracteres de contratos Soroban en `/organizer` ajustan línea (`break-all`) eliminando el scroll horizontal en móvil.

## Recorrido autoservicio completo verificado en DEV (`DEMO-8EE92C` y `DEMO-A2C9F0`)

Todas las evidencias, capturas, respuestas RPC, exportación de PostgreSQL y el video horizontal cuentan **la misma corrida continua**:

- **Sesión 1 (recorrido principal desde portada):** `DEMO-8EE92C` (`5 / 5` escrituras usadas al cierre de la prueba de cuota)
- **Sesión 2 (prueba de aislamiento en contexto limpio):** `DEMO-A2C9F0` (`0 / 5` escrituras usadas · `5` restantes tras todos los intentos rechazados)
- **Ficha pública de `A` (QR original guardado al emitir, hoy `Reemplazada` → muestra `B` `Revocada`):** https://dev.culturago.cl/credentials/cg2__aM_RPMxuPg0q8Q8
- **Ficha pública de `B` (sucesora emitida por reemplazo y luego `Revocada`):** https://dev.culturago.cl/credentials/cg2_P1iYa8ja2hxctE0s
- **Ficha pública de `C` (credencial activa de control en `DEMO-8EE92C`, intacta `Activa`):** https://dev.culturago.cl/credentials/cg2_DQgs39w2x47ugtkZ

### 1. Transacciones confirmadas realmente en Stellar Testnet (`CCHDHMNF...PNF6Y`)

| # | Paso en `/organizer` (`DEMO-8EE92C`) | Credencial(es) | Hash de transacción confirmada | Ledger | Stellar Expert |
|---:|---|---|---|---:|---|
| 1 | `issue_credential_v2` — Emisión sintética **A** y guardado inmediato de su QR original (`1/5`) | [`cg2__aM_RPMxuPg0q8Q8`](https://dev.culturago.cl/credentials/cg2__aM_RPMxuPg0q8Q8) (`token_id=17`) | `40181b89055cc7f763f130d4bfbc791ee3c8983ea849135c292f20a1002d6803` | `6494371` | [Ver tx](https://stellar.expert/explorer/testnet/tx/40181b89055cc7f763f130d4bfbc791ee3c8983ea849135c292f20a1002d6803) |
| 2 | `issue_credential_v2` — Emisión de credencial activa de control **C** (`2/5`) | [`cg2_DQgs39w2x47ugtkZ`](https://dev.culturago.cl/credentials/cg2_DQgs39w2x47ugtkZ) (`token_id=18`) | `bf540b617361842476aa37cfabb39afc1b63dc29c04ab31e700a62c3831c1130` | `6494372` | [Ver tx](https://stellar.expert/explorer/testnet/tx/bf540b617361842476aa37cfabb39afc1b63dc29c04ab31e700a62c3831c1130) |
| 3 | `replace_credential` — Reemplazo atómico **A → B** (`preset_solo_pro_category`, `3/5`) | `cg2__aM_RPMxuPg0q8Q8` → [`cg2_P1iYa8ja2hxctE0s`](https://dev.culturago.cl/credentials/cg2_P1iYa8ja2hxctE0s) (`token_id=19`) | `14437af7d8631b446e6466da33578fe96215fda39e88e6320eae77f7cd3ae39c` | `6494373` | [Ver tx](https://stellar.expert/explorer/testnet/tx/14437af7d8631b446e6466da33578fe96215fda39e88e6320eae77f7cd3ae39c) |
| 4 | `revoke_credential` — Revocación de **B** (`revocation_attendance_rectification`, `4/5`) | [`cg2_P1iYa8ja2hxctE0s`](https://dev.culturago.cl/credentials/cg2_P1iYa8ja2hxctE0s) | `997555b9b20a9aa471c9d4ba830657aa4ec71b36ac07e8ee7e606e5a658a30ca` | `6494374` | [Ver tx](https://stellar.expert/explorer/testnet/tx/997555b9b20a9aa471c9d4ba830657aa4ec71b36ac07e8ee7e606e5a658a30ca) |
| 5 | `issue_credential_v2` — Emisión **D** (generación `:r1`) para alcanzar el tope real `5/5` de cuota por sesión | [`cg2_BE-aDowgJhgHgl-W`](https://dev.culturago.cl/credentials/cg2_BE-aDowgJhgHgl-W) (`token_id=20`) | `ae6fa454a1573af2f268ce3efca93e236e05453875ebadaffdb9c615f4fb5f7a` | `6494379` | [Ver tx](https://stellar.expert/explorer/testnet/tx/ae6fa454a1573af2f268ce3efca93e236e05453875ebadaffdb9c615f4fb5f7a) |

### 2. Rechazos reales ejecutados por el servidor (off-chain, `0` transacciones enviadas a Stellar, estado y cuota preservados)

| Prueba ejecutada en DEV | Sesión solicitante | Credencial objetivo | Respuesta del servidor | Estado y cuota verificados después del rechazo |
|---|---|---|---|---|
| Contraste de estado en sesión propietaria | `DEMO-8EE92C` (propietaria) | **B** (`cg2_P1iYa8ja2hxctE0s`, ya `revoked`) | `INVALID_STATE_TRANSITION`: *«No se puede reemplazar una credencial que ya fue revocada»* | `B` permanece `revoked` (ledger `6494374`) · cuota `DEMO-8EE92C` permanece `4 / 5` (`0` tx en red) |
| Aislamiento sobre original reemplazada | `DEMO-A2C9F0` (2.ª sesión) | **A** (`cg2__aM_RPMxuPg0q8Q8`, de `DEMO-8EE92C`) | `UNAUTHORIZED`: *«Operación rechazada: solo podés operar sobre credenciales sintéticas propias de tu sesión»* | `A` permanece `replaced` · cuota `DEMO-A2C9F0` permanece `0 / 5` (`0` tx en red) |
| Aislamiento sobre sucesora revocada | `DEMO-A2C9F0` (2.ª sesión) | **B** (`cg2_P1iYa8ja2hxctE0s`, de `DEMO-8EE92C`) | `UNAUTHORIZED`: *«Operación rechazada: solo podés operar sobre credenciales sintéticas propias de tu sesión»* | `B` permanece `revoked` · cuota `DEMO-A2C9F0` permanece `0 / 5` (`0` tx en red) |
| **Aislamiento sobre credencial activa de control** | `DEMO-A2C9F0` (2.ª sesión) | **C** (`cg2_DQgs39w2x47ugtkZ`, **`Activa`** en `DEMO-8EE92C`) | `UNAUTHORIZED` tanto en intento de `revoke` como de `replace` *(demuestra rechazo por pertenencia y no por estado revocado)* | `C` permanece **`Activa` (`issued`)** en PostgreSQL y Soroban · cuota `DEMO-A2C9F0` permanece `0 / 5` (`0` tx en red) |
| Tope de cuota por sesión (`6.º` intento tras `5/5`) | `DEMO-8EE92C` (`5/5` usadas) | **D** (`cg2_BE-aDowgJhgHgl-W`, `Activa`) | Banner visible `Cuota de escritura por sesión alcanzada (5/5)` + rechazo `RATE_LIMITED`: *«Límite de escritura por sesión alcanzado (5/5 operaciones en esta sesión demo).»* | `D` permanece **`Activa`** · `DEMO-8EE92C.write_count = 5` · cuota diaria `9 / 40` sin desfase (`0` tx en red) |

### 3. Fallos de lectura RPC simulados para mostrar avisos públicos (sin mutar PostgreSQL ni Soroban)

Dado que `https://soroban-testnet.stellar.org` respondió de manera continua durante la corrida, los avisos de indisponibilidad de lectura se reprodujeron mediante inyección controlada de fallos de lectura acotada exclusivamente a credenciales sintéticas en DEV (además de su reproducción en CLI con `--rpc-url http://127.0.0.1:1`):

- **Indisponibilidad primaria de Stellar RPC (`0` cookies):** https://dev.culturago.cl/credentials/cg2_DQgs39w2x47ugtkZ?demo=unavailable  
  Muestra *«No se pudo confirmar el estado en Stellar en este momento»*, vigencia `Sin confirmar en Stellar` e integridad `Sin verificar en Stellar`.
- **Fallo parcial al consultar la sucesora `B` tras confirmar `A` en Soroban (`0` cookies):** https://dev.culturago.cl/credentials/cg2__aM_RPMxuPg0q8Q8?demo=successor-unavailable  
  Lee realmente `A` en Soroban Testnet confirmando `Reemplazada` (ledger `6494373`) y simula el fallo únicamente sobre la lectura de `B`, mostrando *«Reemplazo confirmado · estado actual de la sucesora pendiente de verificación»*.

## Revalidación sin sesión de los tres QR V2 originales de noviembre

Comprobada después del despliegue de D4 en navegador limpio (`0` cookies) y mediante `pnpm verify:stellar -- --suite d4`:

| # | Ficha pública sin sesión | Hito / Ledger | Contrato consultado | Vigencia | Coincidencia de huella (`32/32 B`) |
|---:|---|---|---|---|---|
| 1 | [`cg2_5bjYVuqiWWw0JEWP`](https://dev.culturago.cl/credentials/cg2_5bjYVuqiWWw0JEWP) | Nov D2 · `5887587` | `CBKX6WIZ...JNIYHYW6` (`Registro V2`) | `Activa` | `b6cb7b4e2eb15aedd2c5142dfc5c176947fa924df541bd0d9cdf811cd18177ac` (`Huella íntegra`) |
| 2 | [`cg2_qrxLiD7HACX_RFd7`](https://dev.culturago.cl/credentials/cg2_qrxLiD7HACX_RFd7) | Nov D3 · `5940289` | `CBKX6WIZ...JNIYHYW6` (`Registro V2`) | `Activa` | `4709179726d359a6cc041594836c22eb812884da940fcf77bc786bf0a74701e7` (`Huella íntegra`) |
| 3 | [`cg2_bcNUtw-vqL9a_htS`](https://dev.culturago.cl/credentials/cg2_bcNUtw-vqL9a_htS) | Nov D4 · `6027319` | `CBKX6WIZ...JNIYHYW6` (`Registro V2`) | `Activa` | `32cceb2cdfeebf5f821a11c65f4251da6ae25cedd1096f35c6a3cef27c42b523` (`Huella íntegra`) |

## Pruebas automatizadas y reproducción independiente

- **Aplicación + PostgreSQL 17 real (`pnpm test`):** **`49` suites activas aprobadas (`357` pruebas aprobadas, `0` fallos)**, incluyendo `tests/infrastructure/self-service-demo-d4.test.tsx`, `tests/infrastructure/credential-v21-organizer-d2.test.tsx`, `tests/infrastructure/credential-v21-public-d3.test.tsx` y `tests/infrastructure/demo-controls-v21.test.ts`.
- **Contratos Soroban (`pnpm contracts:lint` y `pnpm contracts:test`):** `0` advertencias en `cargo fmt --check` y `clippy`; **`59/59` pruebas aprobadas** (`36` en `cultural-credential-registry` y `23` en `cultural-entity-registry`).
- **Verificador CLI independiente sin llaves (`pnpm verify:stellar -- --suite d4`):** **`7/7` verificaciones concordantes** (`A → B`, `B`, `C`, `D` en V2.1 + `3` credenciales V2 de noviembre) tanto contra DEV en vivo como offline de DEV con `v21-d4-canonical-payloads.json`.
- **Calidad estática y build (`pnpm typecheck`, `pnpm lint --max-warnings=0`, `pnpm build`):** `0` errores, `0` advertencias y `28/28` rutas compiladas.

```bash
pnpm typecheck
pnpm lint --max-warnings=0
pnpm test
pnpm contracts:lint
pnpm contracts:test
pnpm verify:stellar -- --suite d4
pnpm verify:stellar -- --payload-file docs/evidence/2026-12/v21-d4-canonical-payloads.json --suite d4
```

## Secuencia lista para grabación y montaje final (`≤ 3 min`, LibreCue ES + subtítulos EN)

En la carpeta `Week 4 — D4 Demo autoservicio y release` de Google Drive quedaron depositados tanto el **recorrido de pantalla horizontal continuo en 16:9 (`1280x720`, `70,8 s`, `CulturaGO-D4-Recorrido-Autoservicio-Horizontal-Base.mp4`)** como las **14 capturas numeradas** siguiendo el orden exacto del guion:

1. **Portada y entrada autoservicio (`paso-01`, `paso-01b`, `paso-02`, `paso-02b`, `paso-03`):** inicio en `https://dev.culturago.cl` sin invitación ni passkey y apertura de `DEMO-8EE92C` en `/organizer`.
2. **Emisión de `A` y guardado del QR original (`paso-04`):** confirmación de `cg2__aM_RPMxuPg0q8Q8` en ledger `6494371` con vista previa y descarga directa de su QR original.
3. **Corrección `A → B` y revocación de `B` (`paso-05`, `paso-06`):** reemplazo atómico hacia `cg2_P1iYa8ja2hxctE0s` en ledger `6494373` y revocación de `B` en ledger `6494374`.
4. **Regreso al mismo QR original de `A` sin sesión (`paso-07`, `paso-08`):** apertura con `0` cookies de `https://dev.culturago.cl/credentials/cg2__aM_RPMxuPg0q8Q8` mostrando `A` `Reemplazada` y `B` `Revocada` respaldadas por lectura directa de Stellar Testnet.
5. **Tomas breves de controles y compatibilidad (`paso-09`, `paso-10`, `paso-11`, `paso-11b`, `paso-12`):** rechazo `UNAUTHORIZED` en `DEMO-A2C9F0` sobre la credencial activa de control `C` (`0/5` cuota intacta), aviso de cuota `5/5` y rechazo `RATE_LIMITED`, aviso de Stellar RPC no disponible y ficha V2 de noviembre (`cg2_bcNUtw-vqL9a_htS`) activa e íntegra.

## Decisiones, obstáculos y aprendizajes

1. **Decisión — Guardado del QR original en el instante de emisión y credencial activa de control para probar pertenencia:** presentar el código QR descargable dentro del mismo bloque de confirmación de `Paso A` elimina fricción para que un evaluador conserve el QR original antes de modificar la credencial, mientras que usar una credencial activa de control (`C`) al probar la segunda sesión permite demostrar inequívocamente que el rechazo proviene del control de pertenencia (`UNAUTHORIZED`) y no de intentar operar sobre un registro ya revocado (`INVALID_STATE_TRANSITION`).
2. **Obstáculo — Desbordes en móvil (`390x844`) y retención de payloads SSR `__next_f` en navegaciones SPA:** la auditoría inicial en `390x844` reveló solapamiento entre el logo y la barra superior en `/` y desborde horizontal del contrato de 56 caracteres en `/organizer`, corregidos con diseño de encabezado en dos filas en móvil y `break-all`. Además, durante la automatización continua en una sola pestaña, los nodos `<script>self.__next_f.push(...)</script>` del SSR de `/credentials/[publicId]` permanecían en `document.body` tras navegaciones SPA hacia `/organizer`; acotar la verificación al árbol visible del panel y a PostgreSQL confirmó aislamiento total (`0` credenciales cruzadas).
3. **Aprendizaje — Separación explícita entre confirmaciones on-chain, rechazos del servidor y fallos de lectura simulados:** distinguir en la matriz y en la UI qué operaciones generaron transacciones reales en Stellar Testnet (`5` confirmaciones), cuáles fueron bloqueadas preventivamente por el servidor sin consumir cuota ni enviar XDR a la red, y cuáles simularon indisponibilidad de lectura RPC hace que cada captura sea auditable sin ambigüedad por un revisor independiente.

## Siguiente paso del SOW

De acuerdo con la sección `07 After the sprint` del SOW de diciembre de 2026, el siguiente paso seleccionado por CulturaGO al cierre de este segundo Instaward es la **postulación a SCF Build Award**, acompañada del cierre documental del programa (Devlog de 800–1.500 palabras, Closing Form y planes complementarios en Stellar Passport).

## Enlaces y evidencia

- **URL de inicio para el evaluador:** https://dev.culturago.cl · https://dev.culturago.cl/organizer
- **Pull Request D4 (`PR #30`):** https://github.com/viniciorm/culturago-stellar/pull/30
- **CI de `PR #30` (GitHub Actions):** https://github.com/viniciorm/culturago-stellar/actions/runs/52394253558
- **Matriz completa de criterios, resultados y evidencia D4:** [`v21-d4-release-matrix.md`](../../evidence/2026-12/v21-d4-release-matrix.md)
- **Checklist actualizado del sprint:** [`checklist.md`](checklist.md)
- **Guía de verificación independiente:** [`independent-verification-guide.md`](independent-verification-guide.md)
- **Ficha pública de `A` (original reemplazada → muestra `B` revocada):** https://dev.culturago.cl/credentials/cg2__aM_RPMxuPg0q8Q8
- **Ficha pública de `B` (sucesora revocada):** https://dev.culturago.cl/credentials/cg2_P1iYa8ja2hxctE0s
- **Ficha pública de `C` (control activa):** https://dev.culturago.cl/credentials/cg2_DQgs39w2x47ugtkZ
- **Evidencia maestra del recorrido autoservicio D4:** [`v21-d4-self-service-release-evidence.json`](../../evidence/2026-12/v21-d4-self-service-release-evidence.json)
- **Respaldo RPC `getTransaction` (5 transacciones reales en Testnet, ledgers `6494371`–`6494379`):** [`v21-d4-rpc-transactions.json`](../../evidence/2026-12/v21-d4-rpc-transactions.json)
- **Respaldo RPC `simulateTransaction` y reportes CLI `7/7`:** [`v21-d4-rpc-readbacks.json`](../../evidence/2026-12/v21-d4-rpc-readbacks.json)
- **Paquete de payloads canónicos D4 para verificación offline de DEV:** [`v21-d4-canonical-payloads.json`](../../evidence/2026-12/v21-d4-canonical-payloads.json)
- **Estado reconciliado exportado desde PostgreSQL DEV (`culturago_dev`):** [`v21-d4-postgres-reconciliation.json`](../../evidence/2026-12/v21-d4-postgres-reconciliation.json)
- **Códigos QR guardados de la corrida D4 (`A`, `B` y `C` en SVG/PNG):** [`docs/evidence/2026-12/qr/`](../../evidence/2026-12/qr/)
- **Carpeta Google Drive Week 4 (changelog, matriz, bitácora, capturas y recorrido horizontal base):** https://drive.google.com/drive/folders/1_RDkn4w-tAHDDL2efg0YvzdCYO5NZPou

## Estado de envío en Stellar Passport

- **Submit deliverable (Changelog D4 con evidencia):** [`week-4.md`](week-4.md) y [`v21-d4-release-matrix.md`](../../evidence/2026-12/v21-d4-release-matrix.md) listos en GitHub y Google Drive; **pendiente de envío manual en Stellar Passport** tras fusión de `PR #30`.
- **Submit video (Demo pública ≤ 3 min):** Recorrido horizontal base (`1280x720`, `70,8 s`) y capturas depositados en la carpeta `Week 4` de Google Drive; **pendiente de grabación de narración en LibreCue por Vini, montaje final con subtítulos en inglés y envío en Stellar Passport**.
- **Submit social proof (Post bilingüe ES/EN en X):** **Pendiente de publicación en X y envío en Stellar Passport**.
