/*
# Add multi-vehicle garage and active XR project state

1. New Tables
- `vehicles` stores one or more garage vehicles with identity, specifications, mileage, VIN, color, default selection, and timestamps.

2. Modified Tables
- `projects` gains nullable `vehicle_id` and `is_active`. Existing projects are associated with the migrated default vehicle.
- `maintenance_logs` gains nullable `vehicle_id`. Existing maintenance logs are associated with the migrated default vehicle.

3. Data Migration
- Copies the existing `vehicle_profile` row into the first `vehicles` row without deleting or changing the legacy record.
- Associates existing projects and maintenance logs with that vehicle.
- Preserves any existing active project; if none exists, the first in-progress project becomes active.

4. Integrity Rules
- At most one vehicle can be the default vehicle.
- At most one project can be active for XR at a time.
- Database triggers clear the previous default or active row when a new one is selected.
- Foreign keys set vehicle references to NULL if a vehicle is removed, preserving projects and logs.

5. Security
- Enables RLS on `vehicles`.
- Grants CRUD access to the existing shared-workspace roles (`anon`, `authenticated`) and adds separate CRUD policies.
- Existing project and maintenance policies remain unchanged because this application intentionally uses a shared workspace.
*/

CREATE TABLE IF NOT EXISTS public.vehicles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  year int NOT NULL DEFAULT 2020,
  make text NOT NULL DEFAULT 'Dodge',
  model text NOT NULL DEFAULT 'Charger',
  trim text NOT NULL DEFAULT 'Scat Pack Widebody',
  engine text NOT NULL DEFAULT '6.4L HEMI V8',
  transmission text NOT NULL DEFAULT '8-Speed Automatic (ZF 8HP70)',
  horsepower int NOT NULL DEFAULT 485,
  torque_lbft int NOT NULL DEFAULT 475,
  mileage int NOT NULL DEFAULT 0,
  vin text DEFAULT '',
  color text DEFAULT 'Pitch Black Clear Coat',
  purchase_date date,
  is_default boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.projects
  ADD COLUMN IF NOT EXISTS vehicle_id uuid,
  ADD COLUMN IF NOT EXISTS is_active boolean NOT NULL DEFAULT false;

ALTER TABLE public.maintenance_logs
  ADD COLUMN IF NOT EXISTS vehicle_id uuid;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'projects_vehicle_id_fkey'
      AND conrelid = 'public.projects'::regclass
  ) THEN
    ALTER TABLE public.projects
      ADD CONSTRAINT projects_vehicle_id_fkey
      FOREIGN KEY (vehicle_id) REFERENCES public.vehicles(id) ON DELETE SET NULL;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'maintenance_logs_vehicle_id_fkey'
      AND conrelid = 'public.maintenance_logs'::regclass
  ) THEN
    ALTER TABLE public.maintenance_logs
      ADD CONSTRAINT maintenance_logs_vehicle_id_fkey
      FOREIGN KEY (vehicle_id) REFERENCES public.vehicles(id) ON DELETE SET NULL;
  END IF;
END $$;

INSERT INTO public.vehicles (
  year, make, model, trim, engine, transmission, horsepower, torque_lbft,
  mileage, vin, color, purchase_date, is_default
)
SELECT
  vp.year, vp.make, vp.model, vp.trim, vp.engine, vp.transmission, vp.horsepower,
  vp.torque_lbft, vp.mileage, vp.vin, vp.color, vp.purchase_date, true
FROM public.vehicle_profile AS vp
WHERE NOT EXISTS (SELECT 1 FROM public.vehicles);

UPDATE public.vehicles
SET is_default = false
WHERE is_default = true
  AND id <> (
    SELECT id FROM public.vehicles
    WHERE is_default = true
    ORDER BY created_at, id
    LIMIT 1
  );

UPDATE public.vehicles
SET is_default = true
WHERE id = (
  SELECT id FROM public.vehicles ORDER BY created_at, id LIMIT 1
)
AND NOT EXISTS (SELECT 1 FROM public.vehicles WHERE is_default = true);

UPDATE public.projects
SET vehicle_id = (
  SELECT id FROM public.vehicles
  WHERE is_default = true
  ORDER BY created_at, id
  LIMIT 1
)
WHERE vehicle_id IS NULL;

UPDATE public.maintenance_logs
SET vehicle_id = (
  SELECT id FROM public.vehicles
  WHERE is_default = true
  ORDER BY created_at, id
  LIMIT 1
)
WHERE vehicle_id IS NULL;

UPDATE public.projects
SET is_active = false
WHERE is_active = true
  AND id <> (
    SELECT id FROM public.projects
    WHERE is_active = true
    ORDER BY created_at, id
    LIMIT 1
  );

UPDATE public.projects
SET is_active = true
WHERE id = (
  SELECT id FROM public.projects
  WHERE status = 'In Progress'
  ORDER BY created_at, id
  LIMIT 1
)
AND NOT EXISTS (SELECT 1 FROM public.projects WHERE is_active = true);

CREATE UNIQUE INDEX IF NOT EXISTS vehicles_single_default_idx
  ON public.vehicles (is_default)
  WHERE is_default = true;

CREATE UNIQUE INDEX IF NOT EXISTS projects_single_active_idx
  ON public.projects (is_active)
  WHERE is_active = true;

CREATE INDEX IF NOT EXISTS projects_vehicle_id_idx ON public.projects (vehicle_id);
CREATE INDEX IF NOT EXISTS maintenance_logs_vehicle_id_idx ON public.maintenance_logs (vehicle_id);

CREATE OR REPLACE FUNCTION public.ensure_single_default_vehicle()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.is_default THEN
    UPDATE public.vehicles
    SET is_default = false, updated_at = now()
    WHERE id <> NEW.id AND is_default = true;
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.ensure_single_active_project()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.is_active THEN
    UPDATE public.projects
    SET is_active = false
    WHERE id <> NEW.id AND is_active = true;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS vehicles_single_default_trigger ON public.vehicles;
CREATE TRIGGER vehicles_single_default_trigger
BEFORE INSERT OR UPDATE OF is_default ON public.vehicles
FOR EACH ROW EXECUTE FUNCTION public.ensure_single_default_vehicle();

DROP TRIGGER IF EXISTS projects_single_active_trigger ON public.projects;
CREATE TRIGGER projects_single_active_trigger
BEFORE INSERT OR UPDATE OF is_active ON public.projects
FOR EACH ROW EXECUTE FUNCTION public.ensure_single_active_project();

ALTER TABLE public.vehicles ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.vehicles TO anon, authenticated;

DROP POLICY IF EXISTS "anon_select_vehicles" ON public.vehicles;
CREATE POLICY "anon_select_vehicles" ON public.vehicles
FOR SELECT TO anon, authenticated USING (true);

DROP POLICY IF EXISTS "anon_insert_vehicles" ON public.vehicles;
CREATE POLICY "anon_insert_vehicles" ON public.vehicles
FOR INSERT TO anon, authenticated WITH CHECK (true);

DROP POLICY IF EXISTS "anon_update_vehicles" ON public.vehicles;
CREATE POLICY "anon_update_vehicles" ON public.vehicles
FOR UPDATE TO anon, authenticated USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "anon_delete_vehicles" ON public.vehicles;
CREATE POLICY "anon_delete_vehicles" ON public.vehicles
FOR DELETE TO anon, authenticated USING (true);

REVOKE EXECUTE ON FUNCTION public.ensure_single_default_vehicle() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.ensure_single_active_project() FROM PUBLIC, anon, authenticated;
