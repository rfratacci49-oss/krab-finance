-- Invariant ADR 0005 : Σ ventilations = montant de la transaction, ventilations du même signe.
-- Vérifié en fin de transaction SQL (contrainte différée) pour permettre l'insertion en plusieurs étapes.
CREATE OR REPLACE FUNCTION check_transaction_splits() RETURNS trigger AS $$
DECLARE
  tx_id uuid;
  tx_amount bigint;
  tx_deleted timestamptz;
  split_sum bigint;
  split_count integer;
  wrong_sign integer;
BEGIN
  IF TG_TABLE_NAME = 'transaction' THEN
    tx_id := COALESCE(NEW.id, OLD.id);
  ELSE
    tx_id := COALESCE(NEW.transaction_id, OLD.transaction_id);
  END IF;

  SELECT amount, deleted_at INTO tx_amount, tx_deleted FROM "transaction" WHERE id = tx_id;
  IF NOT FOUND THEN
    RETURN NULL; -- transaction supprimée physiquement : ses ventilations partent en cascade
  END IF;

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
