CREATE SCHEMA ops AUTHORIZATION CURRENT_USER;
COMMENT ON SCHEMA ops IS 'Exploitation : logs applicatifs, audit des accès refusés, historique des purges.';

CREATE TYPE ops.log_level AS ENUM ('DEBUG', 'INFO', 'WARN', 'ERROR');

CREATE SEQUENCE ops.app_logs_log_id_seq AS BIGINT;
CREATE TABLE ops.app_logs (
  log_id      BIGINT NOT NULL DEFAULT nextval('ops.app_logs_log_id_seq'),
  ts          TIMESTAMPTZ NOT NULL DEFAULT now(),
  service     VARCHAR(40) NOT NULL,
  level       ops.log_level NOT NULL,
  event       VARCHAR(60) NOT NULL,
  message     TEXT NOT NULL,
  trace_id    CHAR(32),
  span_id     CHAR(16),
  user_sub    VARCHAR(80),
  user_roles  TEXT[],
  http_method VARCHAR(7),
  http_path   VARCHAR(200),
  status_code SMALLINT CHECK (status_code BETWEEN 100 AND 599),
  duration_ms INTEGER CHECK (duration_ms >= 0),
  attributes  JSONB NOT NULL DEFAULT '{}'::jsonb,
  PRIMARY KEY (log_id, ts)
) PARTITION BY RANGE (ts);
ALTER SEQUENCE ops.app_logs_log_id_seq OWNED BY ops.app_logs.log_id;
CREATE TABLE ops.app_logs_default PARTITION OF ops.app_logs DEFAULT;

CREATE INDEX idx_logs_service_ts ON ops.app_logs (service, ts DESC);
CREATE INDEX idx_logs_level_ts   ON ops.app_logs (level, ts DESC) WHERE level IN ('WARN', 'ERROR');
CREATE INDEX idx_logs_denied     ON ops.app_logs (ts DESC) WHERE status_code IN (401, 403);
CREATE INDEX idx_logs_trace      ON ops.app_logs (trace_id) WHERE trace_id IS NOT NULL;

CREATE TABLE ops.purge_history (
  purge_id        BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  executed_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  executed_by     NAME NOT NULL DEFAULT session_user,
  retention_days  INTEGER NOT NULL,
  partitions_dropped TEXT[] NOT NULL,
  rows_deleted    BIGINT NOT NULL
);

CREATE VIEW ops.v_access_denied AS
SELECT ts, service, status_code, user_sub, user_roles, http_method, http_path, message, trace_id
FROM ops.app_logs
WHERE status_code IN (401, 403);

CREATE FUNCTION ops.ensure_log_partitions(p_days_back INT DEFAULT 0, p_days_ahead INT DEFAULT 7)
RETURNS INT LANGUAGE plpgsql SECURITY DEFINER SET search_path = ops, pg_temp AS $$
DECLARE
  d DATE := current_date - p_days_back;
  part TEXT;
  created INT := 0;
BEGIN
  WHILE d <= current_date + p_days_ahead LOOP
    part := 'app_logs_' || to_char(d, 'YYYYMMDD');
    IF to_regclass('ops.' || part) IS NULL THEN
      EXECUTE format('CREATE TABLE ops.%I PARTITION OF ops.app_logs FOR VALUES FROM (%L) TO (%L)',
                     part, d::timestamptz, (d + 1)::timestamptz);
      created := created + 1;
    END IF;
    d := d + 1;
  END LOOP;
  RETURN created;
END $$;

CREATE FUNCTION ops.purge_logs(p_retention_days INT DEFAULT 14)
RETURNS TABLE (partitions_dropped TEXT[], rows_deleted BIGINT)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ops, pg_temp AS $$
DECLARE
  cutoff  DATE := current_date - p_retention_days;
  r       RECORD;
  n       BIGINT;
  dropped TEXT[] := '{}';
  total   BIGINT := 0;
BEGIN
  IF p_retention_days < 1 THEN
    RAISE EXCEPTION 'La rétention doit être d''au moins 1 jour (reçu : %)', p_retention_days;
  END IF;
  FOR r IN
    SELECT c.relname
    FROM pg_inherits i
    JOIN pg_class c ON c.oid = i.inhrelid
    WHERE i.inhparent = 'ops.app_logs'::regclass
      AND c.relname ~ '^app_logs_[0-9]{8}$'
      AND to_date(substring(c.relname FROM 10), 'YYYYMMDD') < cutoff
    ORDER BY c.relname
  LOOP
    EXECUTE format('SELECT count(*) FROM ops.%I', r.relname) INTO n;
    EXECUTE format('ALTER TABLE ops.app_logs DETACH PARTITION ops.%I', r.relname);
    EXECUTE format('DROP TABLE ops.%I', r.relname);
    dropped := dropped || r.relname::text;
    total := total + n;
  END LOOP;
  DELETE FROM ops.app_logs_default WHERE ts < cutoff;
  GET DIAGNOSTICS n = ROW_COUNT;
  total := total + n;

  INSERT INTO ops.purge_history (retention_days, partitions_dropped, rows_deleted)
  VALUES (p_retention_days, dropped, total);

  PERFORM ops.ensure_log_partitions(0, 7);

  partitions_dropped := dropped;
  rows_deleted := total;
  RETURN NEXT;
END $$;
