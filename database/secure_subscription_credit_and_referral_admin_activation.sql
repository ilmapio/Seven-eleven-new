alter function private.grant_subscription_credits() security definer;
alter function private.reward_referral_subscription() security definer;
revoke all on function private.grant_subscription_credits() from public,anon,authenticated;
revoke all on function private.reward_referral_subscription() from public,anon,authenticated;
alter table public.subscriptions disable trigger reward_referral_on_subscription_activation;