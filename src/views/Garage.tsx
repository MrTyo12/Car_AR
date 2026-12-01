import { useEffect, useState } from 'react';
import {
  Car,
  Plus,
  Pencil,
  Trash2,
  Gauge,
  Cpu,
  Zap,
  TrendingUp,
  Settings,
  Star,
  Wrench,
  CheckCircle2,
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useGarage } from '@/lib/garage';
import type { Vehicle } from '@/types';
import { Modal } from '@/components/Modal';

const emptyForm = {
  year: 2020,
  make: 'Dodge',
  model: 'Charger',
  trim: 'Scat Pack Widebody',
  engine: '6.4L HEMI V8',
  transmission: '8-Speed Automatic',
  horsepower: 485,
  torque_lbft: 475,
  mileage: 0,
  vin: '',
  color: '',
};

type VehicleForm = typeof emptyForm;

export function Garage() {
  const { vehicles, selectedId, select, refresh, loading, error } = useGarage();
  const [addOpen, setAddOpen] = useState(false);
  const [editTarget, setEditTarget] = useState<Vehicle | null>(null);
  const [busy, setBusy] = useState(false);

  const deleteVehicle = async (vehicle: Vehicle) => {
    if (vehicles.length <= 1) return;
    setBusy(true);
    await supabase.from('vehicles').delete().eq('id', vehicle.id);
    await refresh();
    setBusy(false);
  };

  if (loading) {
    return (
      <div className="flex h-full items-center justify-center text-carbon-400">
        <div className="animate-pulse text-sm">Loading garage...</div>
      </div>
    );
  }

  return (
    <div className="space-y-6 animate-fade-in">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold uppercase tracking-tight text-carbon-50">
            Garage
          </h1>
          <p className="mt-1 text-sm text-carbon-400">
            Manage every vehicle in your driveway. The selected vehicle drives the dashboard, projects, and maintenance log filters.
          </p>
        </div>
        <button onClick={() => setAddOpen(true)} className="btn-primary">
          <Plus size={16} /> Add Vehicle
        </button>
      </div>

      {error && <p role="alert" className="text-sm text-scat-400">{error}</p>}

      {vehicles.length === 0 ? (
        <div className="card flex flex-col items-center justify-center py-16 text-center">
          <Car size={48} className="mb-3 text-carbon-600" />
          <p className="text-carbon-400">No vehicles yet. Add your first vehicle to get started.</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {vehicles.map((v) => {
            const isSelected = v.id === selectedId;
            return (
              <div
                key={v.id}
                className={`card overflow-hidden transition-all ${isSelected ? 'ring-2 ring-scat-500' : 'card-hover'}`}
              >
                <div className="relative bg-gradient-to-br from-carbon-800 via-carbon-900 to-scat-950/30 px-5 py-6">
                  <div className="absolute right-3 top-3 opacity-10">
                    <Car size={72} strokeWidth={1} className="text-scat-500" />
                  </div>
                  <div className="relative z-10">
                    <div className="mb-2 flex flex-wrap items-center gap-2">
                      {isSelected && (
                        <span className="badge bg-scat-950 text-scat-300 border border-scat-800/50">
                          <CheckCircle2 size={12} /> Selected
                        </span>
                      )}
                      {v.is_default && (
                        <span className="badge bg-carbon-800 text-carbon-300 border border-carbon-700">
                          <Star size={12} /> Default
                        </span>
                      )}
                      <span className="badge bg-carbon-800 text-carbon-300 border border-carbon-700">
                        {v.color || '—'}
                      </span>
                    </div>
                    <h2 className="font-display text-xl font-bold uppercase tracking-tight text-carbon-50">
                      {v.year} {v.make} {v.model}
                    </h2>
                    <p className="mt-0.5 font-display text-sm font-medium uppercase tracking-wider text-scat-400">
                      {v.trim}
                    </p>
                    {v.vin && (
                      <p className="mt-2 font-mono text-xs text-carbon-500">VIN {v.vin}</p>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3 p-5 sm:grid-cols-4">
                  <GarageSpec icon={<Gauge size={14} />} label="Mileage" value={`${v.mileage.toLocaleString()} mi`} />
                  <GarageSpec icon={<Cpu size={14} />} label="Engine" value={v.engine} />
                  <GarageSpec icon={<Zap size={14} />} label="HP" value={`${v.horsepower} hp`} />
                  <GarageSpec icon={<TrendingUp size={14} />} label="Torque" value={`${v.torque_lbft} lb-ft`} />
                </div>

                <div className="flex flex-wrap items-center gap-2 border-t border-carbon-700/60 px-5 py-3">
                  {!isSelected && (
                    <button onClick={() => select(v.id)} className="btn-primary text-xs">
                      <CheckCircle2 size={14} /> Select
                    </button>
                  )}
                  <button onClick={() => setEditTarget(v)} className="btn-ghost text-xs">
                    <Pencil size={14} /> Edit
                  </button>
                  {v.is_default && (
                    <span className="badge bg-carbon-800 text-carbon-400 border border-carbon-700">
                      <Settings size={12} /> Dashboard default
                    </span>
                  )}
                  {!v.is_default && vehicles.length > 1 && (
                    <button
                      onClick={() => deleteVehicle(v)}
                      disabled={busy}
                      className="btn-ghost text-xs text-scat-400 hover:bg-scat-950/40 hover:text-scat-300"
                    >
                      <Trash2 size={14} /> Delete
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      <VehicleModal open={addOpen} onClose={() => setAddOpen(false)} onSaved={refresh} />
      {editTarget && (
        <VehicleModal
          open
          onClose={() => setEditTarget(null)}
          onSaved={refresh}
          vehicle={editTarget}
        />
      )}
    </div>
  );
}

function GarageSpec({ icon, label, value }: { icon: React.ReactNode; label: string; value: string }) {
  return (
    <div className="rounded-xl border border-carbon-700/50 bg-carbon-900/60 p-3">
      <div className="mb-1 flex items-center gap-1.5 text-carbon-400">
        {icon}
        <span className="text-[10px] font-semibold uppercase tracking-wider">{label}</span>
      </div>
      <p className="font-display text-sm font-bold text-carbon-50">{value}</p>
    </div>
  );
}

function VehicleModal({
  open,
  onClose,
  onSaved,
  vehicle,
}: {
  open: boolean;
  onClose: () => void;
  onSaved: () => void;
  vehicle?: Vehicle;
}) {
  const [form, setForm] = useState<VehicleForm>(() =>
    vehicle
      ? {
          year: vehicle.year,
          make: vehicle.make,
          model: vehicle.model,
          trim: vehicle.trim,
          engine: vehicle.engine,
          transmission: vehicle.transmission,
          horsepower: vehicle.horsepower,
          torque_lbft: vehicle.torque_lbft,
          mileage: vehicle.mileage,
          vin: vehicle.vin ?? '',
          color: vehicle.color ?? '',
        }
      : emptyForm
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (vehicle) {
      setForm({
        year: vehicle.year,
        make: vehicle.make,
        model: vehicle.model,
        trim: vehicle.trim,
        engine: vehicle.engine,
        transmission: vehicle.transmission,
        horsepower: vehicle.horsepower,
        torque_lbft: vehicle.torque_lbft,
        mileage: vehicle.mileage,
        vin: vehicle.vin ?? '',
        color: vehicle.color ?? '',
      });
    }
  }, [vehicle]);

  const save = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    const payload = {
      ...form,
      vin: form.vin || null,
      color: form.color || null,
      updated_at: new Date().toISOString(),
    };
    const { error: err } = vehicle
      ? await supabase.from('vehicles').update(payload).eq('id', vehicle.id)
      : await supabase.from('vehicles').insert(payload);
    if (err) {
      setError('Could not save the vehicle. Please try again.');
      setBusy(false);
      return;
    }
    setBusy(false);
    onSaved();
    onClose();
  };

  return (
    <Modal open={open} onClose={onClose} title={vehicle ? 'Edit Vehicle' : 'Add Vehicle'} size="md">
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-4">
          <div>
            <label className="label">Year</label>
            <input type="number" className="input" value={form.year} onChange={(e) => setForm({ ...form, year: +e.target.value })} />
          </div>
          <div>
            <label className="label">Make</label>
            <input className="input" value={form.make} onChange={(e) => setForm({ ...form, make: e.target.value })} />
          </div>
          <div>
            <label className="label">Model</label>
            <input className="input" value={form.model} onChange={(e) => setForm({ ...form, model: e.target.value })} />
          </div>
          <div>
            <label className="label">Trim</label>
            <input className="input" value={form.trim} onChange={(e) => setForm({ ...form, trim: e.target.value })} />
          </div>
          <div>
            <label className="label">Engine</label>
            <input className="input" value={form.engine} onChange={(e) => setForm({ ...form, engine: e.target.value })} />
          </div>
          <div>
            <label className="label">Transmission</label>
            <input className="input" value={form.transmission} onChange={(e) => setForm({ ...form, transmission: e.target.value })} />
          </div>
          <div>
            <label className="label">Horsepower</label>
            <input type="number" className="input" value={form.horsepower} onChange={(e) => setForm({ ...form, horsepower: +e.target.value })} />
          </div>
          <div>
            <label className="label">Torque (lb-ft)</label>
            <input type="number" className="input" value={form.torque_lbft} onChange={(e) => setForm({ ...form, torque_lbft: +e.target.value })} />
          </div>
          <div>
            <label className="label">Mileage</label>
            <input type="number" className="input" value={form.mileage} onChange={(e) => setForm({ ...form, mileage: +e.target.value })} />
          </div>
          <div>
            <label className="label">Color</label>
            <input className="input" value={form.color} onChange={(e) => setForm({ ...form, color: e.target.value })} />
          </div>
          <div className="col-span-2">
            <label className="label">VIN</label>
            <input className="input font-mono" value={form.vin} onChange={(e) => setForm({ ...form, vin: e.target.value })} />
          </div>
        </div>
        {error && <p role="alert" className="text-sm text-scat-400">{error}</p>}
        <div className="flex justify-end gap-3 pt-2">
          <button onClick={onClose} className="btn-ghost">Cancel</button>
          <button onClick={save} disabled={busy} className="btn-primary">
            <Wrench size={16} /> {vehicle ? 'Save Changes' : 'Add Vehicle'}
          </button>
        </div>
      </div>
    </Modal>
  );
}
