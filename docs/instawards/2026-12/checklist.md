# Instawards diciembre 2026 · Checklist de entrega

Base de GitHub al arranque: `98f4d1e0886cf2796d4bdae2b807b4274e12a58d`.
El SHA desplegado y la verificación pública se registran por separado. La
[matriz de noviembre](../../evidence/v2-d4-credential-matrix.md) conserva los
tres QR, el contrato V2 original, las transacciones y los ledgers de referencia.

## SOW · Aceptación técnica

### D1 · Registro Soroban V2.1 y compatibilidad · 27 h

- [x] Registrar la base de código del sprint.
- [x] Compilar el WASM V2.1 y ejecutar las pruebas locales de reemplazo para participant.
- [ ] Vincular el operador al emisor de demo en la nueva instancia de Testnet.
- [x] Probar autorización del emisor, reintento idempotente, rechazo de reemplazo tras revocación y de dos sucesores distintos para el mismo original.
- [ ] Desplegar una nueva instancia en Stellar Testnet. Guardar dirección, SHA y huella WASM.
- [ ] Confirmar una transacción que sustituya A por B para la misma participación de forma atómica. Guardar hash, ledger y lecturas RPC de ambos registros y sus vínculos.
- [ ] Verificar, sin sesión, los tres QR de noviembre con el registro V2 original y registrar las URL y resultados.

### D2 · Organizador, reconciliación y controles de demo · 39 h

- [ ] Revocar y reemplazar con datos predefinidos desde el organizador.
- [ ] Registrar antes de enviar y actualizar PostgreSQL tras confirmación y lectura concordante. Probar reintentos, una operación efectiva y un solo sucesor.
- [ ] Aislar sesiones y datos sintéticos, usar firmante Testnet dedicado, serializar envíos y aplicar cuotas por sesión y por día.
- [ ] Guardar recorrido, transacciones confirmadas y pruebas de propiedad y cuotas.

### D3 · QR público y verificación independiente · 24 h

- [ ] Abrir V2 y V2.1 sin sesión. Mostrar activo, revocado y reemplazado, incluido el vínculo y estado confirmado del sucesor.
- [ ] Publicar ejemplos y CLI de lectura o guía RPC que reproduzca estados, vínculos y comparación de huellas.
- [ ] Probar y documentar el aviso de RPC no disponible.

### D4 · Demo autoservicio y release · 30 h

- [ ] Desplegar en DEV. Entradas visibles en inicio y organizador sin invitación ni passkey.
- [ ] Ejecutar en sesión limpia: emitir A, reemplazar por B, revocar B y abrir QR de A sin sesión. Mostrar que B fue revocada y que otra sesión no puede modificar A ni B.
- [ ] Mostrar avisos de cuota y RPC no disponible. Revalidar los tres QR de noviembre.
- [ ] Publicar URL, recorrido grabado, changelog y matriz con fichas, transacciones, RPC guardado y pruebas PostgreSQL y Soroban.

## Stellar Passport · Entregas semanales

| Semana | Submit deliverable | Submit video | Submit social proof |
|---|---|---|---|
| D1 | ☐ Changelog con evidencia | ☐ Demo pública ≤3 min | ☐ Post público en X |
| D2 | ☐ Changelog con evidencia | ☐ Demo pública ≤3 min | ☐ Post público en X |
| D3 | ☐ Changelog con evidencia | ☐ Demo pública ≤3 min | ☐ Post público en X |
| D4 | ☐ Changelog con evidencia | ☐ Demo pública ≤3 min | ☐ Post público en X |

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
- [ ] Kit de marca de la guía. Reutilizar logos SVG/PNG claros y oscuros, colores y tipografías. Actualizar capturas, descripciones y enlaces.
- [ ] Dejar constancia del siguiente paso del SOW: postulación a SCF Build Award.

## Evidencia de arranque · 15 de diciembre

Las tres fichas de noviembre devolvieron HTTP 200 y mostraron
«Integridad confirmada en Stellar Testnet» en consultas sin sesión. La segunda
ficha agotó el tiempo en el primer intento y respondió al repetir la consulta.
Este control de arranque se repite tras desplegar V2.1.

- [D2 · ledger 5887587](https://dev.culturago.cl/credentials/cg2_5bjYVuqiWWw0JEWP)
- [D3 · ledger 5940289](https://dev.culturago.cl/credentials/cg2_qrxLiD7HACX_RFd7)
- [D4 · ledger 6027319](https://dev.culturago.cl/credentials/cg2_bcNUtw-vqL9a_htS)

## Fuentes

- [Guía para participantes de Instawards Chile](https://bastianstudio.notion.site/Gu-a-para-participantes-de-Instawards-Chile-3fe3206352c681029cb2ea32345a17b5)
- SOW de diciembre y tarjetas del sprint en Stellar Passport.
- [Cierre de noviembre en Airtable](../airtable-closeout.md)
