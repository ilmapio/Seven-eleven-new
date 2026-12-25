-- SEVEN ELEVEN: collaudo di riconciliazione crediti.
-- Nessuna richiesta a una banca, nessun pagamento reale, nessun invio di email.
-- Eseguire come amministratore del database. Ogni dato sintetico viene
-- annullato tramite una sub-transazione e verificato dopo il rollback.
DO $test$
DECLARE
  u1 uuid := gen_random_uuid(); u2 uuid := gen_random_uuid();
  ref1 text := 'TEST-SE-' || gen_random_uuid()::text;
  ref2 text := 'TEST-SE-' || gen_random_uuid()::text;
  tx1 text := 'test-' || gen_random_uuid()::text;
  o1 uuid; o2 uuid; x uuid; c1 bigint; c2 bigint; n bigint;
  rejected boolean;
BEGIN
  BEGIN
    INSERT INTO auth.users (id, email, email_confirmed_at, raw_user_meta_data)
      VALUES (u1, u1::text || '@example.invalid', now(), '{}'::jsonb),
             (u2, u2::text || '@example.invalid', now(), '{}'::jsonb);
    o1 := public.se_bunq_register_checkout(u1, 30, ref1);
    o2 := public.se_bunq_register_checkout(u2, 30, ref2);
    rejected := false;
    BEGIN
      PERFORM public.se_bunq_confirm_payment(ref1, tx1, 29, 'EUR');
    EXCEPTION WHEN OTHERS THEN
      IF SQLERRM <> 'Order or amount mismatch' THEN RAISE; END IF;
      rejected := true;
    END;
    IF NOT rejected THEN RAISE EXCEPTION 'TEST FAILED amount mismatch accepted'; END IF;
    SELECT purchased_credits INTO c1 FROM public.wallets WHERE user_id=u1;
    IF c1 IS DISTINCT FROM 0 THEN RAISE EXCEPTION 'TEST FAILED credit on invalid payment'; END IF;
    x := public.se_bunq_confirm_payment(ref1,tx1,30,'EUR');
    IF x IS DISTINCT FROM o1 THEN RAISE EXCEPTION 'TEST FAILED order id mismatch'; END IF;
    x := public.se_bunq_confirm_payment(ref1,tx1,30,'EUR');
    IF x IS DISTINCT FROM o1 THEN RAISE EXCEPTION 'TEST FAILED idempotence'; END IF;
    rejected := false;
    BEGIN
      PERFORM public.se_bunq_confirm_payment(ref2,tx1,30,'EUR');
    EXCEPTION WHEN OTHERS THEN
      IF SQLERRM <> 'Payment already registered' THEN RAISE; END IF;
      rejected := true;
    END;
    IF NOT rejected THEN RAISE EXCEPTION 'TEST FAILED duplicate transaction accepted for other user'; END IF;
    SELECT purchased_credits INTO c1 FROM public.wallets WHERE user_id=u1;
    SELECT purchased_credits INTO c2 FROM public.wallets WHERE user_id=u2;
    SELECT count(*) INTO n FROM se_payment_backend.receipt_queue WHERE order_id=o1;
    IF c1 IS DISTINCT FROM 30 OR c2 IS DISTINCT FROM 0 OR n<>1 THEN RAISE EXCEPTION 'TEST FAILED final balances or receipt queue'; END IF;
    RAISE EXCEPTION USING ERRCODE='ZX001', MESSAGE='TESTS PASSED; force rollback';
  EXCEPTION WHEN SQLSTATE 'ZX001' THEN
    NULL;
  END;
  IF EXISTS(SELECT 1 FROM auth.users WHERE id IN (u1,u2)) OR
     EXISTS(SELECT 1 FROM public.credit_payment_orders WHERE id IN (o1,o2)) OR
     EXISTS(SELECT 1 FROM public.wallets WHERE user_id IN (u1,u2)) OR
     EXISTS(SELECT 1 FROM se_payment_backend.receipt_queue WHERE order_id IN (o1,o2))
    THEN RAISE EXCEPTION 'TEST FAILED rollback verification'; END IF;
END $test$;
SELECT 'PASS: 30 EUR -> 30 credits once; wrong amount rejected; duplicate transaction for second user rejected; exactly one receipt queued; synthetic data rolled back' AS test_result;
