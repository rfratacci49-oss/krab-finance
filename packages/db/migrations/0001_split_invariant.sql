-- Invariant ADR 0005 : Σ ventilations = montant de la transaction, ventilations du même signe.
-- Vérifié en fin de transaction SQL (contrainte différée) pour permettre l'insertion en plusieurs étapes.
CREATE OR REPLACE FUNCTION assert_transaction_balanced(tx_id uuid) RETURNS void AS $$
DECLARE
  tx_amount bigint;
  split_sum bigint;
  split_count integer;
  wrong_sign integer;
BEGIN
  SELECT amount INTO tx_amount FROM "transaction" WHERE id = tx_id;
  IF NOT FOUND THEN
    RETURN; -- transaction supprimée physiquement : ses ventilations partent en cascade
  END IF;
  -- Suppression logique : les ventilations restent attachées et la transaction reste équilibrée ;
  -- les statistiques filtrent transaction.deleted_at IS NULL.
  SELECT COALESCE(SUM(amount), 0), COUNT(*),
         COUNT(*) FILTER (WHERE sign(amount) <> sign(tx_amount))
    INTO split_sum, split_count, wrong_sign
    FROM transaction_split WHERE transaction_id = tx_id;

  IF split_count = 0 THEN
    RAISE EXCEPTION 'La transaction % n''a aucune ventilation', tx_id USING ERRCODE = 'check_violation';
  END IF;
  IF split_sum <> tx_amount THEN
    RAISE EXCEPTION 'Ventilations (%) différentes du montant (%) pour la transaction %', split_sum, tx_amount, tx_id
      USING ERRCODE = 'check_violation';
  END IF;
  IF wrong_sign > 0 THEN
    RAISE EXCEPTION 'Ventilation de signe opposé pour la transaction %', tx_id USING ERRCODE = 'check_violation';
  END IF;
END;
$$ LANGUAGE plpgsql;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION check_transaction_splits() RETURNS trigger AS $$
BEGIN
  IF TG_TABLE_NAME = 'transaction' THEN
    PERFORM assert_transaction_balanced(NEW.id);
  ELSE
    IF TG_OP <> 'INSERT' THEN
      PERFORM assert_transaction_balanced(OLD.transaction_id);
    END IF;
    IF TG_OP <> 'DELETE' AND (TG_OP = 'INSERT' OR NEW.transaction_id IS DISTINCT FROM OLD.transaction_id) THEN
      PERFORM assert_transaction_balanced(NEW.transaction_id);
    END IF;
  END IF;
  RETURN NULL;
END;
$$ LANGUAGE plpgsql;
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER transaction_splits_balance
  AFTER INSERT OR UPDATE OF amount ON "transaction"
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION check_transaction_splits();
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER transaction_split_balance
  AFTER INSERT OR UPDATE OR DELETE ON transaction_split
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION check_transaction_splits();
