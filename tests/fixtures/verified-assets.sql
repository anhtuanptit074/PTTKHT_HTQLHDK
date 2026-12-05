-- Owned synthetic targets used only by the pre-existing workflow tests.
-- Real ownership tests use loopback targets and never match this fixture trigger.
DO $$ BEGIN
 IF current_database()<>'htqlhdk_core_test_local' THEN RAISE EXCEPTION 'Isolated test database required'; END IF;
END $$;
CREATE OR REPLACE FUNCTION htqlhdk.synthetic_owned_test_asset() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
 IF NEW.base_url ~ '^https?://[^/]+[.]example[.]invalid/' OR NEW.base_url LIKE 'http://htqlhdk-zap-target:%' THEN
  NEW.ownership := jsonb_build_object('status','Verified','method','File','ownerId',NEW.owner_id,'targetUrl',NEW.base_url,
   'verifiedAt',now(),'validUntil',now()+interval '30 days','fixture',true);
 END IF;
 RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS synthetic_owned_test_asset ON htqlhdk.asset;
CREATE TRIGGER synthetic_owned_test_asset BEFORE INSERT ON htqlhdk.asset
 FOR EACH ROW EXECUTE FUNCTION htqlhdk.synthetic_owned_test_asset();
