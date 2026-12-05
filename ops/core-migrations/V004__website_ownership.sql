BEGIN;
SET search_path=htqlhdk,public;

ALTER TABLE asset ADD COLUMN ownership jsonb NOT NULL DEFAULT '{"status":"Unverified"}'::jsonb;
CREATE INDEX audit_ownership_rate ON audit_log(actor_id,occurred_at) WHERE action='assets.check';
ALTER TABLE asset ADD CONSTRAINT asset_ownership_shape CHECK (
 jsonb_typeof(ownership)='object'
 AND ownership ? 'status'
 AND ownership->>'status' IN ('Unverified','Challenge','Pending','Checking','Verified','Failed')
 AND (ownership->>'status'<>'Verified' OR (
   ownership->>'method' IN ('File','DnsTxt')
   AND (ownership->>'ownerId')::bigint=owner_id
   AND ownership->>'targetUrl'=base_url
   AND ownership ?& ARRAY['method','ownerId','targetUrl','verifiedAt','validUntil']
   AND (ownership->>'validUntil')::timestamptz > (ownership->>'verifiedAt')::timestamptz
 ))
);

CREATE FUNCTION htqlhdk.ownership_current(asset_id bigint) RETURNS boolean
LANGUAGE sql STABLE SET search_path=htqlhdk,pg_catalog AS $$
 SELECT coalesce((SELECT ownership->>'status'='Verified'
  AND (ownership->>'ownerId')::bigint=owner_id
  AND ownership->>'targetUrl'=base_url
  AND (ownership->>'validUntil')::timestamptz>now()
  FROM htqlhdk.asset WHERE id=asset_id),false)
$$;

CREATE FUNCTION htqlhdk.invalidate_asset_ownership() RETURNS trigger
LANGUAGE plpgsql SET search_path=htqlhdk,pg_catalog AS $$
BEGIN
 IF NEW.base_url IS DISTINCT FROM OLD.base_url OR NEW.owner_id IS DISTINCT FROM OLD.owner_id THEN
  NEW.ownership := '{"status":"Unverified"}'::jsonb;
  UPDATE htqlhdk.scan_plan SET status='Paused' WHERE scope_id IN
   (SELECT id FROM htqlhdk.asset_scope_revision WHERE asset_id=OLD.id) AND status='Active';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER asset_ownership_invalidated BEFORE UPDATE OF base_url,owner_id ON asset
 FOR EACH ROW EXECUTE FUNCTION htqlhdk.invalidate_asset_ownership();

CREATE FUNCTION htqlhdk.guard_verified_scan() RETURNS trigger
LANGUAGE plpgsql SET search_path=htqlhdk,pg_catalog AS $$
DECLARE target_asset bigint;
BEGIN
 IF TG_TABLE_NAME='scan_plan' THEN
  IF NEW.status<>'Active' THEN RETURN NEW; END IF;
  SELECT asset_id INTO target_asset FROM htqlhdk.asset_scope_revision WHERE id=NEW.scope_id;
 ELSE
  IF NEW.scan_status NOT IN ('Queued','Running') THEN RETURN NEW; END IF;
  SELECT s.asset_id INTO target_asset FROM htqlhdk.scan_plan p
   JOIN htqlhdk.asset_scope_revision s ON s.id=p.scope_id WHERE p.id=NEW.plan_id;
 END IF;
 IF NOT htqlhdk.ownership_current(target_asset) THEN
  RAISE EXCEPTION 'Website ownership verification is required before scanning' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER plan_requires_ownership BEFORE INSERT OR UPDATE OF status,scope_id ON scan_plan
 FOR EACH ROW EXECUTE FUNCTION htqlhdk.guard_verified_scan();
CREATE TRIGGER run_requires_ownership BEFORE INSERT OR UPDATE OF scan_status,plan_id ON scan_run
 FOR EACH ROW EXECUTE FUNCTION htqlhdk.guard_verified_scan();

-- Existing history remains readable; old approvals do not establish domain control.
UPDATE scan_plan SET status='Paused' WHERE status='Active';
UPDATE scan_run SET scan_status='Cancelled',cancel_requested_at=now(),finished_at=now(),
 failure_code='OWNERSHIP_REQUIRED',failure_message_masked='Cần xác minh quyền kiểm soát website trước khi quét.'
 WHERE scan_status IN ('Planned','Queued');
COMMIT;
