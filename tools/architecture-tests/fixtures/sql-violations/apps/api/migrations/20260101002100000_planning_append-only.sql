-- What an append-only table of the module does, every rule kept.
REVOKE UPDATE, DELETE, TRUNCATE ON planning.route FROM PUBLIC;
REVOKE UPDATE, DELETE, TRUNCATE ON planning.route FROM CURRENT_USER;
CREATE OR REPLACE FUNCTION planning.refuse() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'refused';
END;
$$;
CREATE OR REPLACE TRIGGER route_append_only BEFORE UPDATE OR DELETE ON planning.route
  FOR EACH ROW EXECUTE FUNCTION planning.refuse();
