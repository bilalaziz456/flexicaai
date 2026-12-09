-- Doctor details (PA-CL-11, owner 2026-12-10): the admin list of doctors whose
-- clinics' profile copies disagree, under a new admin capability `doctors:view`.
-- Given to every team member who can already edit clinics — the super admins (so a
-- full admin stays full rather than dropping to "custom") and the account managers,
-- who see only the doctors at their own clinics. NULL permissions = the owner.
UPDATE "users" u SET "permissions" = u."permissions" || ARRAY['doctors:view']
WHERE u."permissions" IS NOT NULL
  AND u."role" = (SELECT "id" FROM "user_roles" WHERE "code" = 'super_admin')
  AND 'clinics:edit' = ANY(u."permissions")
  AND NOT ('doctors:view' = ANY(u."permissions"));
