# Week 1 · D1 · Registro Soroban V2.1

Estado: en desarrollo. Base: `98f4d1e0886cf2796d4bdae2b807b4274e12a58d`.

## Cambios

- Reemplazo atómico de una credencial de participación. El contrato deriva del original el emisor, sujeto, evento, familia y alcance. La corrección usa un identificador y una huella distintos.
- Vínculos persistentes de original a sucesor y de sucesor a original. Un reintento idéntico devuelve el token ya asignado.
- Prueba automatizada de los vínculos, el reintento, el rechazo a un operador sin rol emisor, a un sucesor distinto y al reemplazo tras revocación.

## Resultado al arranque

Las tres fichas de noviembre mostraron integridad confirmada en Testnet sin sesión. El registro V2.1 tiene previsto un despliegue nuevo e independiente. La dirección V2.1, la transacción confirmada A → B, el ledger y las lecturas de ambos registros quedan pendientes de incorporar.

## Evidencias

- [Checklist y control de compatibilidad de arranque](checklist.md)
- [Matriz de noviembre](../../evidence/v2-d4-credential-matrix.md)
- Pendientes de Week 1: PR y CI, evidencia V2.1 en Testnet, video y publicación en X.

Pruebas locales al 15 de diciembre: 34 del registro de credenciales y 23 del
registro de entidades aprobadas. La primera ejecución detectó una solicitud
duplicada de autorización en el mismo marco de Soroban. Se corrigió para
autorizar una sola vez por entrada y se repitió toda la suite.

Compilación WASM aprobada con Stellar CLI 27.1.0. Artefacto local optimizado:
19.155 bytes, SHA-256
`da64bc9feef293078aafd49326b3120b1db5979e9caf9c2a0e37d48c896bc4c2`.
