-- Prevent cross-tenant deletion of content-addressed VenueMedia when an original uploader workspace is deleted.
-- Guarded with table existence check so fresh migration chains and db-pushed databases both succeed cleanly.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'VenueMedia'
  ) THEN
    ALTER TABLE "VenueMedia" ALTER COLUMN "workspaceId" DROP NOT NULL;
    ALTER TABLE "VenueMedia" DROP CONSTRAINT IF EXISTS "VenueMedia_workspaceId_fkey";
    ALTER TABLE "VenueMedia"
      ADD CONSTRAINT "VenueMedia_workspaceId_fkey"
      FOREIGN KEY ("workspaceId")
      REFERENCES "ClientWorkspace"("id")
      ON DELETE SET NULL
      ON UPDATE CASCADE;
  END IF;
END $$;
