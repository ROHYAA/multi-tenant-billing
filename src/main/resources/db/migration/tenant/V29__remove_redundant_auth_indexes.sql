-- The unique constraints already provide indexes for these lookups. Keeping
-- duplicate indexes makes every shop/user/permission write maintain them too.
DROP INDEX IF EXISTS idx_users_email;
DROP INDEX IF EXISTS idx_roles_name;
DROP INDEX IF EXISTS idx_role_permissions_role_id;
