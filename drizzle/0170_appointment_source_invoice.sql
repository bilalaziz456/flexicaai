-- A visit made from New invoice is tagged 'invoice' (owner, 2026-12-12: Revenue shares
-- shows where each visit came from). Visits saved before this stay 'staff'.
INSERT INTO "appointment_sources" ("id", "code", "label", "sort_order") VALUES (3, 'invoice', 'Invoice', 3) ON CONFLICT DO NOTHING;
