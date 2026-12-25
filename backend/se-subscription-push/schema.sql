CREATE TABLE private.se_push_devices (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
 endpoint text NOT NULL UNIQUE CHECK(length(endpoint) <= 2048),
 p256dh text NOT NULL CHECK(length(p256dh) <= 128),
 auth_key text NOT NULL CHECK(length(auth_key) <= 64),
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE private.se_push_jobs (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 subscription_id uuid NOT NULL REFERENCES public.subscriptions(id) ON DELETE CASCADE,
 device_id uuid NOT NULL REFERENCES private.se_push_devices(id) ON DELETE CASCADE,
 created_at timestamptz NOT NULL DEFAULT now(),
 next_attempt_at timestamptz NOT NULL DEFAULT now(),
 lease_until timestamptz,
 attempts integer NOT NULL DEFAULT 0,
 sent_at timestamptz,
 last_error text,
 UNIQUE(subscription_id,device_id)
);
CREATE INDEX se_push_jobs_due_idx ON private.se_push_jobs(next_attempt_at) WHERE sent_at IS NULL;
ALTER TABLE private.se_push_devices ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.se_push_jobs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.se_push_devices,private.se_push_jobs FROM PUBLIC,anon,authenticated;
CREATE FUNCTION private.se_subscription_push_dispatch() RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v_token text;
BEGIN
 IF NOT EXISTS (SELECT 1 FROM private.se_push_jobs j WHERE j.sent_at IS NULL AND j.attempts<8 AND j.next_attempt_at<=now() AND (j.lease_until IS NULL OR j.lease_until<=now()) AND j.created_at>now()-interval '24 hours') THEN RETURN; END IF;
 SELECT decrypted_secret INTO v_token FROM vault.decrypted_secrets WHERE name='se_push_dispatch_token' LIMIT 1;
 IF v_token IS NULL THEN RETURN; END IF;
 PERFORM net.http_post(url:='https://yprzyibumflsqzailalm.supabase.co/functions/v1/se-subscription-push',headers:=jsonb_build_object('content-type','application/json','x-se-push-token',v_token),body:='{"action":"dispatch"}'::jsonb,timeout_milliseconds:=10000);
END;
$$;
REVOKE ALL ON FUNCTION private.se_subscription_push_dispatch() FROM PUBLIC,anon,authenticated;
CREATE FUNCTION private.se_enqueue_subscription_push() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF NEW.status='pending' AND NEW.plan IN ('daily','monthly','quarterly','semiannual','annual','premium','platinum') THEN
   INSERT INTO private.se_push_jobs(subscription_id,device_id)
   SELECT NEW.id,d.id FROM private.se_push_devices d JOIN auth.users u ON u.id=d.user_id
   WHERE u.raw_app_meta_data->>'role'='admin'
   ON CONFLICT(subscription_id,device_id) DO NOTHING;
   BEGIN
     PERFORM private.se_subscription_push_dispatch();
   EXCEPTION WHEN OTHERS THEN
     -- Durable jobs remain available to cron even if the notification dispatch fails.
     NULL;
   END;
 END IF;
 RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION private.se_enqueue_subscription_push() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER se_enqueue_subscription_push AFTER INSERT ON public.subscriptions FOR EACH ROW EXECUTE FUNCTION private.se_enqueue_subscription_push();

-- Retry schedule (apply once after the Edge Function is active):
SELECT cron.schedule('se-subscription-push-retry','* * * * *',$$select private.se_subscription_push_dispatch();$$);
-- VAPID keys and dispatch token are stored separately in Vault, never in the repository.
