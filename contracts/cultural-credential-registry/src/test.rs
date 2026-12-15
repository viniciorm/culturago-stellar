// Criterio: lore/credenciales-v2-soroban.md — unicidad, historial y evidencia V2.
#![cfg(test)]

use super::*;
use soroban_sdk::{
    testutils::{Address as _, Events, Ledger},
    BytesN, Env, Symbol,
};
use stellar_access::access_control as access;

struct Setup<'a> {
    env: Env,
    contract_id: Address,
    client: CulturalCredentialRegistryClient<'a>,
    admin: Address,
    issuer: Address,
    revoker: Address,
    issuer_id: BytesN<32>,
}

fn setup<'a>() -> Setup<'a> {
    let env = Env::default();
    env.mock_all_auths();
    let admin = Address::generate(&env);
    let issuer = Address::generate(&env);
    let revoker = Address::generate(&env);
    let contract_id = env.register(
        CulturalCredentialRegistry,
        (&admin, &issuer, &revoker, 1u32),
    );
    let client = CulturalCredentialRegistryClient::new(&env, &contract_id);
    let issuer_id = BytesN::from_array(&env, &[7; 32]);
    client.link_issuer_operator(&issuer_id, &issuer);
    client.link_issuer_operator(&issuer_id, &revoker);
    Setup {
        env,
        contract_id,
        client,
        admin,
        issuer,
        revoker,
        issuer_id,
    }
}

/// Lee el rol desde dentro del contexto del contrato (storage inaccesible afuera).
fn has_role(s: &Setup, account: &Address, role: &str) -> bool {
    s.env.as_contract(&s.contract_id, || {
        access::has_role(&s.env, account, &Symbol::new(&s.env, role)).is_some()
    })
}

fn id(env: &Env, byte: u8) -> BytesN<32> {
    BytesN::from_array(env, &[byte; 32])
}

#[test]
fn issues_credential_with_unique_token_id() {
    let s = setup();
    let token_id = s.client.issue_credential(
        &s.issuer,
        &id(&s.env, 1),
        &s.issuer_id,
        &id(&s.env, 2),
        &id(&s.env, 3),
        &1,
        &id(&s.env, 9),
        &1,
    );
    assert_eq!(token_id, 1);

    let record = s.client.get_credential(&id(&s.env, 1)).expect("record");
    assert_eq!(record.token_id, 1);
    assert_eq!(record.issuer_id, s.issuer_id);
    assert_eq!(record.issued_by, s.issuer);
    assert!(!record.revoked);

    let by_token = s.client.get_credential_by_token_id(&1).expect("by token");
    assert_eq!(by_token.credential_id, id(&s.env, 1));
}

#[test]
fn repeated_issue_with_same_payload_is_idempotent() {
    let s = setup();
    let credential_id = id(&s.env, 1);
    s.client.issue_credential(
        &s.issuer,
        &credential_id,
        &s.issuer_id,
        &id(&s.env, 2),
        &id(&s.env, 3),
        &1,
        &id(&s.env, 9),
        &1,
    );
    let token_id = s.client.issue_credential(
        &s.issuer,
        &credential_id,
        &s.issuer_id,
        &id(&s.env, 2),
        &id(&s.env, 3),
        &1,
        &id(&s.env, 9),
        &1,
    );
    // Repetición idempotente: mismo token_id, sin duplicar estado
    assert_eq!(token_id, 1);
    let record = s.client.get_credential(&credential_id).expect("record");
    assert_eq!(record.token_id, 1);
    assert!(!record.revoked);
}

#[test]
fn issue_with_different_payload_same_business_key_fails() {
    let s = setup();
    s.client.issue_credential(
        &s.issuer,
        &id(&s.env, 1),
        &s.issuer_id,
        &id(&s.env, 2),
        &id(&s.env, 3),
        &1,
        &id(&s.env, 9),
        &1,
    );
    // Distinto credential_id, misma clave de negocio
    let result = s.client.try_issue_credential(
        &s.issuer,
        &id(&s.env, 11),
        &s.issuer_id,
        &id(&s.env, 2),
        &id(&s.env, 3),
        &1,
        &id(&s.env, 9),
        &1,
    );
    assert_eq!(result, Err(Ok(ContractError::AlreadyExists)));
}

#[test]
fn rejects_unlinked_operator_even_with_role() {
    let s = setup();
    let other_issuer_id = id(&s.env, 77);
    // issuer tiene el rol ISSUER global pero NO está vinculado a other_issuer_id
    let result = s.client.try_issue_credential(
        &s.issuer,
        &id(&s.env, 1),
        &other_issuer_id,
        &id(&s.env, 2),
        &id(&s.env, 3),
        &1,
        &id(&s.env, 9),
        &1,
    );
    assert_eq!(result, Err(Ok(ContractError::IssuerOperatorNotLinked)));
}

#[test]
fn rejects_unknown_credential_type() {
    let s = setup();
    let result = s.client.try_issue_credential(
        &s.issuer,
        &id(&s.env, 1),
        &s.issuer_id,
        &id(&s.env, 2),
        &id(&s.env, 3),
        &99,
        &id(&s.env, 9),
        &1,
    );
    assert_eq!(result, Err(Ok(ContractError::UnknownCredentialType)));
}

#[test]
fn rejects_unknown_hash_schema() {
    let s = setup();
    let result = s.client.try_issue_credential(
        &s.issuer,
        &id(&s.env, 1),
        &s.issuer_id,
        &id(&s.env, 2),
        &id(&s.env, 3),
        &1,
        &id(&s.env, 9),
        &99,
    );
    assert_eq!(result, Err(Ok(ContractError::UnsupportedHashSchema)));
}

#[test]
fn revoke_preserves_record_and_is_idempotent_by_reason() {
    let s = setup();
    let credential_id = id(&s.env, 1);
    s.client.issue_credential(
        &s.issuer,
        &credential_id,
        &s.issuer_id,
        &id(&s.env, 2),
        &id(&s.env, 3),
        &1,
        &id(&s.env, 9),
        &1,
    );

    s.client
        .revoke_credential(&s.revoker, &credential_id, &Some(id(&s.env, 50)));
    let record = s
        .client
        .get_credential(&credential_id)
        .expect("record preserved");
    assert!(record.revoked);
    assert!(record.revoked_ledger.is_some());

    // Misma razón: éxito idempotente
    s.client
        .revoke_credential(&s.revoker, &credential_id, &Some(id(&s.env, 50)));

    // Razón distinta: AlreadyRevoked
    let result = s
        .client
        .try_revoke_credential(&s.revoker, &credential_id, &Some(id(&s.env, 51)));
    assert_eq!(result, Err(Ok(ContractError::AlreadyRevoked)));

    // Verificación falla tras revocación
    assert!(!s
        .client
        .verify_credential(&credential_id, &id(&s.env, 9), &1));
}

#[test]
fn revoking_unknown_credential_fails() {
    let s = setup();
    let result = s
        .client
        .try_revoke_credential(&s.revoker, &id(&s.env, 99), &None);
    assert_eq!(result, Err(Ok(ContractError::NotFound)));
}

#[test]
fn revoke_requires_revoker_role_and_link() {
    let s = setup();
    let credential_id = id(&s.env, 1);
    s.client.issue_credential(
        &s.issuer,
        &credential_id,
        &s.issuer_id,
        &id(&s.env, 2),
        &id(&s.env, 3),
        &1,
        &id(&s.env, 9),
        &1,
    );

    // issuer tiene rol ISSUER pero no REVOKER
    let result = s
        .client
        .try_revoke_credential(&s.issuer, &credential_id, &None);
    assert_eq!(result, Err(Ok(ContractError::Unauthorized)));

    // revoker vinculado puede revocar
    s.client
        .revoke_credential(&s.revoker, &credential_id, &None);
    assert!(
        s.client
            .get_credential(&credential_id)
            .expect("record")
            .revoked
    );
}

#[test]
fn unlinked_operator_cannot_issue_or_revoke() {
    let s = setup();
    let credential_id = id(&s.env, 1);
    s.client.issue_credential(
        &s.issuer,
        &credential_id,
        &s.issuer_id,
        &id(&s.env, 2),
        &id(&s.env, 3),
        &1,
        &id(&s.env, 9),
        &1,
    );

    s.client.unlink_issuer_operator(&s.issuer_id, &s.revoker);
    let result = s
        .client
        .try_revoke_credential(&s.revoker, &credential_id, &None);
    assert_eq!(result, Err(Ok(ContractError::IssuerOperatorNotLinked)));

    // Re-vincular restaura la capacidad
    s.client.link_issuer_operator(&s.issuer_id, &s.revoker);
    s.client
        .revoke_credential(&s.revoker, &credential_id, &None);
}

#[test]
fn verify_credential_matches_exactly() {
    let s = setup();
    let credential_id = id(&s.env, 1);
    let meta = id(&s.env, 9);
    s.client.issue_credential(
        &s.issuer,
        &credential_id,
        &s.issuer_id,
        &id(&s.env, 2),
        &id(&s.env, 3),
        &1,
        &meta,
        &1,
    );

    assert!(s.client.verify_credential(&credential_id, &meta, &1));
    assert!(!s
        .client
        .verify_credential(&credential_id, &id(&s.env, 8), &1));
    assert!(!s.client.verify_credential(&credential_id, &meta, &2));
    assert!(!s.client.verify_credential(&id(&s.env, 2), &meta, &1));
}

#[test]
fn token_ids_are_monotonic() {
    let s = setup();
    let t1 = s.client.issue_credential(
        &s.issuer,
        &id(&s.env, 1),
        &s.issuer_id,
        &id(&s.env, 2),
        &id(&s.env, 3),
        &1,
        &id(&s.env, 9),
        &1,
    );
    let t2 = s.client.issue_credential(
        &s.issuer,
        &id(&s.env, 11),
        &s.issuer_id,
        &id(&s.env, 12),
        &id(&s.env, 3),
        &1,
        &id(&s.env, 19),
        &1,
    );
    assert_eq!(t1, 1);
    assert_eq!(t2, 2);
}

#[test]
fn admin_manages_roles_and_schema() {
    let s = setup();
    let third = Address::generate(&s.env);

    s.client.grant_issuer(&s.admin, &third);
    assert!(has_role(&s, &third, ISSUER_ROLE));
    s.client.revoke_issuer(&s.admin, &third);
    assert!(!has_role(&s, &third, ISSUER_ROLE));

    s.client.allow_hash_schema(&2);
    s.client.link_issuer_operator(&s.issuer_id, &s.issuer);
    // Esquema 2 ahora admitido
    let token = s.client.issue_credential(
        &s.issuer,
        &id(&s.env, 1),
        &s.issuer_id,
        &id(&s.env, 2),
        &id(&s.env, 3),
        &1,
        &id(&s.env, 9),
        &2,
    );
    assert_eq!(token, 1);
}

#[test]
fn two_step_admin_transfer() {
    let s = setup();
    let new_admin = Address::generate(&s.env);
    s.env.ledger().with_mut(|l| l.sequence_number = 1000);

    s.client.transfer_admin(&new_admin, &2000);
    s.client.accept_admin_transfer();

    let another = Address::generate(&s.env);
    s.client.grant_issuer(&new_admin, &another);
    assert!(has_role(&s, &another, ISSUER_ROLE));
}

#[test]
fn v2_participations_do_not_collide_and_active_duplicate_is_rejected() {
    let s = setup();
    s.client.allow_hash_schema(&2);
    let a = id(&s.env, 21);
    let b = id(&s.env, 22);
    let subject = id(&s.env, 23);
    let event = id(&s.env, 24);
    let scope_a = id(&s.env, 25);
    let scope_b = id(&s.env, 26);
    let digest = id(&s.env, 27);
    assert_eq!(
        s.client.issue_credential_v2(
            &s.issuer,
            &a,
            &s.issuer_id,
            &subject,
            &event,
            &101,
            &scope_a,
            &digest
        ),
        1
    );
    assert_eq!(
        s.client.issue_credential_v2(
            &s.issuer,
            &b,
            &s.issuer_id,
            &subject,
            &event,
            &101,
            &scope_b,
            &digest
        ),
        2
    );
    assert_eq!(s.client.get_v2_scope(&a), Some(scope_a.clone()));
    assert!(s.client.verify_credential(&a, &digest, &2));
    assert!(s.client.verify_credential(&b, &digest, &2));
    assert_eq!(
        s.client.try_issue_credential_v2(
            &s.issuer,
            &id(&s.env, 30),
            &s.issuer_id,
            &subject,
            &event,
            &101,
            &scope_a,
            &digest
        ),
        Err(Ok(ContractError::AlreadyExists))
    );
    assert_eq!(
        s.client.issue_credential_v2(
            &s.issuer,
            &a,
            &s.issuer_id,
            &subject,
            &event,
            &101,
            &scope_a,
            &digest
        ),
        1
    );
}

#[test]
fn v2_reissue_preserves_revoked_history_and_prevents_id_reuse() {
    let s = setup();
    s.client.allow_hash_schema(&2);
    let a = id(&s.env, 31);
    let b = id(&s.env, 32);
    let subject = id(&s.env, 33);
    let event = id(&s.env, 34);
    let scope = id(&s.env, 35);
    let digest = id(&s.env, 36);
    s.client.issue_credential_v2(
        &s.issuer,
        &a,
        &s.issuer_id,
        &subject,
        &event,
        &101,
        &scope,
        &digest,
    );
    s.client.revoke_credential(&s.revoker, &a, &None);
    assert_eq!(
        s.client.issue_credential_v2(
            &s.issuer,
            &b,
            &s.issuer_id,
            &subject,
            &event,
            &101,
            &scope,
            &digest
        ),
        2
    );
    assert!(!s.client.verify_credential(&a, &digest, &2));
    assert!(s.client.get_credential(&a).unwrap().revoked);
    assert!(s.client.verify_credential(&b, &digest, &2));
    s.client.revoke_credential(&s.revoker, &b, &None);
    assert_eq!(
        s.client.try_issue_credential_v2(
            &s.issuer,
            &a,
            &s.issuer_id,
            &subject,
            &event,
            &101,
            &scope,
            &digest
        ),
        Err(Ok(ContractError::AlreadyExists))
    );
}

#[test]
fn v2_rejects_wrong_issuer_scope_and_invalid_family_scope() {
    let s = setup();
    s.client.allow_hash_schema(&2);
    let a = id(&s.env, 41);
    let subject = id(&s.env, 42);
    let event = id(&s.env, 43);
    let scope = id(&s.env, 44);
    let digest = id(&s.env, 45);
    assert_eq!(
        s.client.try_issue_credential_v2(
            &s.issuer,
            &a,
            &id(&s.env, 99),
            &subject,
            &event,
            &101,
            &scope,
            &digest
        ),
        Err(Ok(ContractError::IssuerOperatorNotLinked))
    );
    assert_eq!(
        s.client.try_issue_credential_v2(
            &s.issuer,
            &a,
            &s.issuer_id,
            &subject,
            &event,
            &1,
            &scope,
            &digest
        ),
        Err(Ok(ContractError::UnknownCredentialType))
    );
    assert_eq!(
        s.client.try_issue_credential_v2(
            &s.issuer,
            &a,
            &s.issuer_id,
            &subject,
            &event,
            &103,
            &scope,
            &digest
        ),
        Err(Ok(ContractError::InvalidInput))
    );
    assert_eq!(
        s.client.try_issue_credential_v2(
            &s.issuer,
            &a,
            &s.issuer_id,
            &subject,
            &event,
            &101,
            &id(&s.env, 0),
            &digest
        ),
        Err(Ok(ContractError::InvalidInput))
    );
}

#[test]
fn v2_requires_signature_and_explicit_schema_enablement() {
    let s = setup();
    let a = id(&s.env, 51);
    let subject = id(&s.env, 52);
    let event = id(&s.env, 53);
    let scope = id(&s.env, 54);
    let digest = id(&s.env, 55);
    assert_eq!(
        s.client.try_issue_credential_v2(
            &s.issuer,
            &a,
            &s.issuer_id,
            &subject,
            &event,
            &101,
            &scope,
            &digest
        ),
        Err(Ok(ContractError::UnsupportedHashSchema))
    );
    s.client.allow_hash_schema(&2);
    s.env.set_auths(&[]);
    assert!(s
        .client
        .try_issue_credential_v2(
            &s.issuer,
            &a,
            &s.issuer_id,
            &subject,
            &event,
            &101,
            &scope,
            &digest
        )
        .is_err());
}

#[test]
fn v2_staff_has_one_scope_and_coexists_with_v1() {
    let s = setup();
    s.client.allow_hash_schema(&2);
    let subject = id(&s.env, 62);
    let event = id(&s.env, 63);
    let digest = id(&s.env, 64);
    let zero = id(&s.env, 0);
    assert_eq!(
        s.client.issue_credential_v2(
            &s.issuer,
            &id(&s.env, 61),
            &s.issuer_id,
            &subject,
            &event,
            &103,
            &zero,
            &digest
        ),
        1
    );
    assert_eq!(
        s.client.issue_credential(
            &s.issuer,
            &id(&s.env, 65),
            &s.issuer_id,
            &subject,
            &event,
            &1,
            &digest,
            &1
        ),
        2
    );
    assert_eq!(
        s.client.try_issue_credential_v2(
            &s.issuer,
            &id(&s.env, 66),
            &s.issuer_id,
            &subject,
            &event,
            &103,
            &zero,
            &digest
        ),
        Err(Ok(ContractError::AlreadyExists))
    );
}

#[test]
fn replacement_preserves_participation_and_links_across_retries() {
    let s = setup();
    s.client.allow_hash_schema(&2);
    let original = id(&s.env, 1);
    let successor = id(&s.env, 8);
    let subject = id(&s.env, 2);
    let event = id(&s.env, 3);
    let original_digest = id(&s.env, 9);
    let digest = id(&s.env, 10);
    let scope = id(&s.env, 6);
    let original_token = s.client.issue_credential_v2(
        &s.issuer,
        &original,
        &s.issuer_id,
        &subject,
        &event,
        &101,
        &scope,
        &original_digest,
    );
    assert_eq!(original_token, 1);
    assert!(s.client.verify_credential(&original, &original_digest, &2));

    let token = s
        .client
        .replace_credential(&s.issuer, &original, &successor, &digest);
    assert_eq!(token, 2);
    assert_eq!(s.client.get_successor(&original), Some(successor.clone()));
    assert_eq!(s.client.get_predecessor(&successor), Some(original.clone()));
    assert_eq!(s.client.get_predecessor(&original), None);
    assert_eq!(s.client.get_successor(&successor), None);
    assert_eq!(s.client.get_v2_scope(&original), Some(scope.clone()));
    assert_eq!(s.client.get_v2_scope(&successor), Some(scope));

    // A queda marcada como reemplazada (no revocada, pero no pasa verify_credential activa).
    let original_record = s.client.get_credential(&original).unwrap();
    let successor_record = s.client.get_credential(&successor).unwrap();
    assert!(!original_record.revoked);
    assert!(!successor_record.revoked);
    assert_eq!(successor_record.issuer_id, original_record.issuer_id);
    assert_eq!(successor_record.subject_id, original_record.subject_id);
    assert_eq!(successor_record.event_id, original_record.event_id);
    assert_eq!(
        successor_record.credential_type,
        original_record.credential_type
    );
    assert_eq!(successor_record.hash_schema, original_record.hash_schema);
    assert_eq!(successor_record.metadata_hash, digest);
    assert!(!s.client.verify_credential(&original, &original_digest, &2));
    assert!(s.client.verify_credential(&successor, &digest, &2));

    // Reintento idéntico: devuelve el mismo token sin crear otro sucesor ni emitir eventos.
    let retry_token = s
        .client
        .replace_credential(&s.issuer, &original, &successor, &digest);
    assert_eq!(retry_token, token);
    assert_eq!(s.env.events().all().events().len(), 0);
    assert!(s.client.get_credential_by_token_id(&(token + 1)).is_none());
    assert_eq!(s.client.get_successor(&original), Some(successor.clone()));
    assert_eq!(s.client.get_predecessor(&successor), Some(original.clone()));

    // Mismo ID de sucesor con digest distinto se rechaza y preserva el estado.
    assert_eq!(
        s.client
            .try_replace_credential(&s.issuer, &original, &successor, &id(&s.env, 99)),
        Err(Ok(ContractError::AlreadyExists)),
    );
    assert_eq!(
        s.client.get_credential(&successor).unwrap().metadata_hash,
        digest
    );

    // El reintento idempotente sigue devolviendo el mismo token incluso si B luego se revoca.
    s.client.revoke_credential(&s.revoker, &successor, &None);
    assert_eq!(
        s.client
            .replace_credential(&s.issuer, &original, &successor, &digest),
        token
    );
    assert!(s.client.get_credential(&successor).unwrap().revoked);
    assert!(s.client.get_credential_by_token_id(&(token + 1)).is_none());
}

#[test]
fn replacement_rejects_unauthorized_and_unlinked_operators_preserving_state() {
    let s = setup();
    s.client.allow_hash_schema(&2);
    let original = id(&s.env, 71);
    let successor = id(&s.env, 72);
    let original_digest = id(&s.env, 73);
    let successor_digest = id(&s.env, 74);
    let scope = id(&s.env, 75);

    s.client.issue_credential_v2(
        &s.issuer,
        &original,
        &s.issuer_id,
        &id(&s.env, 2),
        &id(&s.env, 3),
        &101,
        &scope,
        &original_digest,
    );

    // 1. Operador sin rol ISSUER (revoker) es rechazado y preserva estado.
    assert_eq!(
        s.client
            .try_replace_credential(&s.revoker, &original, &successor, &successor_digest),
        Err(Ok(ContractError::Unauthorized)),
    );
    assert_eq!(s.client.get_successor(&original), None);
    assert!(s.client.get_credential(&successor).is_none());
    assert!(s.client.get_predecessor(&successor).is_none());
    assert!(s.client.get_credential_by_token_id(&2).is_none());
    assert!(s.client.verify_credential(&original, &original_digest, &2));

    // 2. Operador con rol ISSUER global vinculado a OTRO emisor es rechazado y preserva estado.
    let foreign_operator = Address::generate(&s.env);
    let foreign_issuer_id = id(&s.env, 88);
    s.client.grant_issuer(&s.admin, &foreign_operator);
    s.client
        .link_issuer_operator(&foreign_issuer_id, &foreign_operator);
    assert_eq!(
        s.client.try_replace_credential(
            &foreign_operator,
            &original,
            &successor,
            &successor_digest
        ),
        Err(Ok(ContractError::IssuerOperatorNotLinked)),
    );
    assert_eq!(s.client.get_successor(&original), None);
    assert!(s.client.get_credential(&successor).is_none());
    assert!(s.client.get_credential_by_token_id(&2).is_none());

    // 3. Operador desvinculado del emisor original es rechazado y preserva estado.
    s.client.unlink_issuer_operator(&s.issuer_id, &s.issuer);
    assert_eq!(
        s.client
            .try_replace_credential(&s.issuer, &original, &successor, &successor_digest),
        Err(Ok(ContractError::IssuerOperatorNotLinked)),
    );
    assert_eq!(s.client.get_successor(&original), None);
    assert!(s.client.get_credential(&successor).is_none());
    s.client.link_issuer_operator(&s.issuer_id, &s.issuer);

    // 4. Llamada sin firma criptográfica del operador falla y preserva estado.
    s.env.set_auths(&[]);
    assert!(s
        .client
        .try_replace_credential(&s.issuer, &original, &successor, &successor_digest)
        .is_err());
    s.env.mock_all_auths();
    assert_eq!(s.client.get_successor(&original), None);
    assert!(s.client.get_credential(&successor).is_none());
    assert!(s.client.get_credential_by_token_id(&2).is_none());
    assert!(s.client.verify_credential(&original, &original_digest, &2));
}

#[test]
fn replacement_rejects_distinct_successor_and_revoked_original_preserving_state() {
    let s = setup();
    s.client.allow_hash_schema(&2);

    // Caso A: Credencial original revocada directamente NO puede reemplazarse.
    let revoked_orig = id(&s.env, 81);
    let rejected_succ = id(&s.env, 82);
    let reason = id(&s.env, 83);
    s.client.issue_credential_v2(
        &s.issuer,
        &revoked_orig,
        &s.issuer_id,
        &id(&s.env, 2),
        &id(&s.env, 3),
        &101,
        &id(&s.env, 84),
        &id(&s.env, 85),
    );
    s.client
        .revoke_credential(&s.revoker, &revoked_orig, &Some(reason.clone()));
    assert_eq!(
        s.client
            .try_replace_credential(&s.issuer, &revoked_orig, &rejected_succ, &id(&s.env, 86)),
        Err(Ok(ContractError::AlreadyRevoked)),
    );
    let preserved_revoked = s.client.get_credential(&revoked_orig).unwrap();
    assert!(preserved_revoked.revoked);
    assert_eq!(preserved_revoked.revoked_reason_hash, Some(reason));
    assert_eq!(s.client.get_successor(&revoked_orig), None);
    assert!(s.client.get_credential(&rejected_succ).is_none());
    assert!(s.client.get_predecessor(&rejected_succ).is_none());
    assert!(s.client.get_credential_by_token_id(&2).is_none());

    // Caso B: Reemplazo válido A -> B, seguido de rechazos que preservan el estado.
    let original = id(&s.env, 91);
    let successor = id(&s.env, 92);
    let distinct_successor = id(&s.env, 93);
    let original_digest = id(&s.env, 94);
    let successor_digest = id(&s.env, 95);
    let distinct_digest = id(&s.env, 96);
    let scope = id(&s.env, 97);

    s.client.issue_credential_v2(
        &s.issuer,
        &original,
        &s.issuer_id,
        &id(&s.env, 2),
        &id(&s.env, 3),
        &101,
        &scope,
        &original_digest,
    );

    // Entradas inválidas (mismo ID o mismo digest) se rechazan sin mutar estado.
    assert_eq!(
        s.client
            .try_replace_credential(&s.issuer, &original, &original, &successor_digest),
        Err(Ok(ContractError::InvalidInput)),
    );
    assert_eq!(
        s.client
            .try_replace_credential(&s.issuer, &original, &successor, &original_digest),
        Err(Ok(ContractError::InvalidInput)),
    );
    assert_eq!(s.client.get_successor(&original), None);
    assert!(s.client.get_credential(&successor).is_none());

    let b_token = s
        .client
        .replace_credential(&s.issuer, &original, &successor, &successor_digest);
    assert_eq!(b_token, 3);

    // Sucesor distinto para el mismo original se rechaza con AlreadyReplaced y preserva estado.
    assert_eq!(
        s.client.try_replace_credential(
            &s.issuer,
            &original,
            &distinct_successor,
            &distinct_digest
        ),
        Err(Ok(ContractError::AlreadyReplaced)),
    );
    assert_eq!(s.client.get_successor(&original), Some(successor.clone()));
    assert_eq!(s.client.get_predecessor(&successor), Some(original.clone()));
    assert!(s.client.get_credential(&distinct_successor).is_none());
    assert!(s.client.get_predecessor(&distinct_successor).is_none());
    assert!(s
        .client
        .get_credential_by_token_id(&(b_token + 1))
        .is_none());
    assert!(s
        .client
        .verify_credential(&successor, &successor_digest, &2));

    // Una credencial ya reemplazada no puede revocarse después.
    assert_eq!(
        s.client.try_revoke_credential(&s.revoker, &original, &None),
        Err(Ok(ContractError::AlreadyReplaced)),
    );
    assert!(!s.client.get_credential(&original).unwrap().revoked);

    // Si el sucesor B se revoca, tampoco puede ser reemplazado después.
    s.client.revoke_credential(&s.revoker, &successor, &None);
    assert_eq!(
        s.client
            .try_replace_credential(&s.issuer, &successor, &id(&s.env, 98), &id(&s.env, 99)),
        Err(Ok(ContractError::AlreadyRevoked)),
    );
    assert_eq!(s.client.get_successor(&successor), None);
    assert!(s.client.get_credential(&id(&s.env, 98)).is_none());
}
