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
        name: soroban_sdk::String::from_str(token.env(), "Agent Guarded Spend"),
        signers: vec![token.env(), signer.clone()],
        signer_ids: vec![token.env(), 1],
        policies: vec![token.env(), policy.clone()],
        policy_ids: vec![token.env(), 1],
        valid_until: None,
    }
}

fn make_transfer_context(
    e: &Env,
    token: &Address,
    from: &Address,
    to: &Address,
    amount: i128,
) -> Context {
    Context::Contract(ContractContext {
        contract: token.clone(),
        fn_name: symbol_short!("transfer"),
        args: vec![e, from.into_val(e), to.into_val(e), amount.into_val(e)],
    })
}

#[test]
fn install_enforce_admin_pause_max_per_tx_and_uninstall_work() {
    let e = Env::default();
    e.mock_all_auths();

    let contract_id = e.register(AgentGuardPolicyContract, ());
    let client = AgentGuardPolicyContractClient::new(&e, &contract_id);

    let smart_account = Address::generate(&e);
    let token = Address::generate(&e);
    let approved = Address::generate(&e);
    let added_later = Address::generate(&e);
    let signer = Signer::External(Address::generate(&e), Bytes::from_slice(&e, &[1u8; 32]));
    let rule = make_rule(1, &token, &signer, &contract_id);

    // Install with 2 XLM max_per_tx (20_000_000 stroops)
    let params = GuardAccountParams {
        allowed_recipients: vec![&e, approved.clone(), approved.clone()],
        max_per_tx: 20_000_000,
        paused: false,
    };
    client.install(&params, &rule, &smart_account);

    let stored = client.get_guard_data(&1, &smart_account);
    assert_eq!(stored.allowed_recipients.len(), 1);
    assert_eq!(stored.max_per_tx, 20_000_000);
    assert!(!stored.paused);

    // Approved recipient & below max_per_tx succeeds
    let ctx_ok = make_transfer_context(&e, &token, &smart_account, &approved, 15_000_000);
    client.enforce(&ctx_ok, &vec![&e, signer.clone()], &rule, &smart_account);

    // Admin adds recipient & updates max_per_tx
    client.add_recipient(&added_later, &rule, &smart_account);
    client.set_max_per_tx(&30_000_000, &rule, &smart_account);
    let stored_updated = client.get_guard_data(&1, &smart_account);
    assert_eq!(stored_updated.allowed_recipients.len(), 2);
    assert_eq!(stored_updated.max_per_tx, 30_000_000);

    // Previously over-limit (25M) now succeeds under updated 30M cap
    let ctx_25m = make_transfer_context(&e, &token, &smart_account, &added_later, 25_000_000);
    client.enforce(&ctx_25m, &vec![&e, signer.clone()], &rule, &smart_account);

    // Pause -> then unpause restores enforcement pass
    client.set_paused(&true, &rule, &smart_account);
    assert!(client.get_guard_data(&1, &smart_account).paused);
    client.set_paused(&false, &rule, &smart_account);
    assert!(!client.get_guard_data(&1, &smart_account).paused);

    client.enforce(&ctx_ok, &vec![&e, signer], &rule, &smart_account);

    client.remove_recipient(&approved, &rule, &smart_account);
    assert_eq!(client.get_guard_data(&1, &smart_account).allowed_recipients.len(), 1);

    client.uninstall(&rule, &smart_account);
}

#[test]
#[should_panic(expected = "Error(Contract, #3301)")]
fn rejects_unauthorized_recipient() {
    let e = Env::default();
    e.mock_all_auths();

    let contract_id = e.register(AgentGuardPolicyContract, ());
    let client = AgentGuardPolicyContractClient::new(&e, &contract_id);

    let smart_account = Address::generate(&e);
    let token = Address::generate(&e);
    let approved = Address::generate(&e);
    let attacker = Address::generate(&e);
    let signer = Signer::External(Address::generate(&e), Bytes::from_slice(&e, &[2u8; 32]));
    let rule = make_rule(1, &token, &signer, &contract_id);

    client.install(
        &GuardAccountParams {
            allowed_recipients: vec![&e, approved],
            max_per_tx: 25_000_000,
            paused: false,
        },
        &rule,
        &smart_account,
    );

    let ctx_bad = make_transfer_context(&e, &token, &smart_account, &attacker, 10_000_000);
    client.enforce(&ctx_bad, &vec![&e, signer], &rule, &smart_account);
}

#[test]
#[should_panic(expected = "Error(Contract, #3310)")]
fn rejects_above_max_per_tx_even_for_approved_recipient() {
    let e = Env::default();
    e.mock_all_auths();

    let contract_id = e.register(AgentGuardPolicyContract, ());
    let client = AgentGuardPolicyContractClient::new(&e, &contract_id);

    let smart_account = Address::generate(&e);
    let token = Address::generate(&e);
    let approved = Address::generate(&e);
    let signer = Signer::External(Address::generate(&e), Bytes::from_slice(&e, &[3u8; 32]));
    let rule = make_rule(1, &token, &signer, &contract_id);

    client.install(
        &GuardAccountParams {
            allowed_recipients: vec![&e, approved.clone()],
            max_per_tx: 20_000_000,
            paused: false,
        },
        &rule,
        &smart_account,
    );

    let ctx_over_per_tx = make_transfer_context(&e, &token, &smart_account, &approved, 25_000_000);
    client.enforce(&ctx_over_per_tx, &vec![&e, signer], &rule, &smart_account);
}

#[test]
#[should_panic(expected = "Error(Contract, #3309)")]
fn rejects_any_payment_when_paused() {
    let e = Env::default();
    e.mock_all_auths();

    let contract_id = e.register(AgentGuardPolicyContract, ());
    let client = AgentGuardPolicyContractClient::new(&e, &contract_id);

    let smart_account = Address::generate(&e);
    let token = Address::generate(&e);
    let approved = Address::generate(&e);
    let signer = Signer::External(Address::generate(&e), Bytes::from_slice(&e, &[4u8; 32]));
    let rule = make_rule(1, &token, &signer, &contract_id);

    client.install(
        &GuardAccountParams {
            allowed_recipients: vec![&e, approved.clone()],
            max_per_tx: 50_000_000,
            paused: false,
        },
        &rule,
        &smart_account,
    );
    client.set_paused(&true, &rule, &smart_account);

    let ctx_small = make_transfer_context(&e, &token, &smart_account, &approved, 1_000_000);
    client.enforce(&ctx_small, &vec![&e, signer], &rule, &smart_account);
}

#[test]
#[should_panic(expected = "Error(Contract, #3302)")]
fn rejects_non_transfer_entrypoint_like_approve() {
    let e = Env::default();
    e.mock_all_auths();

    let contract_id = e.register(AgentGuardPolicyContract, ());
    let client = AgentGuardPolicyContractClient::new(&e, &contract_id);

    let smart_account = Address::generate(&e);
    let token = Address::generate(&e);
    let approved = Address::generate(&e);
    let attacker = Address::generate(&e);
    let signer = Signer::External(Address::generate(&e), Bytes::from_slice(&e, &[5u8; 32]));
    let rule = make_rule(1, &token, &signer, &contract_id);

    client.install(
        &GuardAccountParams {
            allowed_recipients: vec![&e, approved],
            max_per_tx: 50_000_000,
            paused: false,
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
            10_000_000i128.into_val(&e),
        ],
    });
    client.enforce(&ctx_approve, &vec![&e, signer], &rule, &smart_account);
}

#[test]
#[should_panic(expected = "Error(Contract, #3305)")]
fn rejects_non_call_contract_rule() {
    let e = Env::default();
    e.mock_all_auths();

    let contract_id = e.register(AgentGuardPolicyContract, ());
    let client = AgentGuardPolicyContractClient::new(&e, &contract_id);

    let smart_account = Address::generate(&e);
    let approved = Address::generate(&e);
    let signer = Signer::External(Address::generate(&e), Bytes::from_slice(&e, &[6u8; 32]));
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
        &GuardAccountParams {
            allowed_recipients: vec![&e, approved],
            max_per_tx: 50_000_000,
            paused: false,
        },
        &default_rule,
        &smart_account,
    );
}

#[test]
#[should_panic(expected = "Error(Contract, #3311)")]
fn rejects_non_positive_max_per_tx() {
    let e = Env::default();
    e.mock_all_auths();

    let contract_id = e.register(AgentGuardPolicyContract, ());
    let client = AgentGuardPolicyContractClient::new(&e, &contract_id);

    let smart_account = Address::generate(&e);
    let token = Address::generate(&e);
    let approved = Address::generate(&e);
    let signer = Signer::External(Address::generate(&e), Bytes::from_slice(&e, &[7u8; 32]));
    let rule = make_rule(1, &token, &signer, &contract_id);

    client.install(
        &GuardAccountParams {
            allowed_recipients: vec![&e, approved],
            max_per_tx: 0,
            paused: false,
        },
        &rule,
        &smart_account,
    );
}

#[test]
#[should_panic]
fn admin_pause_requires_smart_account_auth() {
    let e = Env::default();
    let contract_id = e.register(AgentGuardPolicyContract, ());
    let client = AgentGuardPolicyContractClient::new(&e, &contract_id);

    let smart_account = Address::generate(&e);
    let token = Address::generate(&e);
    let approved = Address::generate(&e);
    let signer = Signer::External(Address::generate(&e), Bytes::from_slice(&e, &[8u8; 32]));
    let rule = make_rule(1, &token, &signer, &contract_id);

    e.mock_all_auths();
    client.install(
        &GuardAccountParams {
            allowed_recipients: vec![&e, approved],
            max_per_tx: 25_000_000,
            paused: false,
        },
        &rule,
        &smart_account,
    );

    e.set_auths(&[]);
    client.set_paused(&true, &rule, &smart_account);
}

#[test]
#[should_panic]
fn admin_max_per_tx_requires_smart_account_auth() {
    let e = Env::default();
    let contract_id = e.register(AgentGuardPolicyContract, ());
    let client = AgentGuardPolicyContractClient::new(&e, &contract_id);

    let smart_account = Address::generate(&e);
    let token = Address::generate(&e);
    let approved = Address::generate(&e);
    let signer = Signer::External(Address::generate(&e), Bytes::from_slice(&e, &[9u8; 32]));
    let rule = make_rule(1, &token, &signer, &contract_id);

    e.mock_all_auths();
    client.install(
        &GuardAccountParams {
            allowed_recipients: vec![&e, approved],
            max_per_tx: 25_000_000,
            paused: false,
        },
        &rule,
        &smart_account,
    );

    e.set_auths(&[]);
    client.set_max_per_tx(&999_000_000, &rule, &smart_account);
}
