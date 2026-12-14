-- The schema of the console module (S1.3-05). The module serves the internal
-- console's endpoints over the interfaces of the other modules and keeps no
-- table of its own yet: the Places are the places module's, the roles and the
-- audit log the identity module's.
CREATE SCHEMA IF NOT EXISTS console;
