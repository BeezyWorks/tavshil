-- Parallel first requests could give a user several households. Keep one live membership each: a shared household if
-- they joined one (the latest), otherwise their oldest (the one they have been seeing).
UPDATE household_members SET deleted_at = unixepoch() * 1000, updated_at = unixepoch() * 1000
WHERE id IN (
  SELECT id FROM (
    SELECT id, ROW_NUMBER() OVER (
      PARTITION BY user_id
      ORDER BY gone, shared DESC, CASE WHEN shared THEN -created_at ELSE created_at END, id
    ) AS n
    FROM (
      SELECT m.id, m.user_id, m.created_at,
        (SELECT h.deleted_at IS NOT NULL FROM households h WHERE h.id = m.household_id) AS gone,
        EXISTS (SELECT 1 FROM household_members o WHERE o.household_id = m.household_id
          AND o.user_id <> m.user_id AND o.deleted_at IS NULL) AS shared
      FROM household_members m WHERE m.deleted_at IS NULL
    )
  ) WHERE n > 1
);
--> statement-breakpoint
-- Households that left nobody behind are retired, with their people.
UPDATE households SET deleted_at = unixepoch() * 1000, updated_at = unixepoch() * 1000
WHERE deleted_at IS NULL AND is_ghost = 0
  AND EXISTS (SELECT 1 FROM household_members m WHERE m.household_id = households.id)
  AND NOT EXISTS (SELECT 1 FROM household_members m WHERE m.household_id = households.id AND m.deleted_at IS NULL);
--> statement-breakpoint
UPDATE persons SET deleted_at = unixepoch() * 1000, updated_at = unixepoch() * 1000
WHERE deleted_at IS NULL AND user_id IS NOT NULL AND household_id IN (
  SELECT m.household_id FROM household_members m JOIN households h ON h.id = m.household_id
  WHERE m.user_id = persons.user_id AND m.deleted_at IS NOT NULL AND h.deleted_at IS NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `household_members_live_user_uq` ON `household_members` (`user_id`) WHERE deleted_at IS NULL;
