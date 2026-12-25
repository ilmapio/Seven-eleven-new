-- SEVEN ELEVEN — provider-independent reconciliation, draft for review.
-- NOT DEPLOYED. A separately authenticated/trusted payment verifier must
-- establish final incoming settlement, amount, reference and transaction ID.
-- No payment link, browser return, mobile screenshot or customer claim
-- is treated as bank confirmation. Do not enable on an unauthorized account.
CREATE SCHEMA se_reference_payments;
REVOKE ALL ON SCHEMA se_reference_payments FROM PUBLIC, anon, authenticated, service_role;
GRANT USAGE ON SCHEMA se_reference_payments TO authenticated, service_role;

CREATE TABLE se_reference_payments.orders (
  order_id uuid PRIMARY KEY REFERENCES public.credit_payment_orders(id),
  reference text NOT NULL UNIQUE CHECK(reference ~ '^SE-[0-9A-F]{32}$')
);
ALTER TABLE se_reference_payments.orders ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE se_reference_payments.orders FROM PUBLIC, anon, authenticated, service_role;

CREATE FUNCTION se_reference_payments.create_order(p_amount integer)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $body$
DECLARE
  v_user uuid := auth.uid();
  v_order uuid;
  v_ref text;
BEGIN
  IF v_user IS NULL OR NOT EXISTS (
    SELECT 1 FROM auth.users u WHERE u.id = v_user AND u.email_confirmed_at IS NOT NULL
  ) THEN RAISE EXCEPTION 'Confirmed login required'; END IF;
  IF p_amount IS NULL OR p_amount NOT BETWEEN 10 AND 500 THEN
    RAISE EXCEPTION 'Choose a whole number of euros from 10 to 500';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.wallets w WHERE w.user_id = v_user) THEN
    RAISE EXCEPTION 'Wallet missing';
  END IF;
  INSERT INTO public.credit_payment_orders(user_id, amount_eur)
    VALUES(v_user, p_amount) RETURNING id INTO v_order;
  v_ref := 'SE-' || upper(replace(v_order::text, '-', ''));
  INSERT INTO se_reference_payments.orders(order_id, reference)
    VALUES(v_order, v_ref);
  RETURN jsonb_build_object('order_id', v_order, 'reference', v_ref, 'amount_eur', p_amount);
END;
$body$;
REVOKE ALL ON FUNCTION se_reference_payments.create_order(integer) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION se_reference_payments.create_order(integer) TO authenticated;

CREATE FUNCTION public.se_create_reference_credit_order(p_amount integer)
RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path = '' AS $body$
  SELECT se_reference_payments.create_order(p_amount);
$body$;
REVOKE ALL ON FUNCTION public.se_create_reference_credit_order(integer) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.se_create_reference_credit_order(integer) TO authenticated;

CREATE FUNCTION se_reference_payments.confirm_order(
  p_reference text, p_source text, p_transaction_id text, p_amount_cents bigint, p_currency text
)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $body$
DECLARE
  v_order public.credit_payment_orders%ROWTYPE;
  v_reference text := upper(btrim(p_reference));
  v_source text := lower(btrim(p_source));
  v_tx text := btrim(p_transaction_id);
  v_payment text;
BEGIN
  IF v_reference IS NULL OR v_reference !~ '^SE-[0-9A-F]{32}$' OR
     v_source IS NULL OR v_source !~ '^[a-z][a-z0-9_-]{0,31}$' OR
     v_tx IS NULL OR v_tx !~ '^[A-Za-z0-9._/-]{1,120}$' OR
     p_currency IS DISTINCT FROM 'EUR' OR p_amount_cents IS NULL OR p_amount_cents <= 0
  THEN RAISE EXCEPTION 'Invalid verified payment'; END IF;
  v_payment := v_source || ':' || v_tx;

  SELECT o.* INTO v_order FROM public.credit_payment_orders o
    JOIN se_reference_payments.orders r ON r.order_id=o.id
    WHERE r.reference=v_reference FOR UPDATE OF o;
  IF NOT FOUND OR p_amount_cents IS DISTINCT FROM v_order.amount_eur::bigint * 100
    THEN RAISE EXCEPTION 'Order or amount mismatch'; END IF;
  IF v_order.credited_at IS NOT NULL THEN
    IF v_order.provider_payment_id IS DISTINCT FROM v_payment THEN
      RAISE EXCEPTION 'Order already paid by another transaction';
    END IF;
    RETURN v_order.id;
  END IF;
  IF EXISTS(SELECT 1 FROM public.credit_payment_orders o
    WHERE o.provider_payment_id IN (v_tx,v_payment) AND o.id<>v_order.id) THEN
    RAISE EXCEPTION 'Payment already registered';
  END IF;
  UPDATE public.credit_payment_orders SET provider_payment_id=v_payment, credited_at=now()
    WHERE id=v_order.id;
  UPDATE public.wallets SET purchased_credits=purchased_credits+v_order.amount_eur
    WHERE user_id=v_order.user_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Wallet missing'; END IF;
  INSERT INTO se_payment_backend.receipt_queue(order_id) VALUES(v_order.id);
  RETURN v_order.id;
END;
$body$;
REVOKE ALL ON FUNCTION se_reference_payments.confirm_order(text,text,text,bigint,text)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION se_reference_payments.confirm_order(text,text,text,bigint,text) TO service_role;

CREATE FUNCTION public.se_confirm_verified_reference_payment(
  p_reference text, p_source text, p_transaction_id text, p_amount_cents bigint, p_currency text
)
RETURNS uuid LANGUAGE sql SECURITY INVOKER SET search_path = '' AS $body$
  SELECT se_reference_payments.confirm_order(p_reference,p_source,p_transaction_id,p_amount_cents,p_currency);
$body$;
REVOKE ALL ON FUNCTION public.se_confirm_verified_reference_payment(text,text,text,bigint,text)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.se_confirm_verified_reference_payment(text,text,text,bigint,text) TO service_role;
