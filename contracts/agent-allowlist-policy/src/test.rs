use super::*;
use soroban_sdk::{
    auth::{Context, ContractContext},
    symbol_short,
    testutils::Address as _,
    vec, Address, Bytes, Env, IntoVal, Vec,
};
use stellar_accounts::smart_account::{ContextRule, ContextRuleType, Signer};

fn make_rule(id: u32, token: &Address, signer: &Signer, policy: &Address) -> ContextRule {
    ContextRule {
        id,
        context_type: ContextRuleType::CallContract(token.clone()),
        name: soroban_sdk::String::from_str(token.env(), "Agent Spend"),
        signers: vec![token.env(), signer.clone()],
        signer_ids: vec![token.env(), 1],
        policies: vec![token.env(), policy.clone()],
        policy_ids: vec![token.env(), 1],
        valid_until: None,
    }
}

fn make_transfer_context(e: &Env, token: &Address, from: &Address, to: &Address, amount: i128) -> Context {
    Context::Contract(ContractContext {
        contract: token.clone(),
        fn_name: symbol_short!("transfer"),
        args: vec![e, from.into_val(e), to.into_val(e), amount.into_val(e)],
    })
}

#[test]
fn install_enforce_admin_and_uninstall_work() {
    let e = Env::default();
    e.mock_all_auths();

    let contract_id = e.register(AgentAllowlistPolicyContract, ());
    let client = AgentAllowlistPolicyContractClient::new(&e, &contract_id);

    let smart_account = Address::generate(&e);
    let token = Address::generate(&e);
    let approved = Address::generate(&e);
    let added_later = Address::generate(&e);
    let signer = Signer::External(Address::generate(&e), Bytes::from_slice(&e, &[1u8; 32]));
    let rule = make_rule(1, &token, &signer, &contract_id);

    let params = AllowlistAccountParams {
        allowed_recipients: vec![&e, approved.clone(), approved.clone()],
    };
    client.install(&params, &rule, &smart_account);

    let stored = client.get_allowlist_data(&1, &smart_account);
    assert_eq!(stored.allowed_recipients.len(), 1);
    assert_eq!(stored.allowed_recipients.get(0).unwrap(), approved);

    // Permitted recipient succeeds
    let ctx_ok = make_transfer_context(&e, &token, &smart_account, &approved, 10_000_000);
    client.enforce(&ctx_ok, &vec![&e, signer.clone()], &rule, &smart_account);

    // Admin adds another recipient, then remove first recipient
    client.add_recipient(&added_later, &rule, &smart_account);
    let stored_after_add = client.get_allowlist_data(&1, &smart_account);
    assert_eq!(stored_after_add.allowed_recipients.len(), 2);

    let ctx_added = make_transfer_context(&e, &token, &smart_account, &added_later, 5_000_000);
    client.enforce(&ctx_added, &vec![&e, signer.clone()], &rule, &smart_account);

    client.remove_recipient(&approved, &rule, &smart_account);
    let stored_after_rm = client.get_allowlist_data(&1, &smart_account);
    assert_eq!(stored_after_rm.allowed_recipients.len(), 1);
    assert_eq!(stored_after_rm.allowed_recipients.get(0).unwrap(), added_later);

    client.uninstall(&rule, &smart_account);
}

#[test]
#[should_panic(expected = "Error(Contract, #3301)")]
fn rejects_unauthorized_recipient() {
    let e = Env::default();
    e.mock_all_auths();

    let contract_id = e.register(AgentAllowlistPolicyContract, ());
    let client = AgentAllowlistPolicyContractClient::new(&e, &contract_id);

    let smart_account = Address::generate(&e);
    let token = Address::generate(&e);
    let approved = Address::generate(&e);
    let attacker = Address::generate(&e);
    let signer = Signer::External(Address::generate(&e), Bytes::from_slice(&e, &[2u8; 32]));
    let rule = make_rule(1, &token, &signer, &contract_id);

    client.install(
        &AllowlistAccountParams {
            allowed_recipients: vec![&e, approved],
        },
        &rule,
        &smart_account,
    );

    let ctx_bad = make_transfer_context(&e, &token, &smart_account, &attacker, 10_000_000);
    client.enforce(&ctx_bad, &vec![&e, signer], &rule, &smart_account);
}

#[test]
#[should_panic(expected = "Error(Contract, #3302)")]
fn rejects_non_transfer_entrypoint_like_approve() {
    let e = Env::default();
    e.mock_all_auths();

    let contract_id = e.register(AgentAllowlistPolicyContract, ());
    let client = AgentAllowlistPolicyContractClient::new(&e, &contract_id);

    let smart_account = Address::generate(&e);
    let token = Address::generate(&e);
    let approved = Address::generate(&e);
    let attacker = Address::generate(&e);
    let signer = Signer::External(Address::generate(&e), Bytes::from_slice(&e, &[3u8; 32]));
    let rule = make_rule(1, &token, &signer, &contract_id);

    client.install(
        &AllowlistAccountParams {
            allowed_recipients: vec![&e, approved],
        },
        &rule,
        &smart_account,
    );

    let ctx_approve = Context::Contract(ContractContext {
        contract: token.clone(),
        fn_name: symbol_short!("approve"),
        args: vec![
            &e,
            smart_account.into_val(&e),
            attacker.into_val(&e),
            100_000_000i128.into_val(&e),
        ],
    });
    client.enforce(&ctx_approve, &vec![&e, signer], &rule, &smart_account);
}

#[test]
#[should_panic(expected = "Error(Contract, #3305)")]
fn rejects_non_call_contract_rule() {
    let e = Env::default();
    e.mock_all_auths();

    let contract_id = e.register(AgentAllowlistPolicyContract, ());
    let client = AgentAllowlistPolicyContractClient::new(&e, &contract_id);

    let smart_account = Address::generate(&e);
    let approved = Address::generate(&e);
    let signer = Signer::External(Address::generate(&e), Bytes::from_slice(&e, &[4u8; 32]));
    let default_rule = ContextRule {
        id: 0,
        context_type: ContextRuleType::Default,
        name: soroban_sdk::String::from_str(&e, "Default"),
        signers: vec![&e, signer],
        signer_ids: vec![&e, 0],
        policies: Vec::new(&e),
        policy_ids: Vec::new(&e),
        valid_until: None,
    };

    client.install(
        &AllowlistAccountParams {
            allowed_recipients: vec![&e, approved],
        },
        &default_rule,
        &smart_account,
    );
}

#[test]
#[should_panic]
fn admin_modification_requires_smart_account_auth() {
    let e = Env::default();
    let contract_id = e.register(AgentAllowlistPolicyContract, ());
    let client = AgentAllowlistPolicyContractClient::new(&e, &contract_id);

    let smart_account = Address::generate(&e);
    let token = Address::generate(&e);
    let approved = Address::generate(&e);
    let attacker = Address::generate(&e);
    let signer = Signer::External(Address::generate(&e), Bytes::from_slice(&e, &[5u8; 32]));
    let rule = make_rule(1, &token, &signer, &contract_id);

    e.mock_all_auths();
    client.install(
        &AllowlistAccountParams {
            allowed_recipients: vec![&e, approved],
        },
        &rule,
        &smart_account,
    );

    // Clear mocked auths: calling add_recipient without smart_account authorization must fail
    e.set_auths(&[]);
    client.add_recipient(&attacker, &rule, &smart_account);
}
