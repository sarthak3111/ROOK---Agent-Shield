#![no_std]

use soroban_sdk::{
    auth::{Context, ContractContext},
    contract, contracterror, contractevent, contractimpl, contracttype, panic_with_error,
    symbol_short, Address, Env, TryFromVal, Vec,
};
use stellar_accounts::{
    policies::Policy,
    smart_account::{ContextRule, ContextRuleType, Signer},
};

#[cfg(test)]
mod test;

const DAY_IN_LEDGERS: u32 = 17_280;
const GUARD_EXTEND_AMOUNT: u32 = 30 * DAY_IN_LEDGERS;
const GUARD_TTL_THRESHOLD: u32 = GUARD_EXTEND_AMOUNT - DAY_IN_LEDGERS;
pub const MAX_ALLOWED_RECIPIENTS: u32 = 50;

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum GuardError {
    SmartAccountNotInstalled = 3300,
    RecipientNotAllowed = 3301,
    NotAllowed = 3302,
    AlreadyInstalled = 3303,
    EmptyAllowlist = 3304,
    OnlyCallContractAllowed = 3305,
    RecipientAlreadyAllowed = 3306,
    RecipientNotFound = 3307,
    TooManyRecipients = 3308,
    AgentPaused = 3309,
    ExceedsPerTxLimit = 3310,
    InvalidMaxPerTx = 3311,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct GuardAccountParams {
    pub allowed_recipients: Vec<Address>,
    pub max_per_tx: i128,
    pub paused: bool,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct GuardPolicyData {
    pub allowed_recipients: Vec<Address>,
    pub max_per_tx: i128,
    pub paused: bool,
}

#[contracttype]
pub enum GuardStorageKey {
    AccountContext(Address, u32),
}

#[contractevent]
#[derive(Clone, Debug)]
pub struct GuardInstalled {
    #[topic]
    pub smart_account: Address,
    pub context_rule_id: u32,
    pub recipient_count: u32,
    pub max_per_tx: i128,
    pub paused: bool,
}

#[contractevent]
#[derive(Clone)]
pub struct GuardEnforced {
    #[topic]
    pub smart_account: Address,
    pub context_rule_id: u32,
    pub recipient: Address,
    pub amount: i128,
}

#[contractevent]
#[derive(Clone, Debug)]
pub struct GuardUninstalled {
    #[topic]
    pub smart_account: Address,
    pub context_rule_id: u32,
}

#[contractevent]
#[derive(Clone, Debug)]
pub struct RecipientAdded {
    #[topic]
    pub smart_account: Address,
    pub context_rule_id: u32,
    pub recipient: Address,
}

#[contractevent]
#[derive(Clone, Debug)]
pub struct RecipientRemoved {
    #[topic]
    pub smart_account: Address,
    pub context_rule_id: u32,
    pub recipient: Address,
}

#[contractevent]
#[derive(Clone, Debug)]
pub struct MaxPerTxUpdated {
    #[topic]
    pub smart_account: Address,
    pub context_rule_id: u32,
    pub max_per_tx: i128,
}

#[contractevent]
#[derive(Clone, Debug)]
pub struct PauseStateChanged {
    #[topic]
    pub smart_account: Address,
    pub context_rule_id: u32,
    pub paused: bool,
}

fn load_guard_data(e: &Env, context_rule_id: u32, smart_account: &Address) -> GuardPolicyData {
    let key = GuardStorageKey::AccountContext(smart_account.clone(), context_rule_id);
    e.storage()
        .persistent()
        .get(&key)
        .inspect(|_| {
            e.storage().persistent().extend_ttl(
                &key,
                GUARD_TTL_THRESHOLD,
                GUARD_EXTEND_AMOUNT,
            );
        })
        .unwrap_or_else(|| panic_with_error!(e, GuardError::SmartAccountNotInstalled))
}

fn save_guard_data(
    e: &Env,
    context_rule_id: u32,
    smart_account: &Address,
    data: &GuardPolicyData,
) {
    let key = GuardStorageKey::AccountContext(smart_account.clone(), context_rule_id);
    e.storage().persistent().set(&key, data);
    e.storage().persistent().extend_ttl(
        &key,
        GUARD_TTL_THRESHOLD,
        GUARD_EXTEND_AMOUNT,
    );
}

fn deduplicate_recipients(e: &Env, input: &Vec<Address>) -> Vec<Address> {
    let mut unique = Vec::new(e);
    for addr in input.iter() {
        if !unique.contains(&addr) {
            unique.push_back(addr);
        }
    }
    unique
}

#[contract]
pub struct AgentGuardPolicyContract;

#[contractimpl]
impl Policy for AgentGuardPolicyContract {
    type AccountParams = GuardAccountParams;

    fn enforce(
        e: &Env,
        context: Context,
        authenticated_signers: Vec<Signer>,
        context_rule: ContextRule,
        smart_account: Address,
    ) {
        smart_account.require_auth();

        if authenticated_signers.is_empty() {
            panic_with_error!(e, GuardError::NotAllowed);
        }

        let data = load_guard_data(e, context_rule.id, &smart_account);

        if data.paused {
            panic_with_error!(e, GuardError::AgentPaused);
        }

        match context {
            Context::Contract(ContractContext { fn_name, args, .. }) => {
                if fn_name != symbol_short!("transfer") {
                    panic_with_error!(e, GuardError::NotAllowed);
                }

                let from_val = args
                    .get(0)
                    .unwrap_or_else(|| panic_with_error!(e, GuardError::NotAllowed));
                let from_addr = Address::try_from_val(e, &from_val)
                    .unwrap_or_else(|_| panic_with_error!(e, GuardError::NotAllowed));
                if from_addr != smart_account {
                    panic_with_error!(e, GuardError::NotAllowed);
                }

                let to_val = args
                    .get(1)
                    .unwrap_or_else(|| panic_with_error!(e, GuardError::NotAllowed));
                let recipient = Address::try_from_val(e, &to_val)
                    .unwrap_or_else(|_| panic_with_error!(e, GuardError::NotAllowed));

                let amount_val = args
                    .get(2)
                    .unwrap_or_else(|| panic_with_error!(e, GuardError::NotAllowed));
                let amount = i128::try_from_val(e, &amount_val)
                    .unwrap_or_else(|_| panic_with_error!(e, GuardError::NotAllowed));

                if amount <= 0 || amount > data.max_per_tx {
                    panic_with_error!(e, GuardError::ExceedsPerTxLimit);
                }

                if !data.allowed_recipients.contains(&recipient) {
                    panic_with_error!(e, GuardError::RecipientNotAllowed);
                }

                GuardEnforced {
                    smart_account,
                    context_rule_id: context_rule.id,
                    recipient,
                    amount,
                }
                .publish(e);
            }
            _ => {
                panic_with_error!(e, GuardError::NotAllowed);
            }
        }
    }

    fn install(
        e: &Env,
        install_params: Self::AccountParams,
        context_rule: ContextRule,
        smart_account: Address,
    ) {
        smart_account.require_auth();

        if !matches!(context_rule.context_type, ContextRuleType::CallContract(_)) {
            panic_with_error!(e, GuardError::OnlyCallContractAllowed);
        }

        if install_params.max_per_tx <= 0 {
            panic_with_error!(e, GuardError::InvalidMaxPerTx);
        }

        let unique = deduplicate_recipients(e, &install_params.allowed_recipients);
        if unique.is_empty() {
            panic_with_error!(e, GuardError::EmptyAllowlist);
        }
        if unique.len() > MAX_ALLOWED_RECIPIENTS {
            panic_with_error!(e, GuardError::TooManyRecipients);
        }

        let key = GuardStorageKey::AccountContext(smart_account.clone(), context_rule.id);
        if e.storage().persistent().has(&key) {
            panic_with_error!(e, GuardError::AlreadyInstalled);
        }

        let recipient_count = unique.len();
        let data = GuardPolicyData {
            allowed_recipients: unique,
            max_per_tx: install_params.max_per_tx,
            paused: install_params.paused,
        };
        save_guard_data(e, context_rule.id, &smart_account, &data);

        GuardInstalled {
            smart_account,
            context_rule_id: context_rule.id,
            recipient_count,
            max_per_tx: install_params.max_per_tx,
            paused: install_params.paused,
        }
        .publish(e);
    }

    fn uninstall(e: &Env, context_rule: ContextRule, smart_account: Address) {
        smart_account.require_auth();

        let key = GuardStorageKey::AccountContext(smart_account.clone(), context_rule.id);
        if !e.storage().persistent().has(&key) {
            panic_with_error!(e, GuardError::SmartAccountNotInstalled);
        }

        e.storage().persistent().remove(&key);

        GuardUninstalled {
            smart_account,
            context_rule_id: context_rule.id,
        }
        .publish(e);
    }
}

#[contractimpl]
impl AgentGuardPolicyContract {
    pub fn get_guard_data(
        e: Env,
        context_rule_id: u32,
        smart_account: Address,
    ) -> GuardPolicyData {
        load_guard_data(&e, context_rule_id, &smart_account)
    }

    pub fn add_recipient(
        e: Env,
        recipient: Address,
        context_rule: ContextRule,
        smart_account: Address,
    ) {
        smart_account.require_auth();

        let mut data = load_guard_data(&e, context_rule.id, &smart_account);

        if data.allowed_recipients.contains(&recipient) {
            panic_with_error!(&e, GuardError::RecipientAlreadyAllowed);
        }
        if data.allowed_recipients.len() >= MAX_ALLOWED_RECIPIENTS {
            panic_with_error!(&e, GuardError::TooManyRecipients);
        }

        data.allowed_recipients.push_back(recipient.clone());
        save_guard_data(&e, context_rule.id, &smart_account, &data);

        RecipientAdded {
            smart_account,
            context_rule_id: context_rule.id,
            recipient,
        }
        .publish(&e);
    }

    pub fn remove_recipient(
        e: Env,
        recipient: Address,
        context_rule: ContextRule,
        smart_account: Address,
    ) {
        smart_account.require_auth();

        let mut data = load_guard_data(&e, context_rule.id, &smart_account);

        let idx = data
            .allowed_recipients
            .first_index_of(&recipient)
            .unwrap_or_else(|| panic_with_error!(&e, GuardError::RecipientNotFound));

        data.allowed_recipients.remove(idx);
        save_guard_data(&e, context_rule.id, &smart_account, &data);

        RecipientRemoved {
            smart_account,
            context_rule_id: context_rule.id,
            recipient,
        }
        .publish(&e);
    }

    pub fn set_max_per_tx(
        e: Env,
        max_per_tx: i128,
        context_rule: ContextRule,
        smart_account: Address,
    ) {
        smart_account.require_auth();

        if max_per_tx <= 0 {
            panic_with_error!(&e, GuardError::InvalidMaxPerTx);
        }

        let mut data = load_guard_data(&e, context_rule.id, &smart_account);
        data.max_per_tx = max_per_tx;
        save_guard_data(&e, context_rule.id, &smart_account, &data);

        MaxPerTxUpdated {
            smart_account,
            context_rule_id: context_rule.id,
            max_per_tx,
        }
        .publish(&e);
    }

    pub fn set_paused(
        e: Env,
        paused: bool,
        context_rule: ContextRule,
        smart_account: Address,
    ) {
        smart_account.require_auth();

        let mut data = load_guard_data(&e, context_rule.id, &smart_account);
        data.paused = paused;
        save_guard_data(&e, context_rule.id, &smart_account, &data);

        PauseStateChanged {
            smart_account,
            context_rule_id: context_rule.id,
            paused,
        }
        .publish(&e);
    }
}
