-- Signup checks owner_email before creating the tenant and owner user.
CREATE INDEX IF NOT EXISTS idx_shops_owner_email
    ON shops (owner_email)
    WHERE owner_email IS NOT NULL;

-- These duplicate indexes are already covered by the unique constraints.
DROP INDEX IF EXISTS idx_tenants_schema_name;
DROP INDEX IF EXISTS idx_tenants_slug;
