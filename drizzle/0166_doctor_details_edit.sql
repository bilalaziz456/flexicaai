-- Doctor details, edit (owner 2026-12-10): the super admin or account manager confirms
-- the right value for a doctor's details and it is written to every clinic's copy.
-- Same audience as 0165's view: every team member who can edit clinics (a full admin
-- stays full). NULL permissions = the owner, who has everything already.
UPDATE "users" u SET "permissions" = u."permissions" || ARRAY['doctors:edit']
WHERE u."permissions" IS NOT NULL
  AND u."role" = (SELECT "id" FROM "user_roles" WHERE "code" = 'super_admin')
  AND 'clinics:edit' = ANY(u."permissions")
  AND NOT ('doctors:edit' = ANY(u."permissions"));
