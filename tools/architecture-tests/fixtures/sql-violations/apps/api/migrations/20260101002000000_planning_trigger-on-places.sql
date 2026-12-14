-- A trigger on another module's table, created once only.
CREATE TRIGGER planning_watches BEFORE DELETE ON places.place
  FOR EACH ROW EXECUTE FUNCTION planning.refuse();
