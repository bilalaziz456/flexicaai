-- Doctors and Patients directories (owner 2026-12-11): every team role may view them.
-- Gives doctors:view and patients:view to every super_admin-role member with a stored
-- list (NULL = the owner, who has everything). Without this a full admin would lose
-- "full" (canManageTeam) the moment patients:view was added to the catalogue.
UPDATE "users" u SET "permissions" = u."permissions" || ARRAY['doctors:view']
WHERE u."permissions" IS NOT NULL
  AND u."role" = (SELECT "id" FROM "user_roles" WHERE "code" = 'super_admin')
  AND NOT ('doctors:view' = ANY(u."permissions"));
--> statement-breakpoint
UPDATE "users" u SET "permissions" = u."permissions" || ARRAY['patients:view']
WHERE u."permissions" IS NOT NULL
  AND u."role" = (SELECT "id" FROM "user_roles" WHERE "code" = 'super_admin')
  AND NOT ('patients:view' = ANY(u."permissions"));
