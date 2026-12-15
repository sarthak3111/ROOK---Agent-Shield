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
const ALLOWLIST_EXTEND_AMOUNT: u32 = 30 * DAY_IN_LEDGERS;
const ALLOWLIST_TTL_THRESHOLD: u32 = ALLOWLIST_EXTEND_AMOUNT - DAY_IN_LEDGERS;
pub const MAX_ALLOWED_RECIPIENTS: u32 = 50;

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum AllowlistError {
    SmartAccountNotInstalled = 3300,
    RecipientNotAllowed = 3301,
    NotAllowed = 3302,
    AlreadyInstalled = 3303,
    EmptyAllowlist = 3304,
    OnlyCallContractAllowed = 3305,
    RecipientAlreadyAllowed = 3306,
    RecipientNotFound = 3307,
    TooManyRecipients = 3308,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct AllowlistAccountParams {
    pub allowed_recipients: Vec<Address>,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct AllowlistData {
    pub allowed_recipients: Vec<Address>,
}

#[contracttype]
pub enum AllowlistStorageKey {
    AccountContext(Address, u32),
}

#[contractevent]
#[derive(Clone, Debug)]
pub struct AllowlistInstalled {
    #[topic]
    pub smart_account: Address,
    pub context_rule_id: u32,
    pub recipient_count: u32,
}

#[contractevent]
#[derive(Clone)]
pub struct AllowlistEnforced {
    #[topic]
    pub smart_account: Address,
    pub context_rule_id: u32,
    pub recipient: Address,
}

#[contractevent]
#[derive(Clone, Debug)]
pub struct AllowlistUninstalled {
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

fn load_allowlist(e: &Env, context_rule_id: u32, smart_account: &Address) -> AllowlistData {
    let key = AllowlistStorageKey::AccountContext(smart_account.clone(), context_rule_id);
    e.storage()
        .persistent()
        .get(&key)
        .inspect(|_| {
            e.storage().persistent().extend_ttl(
                &key,
                ALLOWLIST_TTL_THRESHOLD,
                ALLOWLIST_EXTEND_AMOUNT,
            );
        })
        .unwrap_or_else(|| panic_with_error!(e, AllowlistError::SmartAccountNotInstalled))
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
pub struct AgentAllowlistPolicyContract;

#[contractimpl]
impl Policy for AgentAllowlistPolicyContract {
    type AccountParams = AllowlistAccountParams;

    fn enforce(
        e: &Env,
        context: Context,
        authenticated_signers: Vec<Signer>,
        context_rule: ContextRule,
        smart_account: Address,
    ) {
        smart_account.require_auth();

        if authenticated_signers.is_empty() {
            panic_with_error!(e, AllowlistError::NotAllowed);
        }

        let data = load_allowlist(e, context_rule.id, &smart_account);

        match context {
            Context::Contract(ContractContext { fn_name, args, .. }) => {
                if fn_name != symbol_short!("transfer") {
                    panic_with_error!(e, AllowlistError::NotAllowed);
                }

                let from_val = args
                    .get(0)
                    .unwrap_or_else(|| panic_with_error!(e, AllowlistError::NotAllowed));
                let from_addr = Address::try_from_val(e, &from_val)
                    .unwrap_or_else(|_| panic_with_error!(e, AllowlistError::NotAllowed));
                if from_addr != smart_account {
                    panic_with_error!(e, AllowlistError::NotAllowed);
                }

                let to_val = args
                    .get(1)
                    .unwrap_or_else(|| panic_with_error!(e, AllowlistError::NotAllowed));
                let recipient = Address::try_from_val(e, &to_val)
                    .unwrap_or_else(|_| panic_with_error!(e, AllowlistError::NotAllowed));

                if !data.allowed_recipients.contains(&recipient) {
                    panic_with_error!(e, AllowlistError::RecipientNotAllowed);
                }

                AllowlistEnforced {
                    smart_account,
                    context_rule_id: context_rule.id,
                    recipient,
                }
                .publish(e);
            }
            _ => {
                panic_with_error!(e, AllowlistError::NotAllowed);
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
            panic_with_error!(e, AllowlistError::OnlyCallContractAllowed);
        }

        let unique = deduplicate_recipients(e, &install_params.allowed_recipients);
        if unique.is_empty() {
            panic_with_error!(e, AllowlistError::EmptyAllowlist);
        }
        if unique.len() > MAX_ALLOWED_RECIPIENTS {
            panic_with_error!(e, AllowlistError::TooManyRecipients);
        }

        let key = AllowlistStorageKey::AccountContext(smart_account.clone(), context_rule.id);
        if e.storage().persistent().has(&key) {
            panic_with_error!(e, AllowlistError::AlreadyInstalled);
        }

        let recipient_count = unique.len();
        let data = AllowlistData {
            allowed_recipients: unique,
        };
        e.storage().persistent().set(&key, &data);
        e.storage().persistent().extend_ttl(
            &key,
            ALLOWLIST_TTL_THRESHOLD,
            ALLOWLIST_EXTEND_AMOUNT,
        );

        AllowlistInstalled {
            smart_account,
            context_rule_id: context_rule.id,
            recipient_count,
        }
        .publish(e);
    }

    fn uninstall(e: &Env, context_rule: ContextRule, smart_account: Address) {
        smart_account.require_auth();

        let key = AllowlistStorageKey::AccountContext(smart_account.clone(), context_rule.id);
        if !e.storage().persistent().has(&key) {
            panic_with_error!(e, AllowlistError::SmartAccountNotInstalled);
        }

        e.storage().persistent().remove(&key);

        AllowlistUninstalled {
            smart_account,
            context_rule_id: context_rule.id,
        }
        .publish(e);
    }
}

#[contractimpl]
impl AgentAllowlistPolicyContract {
    pub fn get_allowlist_data(
        e: Env,
        context_rule_id: u32,
        smart_account: Address,
    ) -> AllowlistData {
        load_allowlist(&e, context_rule_id, &smart_account)
    }

    pub fn add_recipient(
        e: Env,
        recipient: Address,
        context_rule: ContextRule,
        smart_account: Address,
    ) {
        smart_account.require_auth();

        let key = AllowlistStorageKey::AccountContext(smart_account.clone(), context_rule.id);
        let mut data = load_allowlist(&e, context_rule.id, &smart_account);

        if data.allowed_recipients.contains(&recipient) {
            panic_with_error!(&e, AllowlistError::RecipientAlreadyAllowed);
        }
        if data.allowed_recipients.len() >= MAX_ALLOWED_RECIPIENTS {
            panic_with_error!(&e, AllowlistError::TooManyRecipients);
        }

        data.allowed_recipients.push_back(recipient.clone());
        e.storage().persistent().set(&key, &data);
        e.storage().persistent().extend_ttl(
            &key,
            ALLOWLIST_TTL_THRESHOLD,
            ALLOWLIST_EXTEND_AMOUNT,
        );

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

        let key = AllowlistStorageKey::AccountContext(smart_account.clone(), context_rule.id);
        let mut data = load_allowlist(&e, context_rule.id, &smart_account);

        let idx = data
            .allowed_recipients
            .first_index_of(&recipient)
            .unwrap_or_else(|| panic_with_error!(&e, AllowlistError::RecipientNotFound));

        data.allowed_recipients.remove(idx);
        e.storage().persistent().set(&key, &data);
        e.storage().persistent().extend_ttl(
            &key,
            ALLOWLIST_TTL_THRESHOLD,
            ALLOWLIST_EXTEND_AMOUNT,
        );

        RecipientRemoved {
            smart_account,
            context_rule_id: context_rule.id,
            recipient,
        }
        .publish(&e);
    }
}
